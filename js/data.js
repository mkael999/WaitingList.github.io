// ============================================================
// Чистые помощники для работы с датами игр.
// Модуль не зависит от DOM и Firebase — используется и в браузере
// (js/app.js), и в Node (scripts/notify.js).
//
// Формат хранения:
//   dateType = "exact"   -> date = "YYYY-MM-DD"   (16 февраля 2027)
//   dateType = "month"   -> date = "YYYY-MM"      (февраль 2027)
//   dateType = "quarter" -> date = "YYYY-QN"       (I квартал 2027)
//   dateType = "season"  -> date = "YYYY-spring"   (весна 2027)
//   dateType = "year"    -> date = "YYYY"          (2027)
// ============================================================

export const DATE_TYPES = ['exact', 'month', 'quarter', 'season', 'year'];

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

const MONTHS_NOM = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

const SEASONS = { spring: 'весна', summer: 'лето', autumn: 'осень', winter: 'зима' };
const SEASON_START_MONTH = { spring: 3, summer: 6, autumn: 9, winter: 12 };
const QUARTER_START_MONTH = { Q1: 1, Q2: 4, Q3: 7, Q4: 10 };
const ROMAN = { Q1: 'I', Q2: 'II', Q3: 'III', Q4: 'IV' };

export const WHO_LABELS = { both: 'Оба', max: 'Макс', liza: 'Лиза' };

export function whoLabel(who) {
  return WHO_LABELS[who] || 'Оба';
}

/**
 * Разбирает дату игры в нормализованное представление.
 * @returns {{type, year, month, day, precision, quarter, season, start, end, sortMonth, sortDay}}
 *   precision: 0 — точная дата, 1 — месяц, 2 — квартал/сезон, 3 — год
 *   start/end — диапазон Date (UTC) или null
 */
export function parseGameDate(game) {
  const type = (game && game.dateType) || 'year';
  const raw = String((game && game.date) || '').trim();

  let year = null;
  let month = 0;      // используется как «месяц сортировки» (стартовый месяц периода)
  let day = 0;
  let quarter = null;
  let season = null;
  let precision = 3;
  let start = null;
  let end = null;

  if (type === 'exact') {
    const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) { year = +m[1]; month = +m[2]; day = +m[3]; }
    precision = 0;
    if (year) {
      start = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
      end = new Date(Date.UTC(year, month - 1, day, 23, 59, 59));
    }
  } else if (type === 'month') {
    const m = raw.match(/^(\d{4})-(\d{2})$/);
    if (m) { year = +m[1]; month = +m[2]; }
    precision = 1;
    if (year) {
      start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
      end = new Date(Date.UTC(year, month, 0, 23, 59, 59)); // последний день месяца
    }
  } else if (type === 'quarter') {
    const m = raw.match(/^(\d{4})-Q([1-4])$/);
    if (m) { year = +m[1]; quarter = 'Q' + m[2]; month = QUARTER_START_MONTH[quarter]; }
    precision = 2;
    if (year) {
      start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
      end = new Date(Date.UTC(year, month + 2, 0, 23, 59, 59)); // конец квартала
    }
  } else if (type === 'season') {
    const m = raw.match(/^(\d{4})-(spring|summer|autumn|winter)$/);
    if (m) { year = +m[1]; season = m[2]; month = SEASON_START_MONTH[season]; }
    precision = 2;
    if (year) {
      if (season === 'winter') {
        // зима переходит через год: декабрь YYYY — февраль YYYY+1
        start = new Date(Date.UTC(year, 11, 1, 0, 0, 0));
        end = new Date(Date.UTC(year + 1, 1, 28, 23, 59, 59));
      } else {
        start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
        end = new Date(Date.UTC(year, month + 2, 0, 23, 59, 59));
      }
    }
  } else { // year
    const m = raw.match(/^(\d{4})$/);
    if (m) { year = +m[1]; }
    precision = 3;
    if (year) {
      start = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
      end = new Date(Date.UTC(year, 11, 31, 23, 59, 59));
    }
  }

  return {
    type, year, month, day, precision, quarter, season, start, end,
    sortMonth: month, sortDay: day
  };
}

/** Ключ сортировки: сначала год, затем точность (точные раньше абстрактных), затем дата. */
export function sortKey(game) {
  const d = parseGameDate(game);
  return [d.year || 9999, d.precision, d.sortMonth, d.sortDay];
}

/** Компаратор: точные даты идут раньше абстрактных, внутри — по возрастанию. */
export function compareGames(a, b) {
  const ka = sortKey(a);
  const kb = sortKey(b);
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] !== kb[i]) return ka[i] - kb[i];
  }
  return String(a.title || '').localeCompare(String(b.title || ''), 'ru');
}

export function sortGames(list) {
  return [...(list || [])].sort(compareGames);
}

/** Человекочитаемая подпись даты на русском. */
export function dateLabel(game) {
  const d = parseGameDate(game);
  if (!d.year) return 'дата неизвестна';
  switch (d.type) {
    case 'exact':   return `${d.day} ${MONTHS_GEN[d.month - 1]} ${d.year}`;
    case 'month':   return `${MONTHS_NOM[d.month - 1]} ${d.year}`;
    case 'quarter': return `${ROMAN[d.quarter]} квартал ${d.year}`;
    case 'season':  return `${SEASONS[d.season]} ${d.year}`;
    default:        return `${d.year}`;
  }
}

/** Пересекается ли период игры с окном [from, to]. */
export function inWindow(game, from, to) {
  const d = parseGameDate(game);
  if (!d.start || !d.end) return false;
  return d.start <= to && d.end >= from;
}

/** Важность: массив звёзд (для текстового/HTML представления). */
export function starsString(importance) {
  const n = Math.max(0, Math.min(5, Math.round(Number(importance) || 0)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}
