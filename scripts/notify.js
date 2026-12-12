// ============================================================
// Telegram-нотификатор для GitHub Actions.
// Читает игры и настройки из Firebase Realtime Database (REST),
// находит релизы в ближайшем окне и отправляет уведомление в Telegram
// не чаще, чем задано в настройках.
//
// Настройки хранятся в Firebase, узел /settings:
//   leadDays — за сколько дней предупреждать (окно поиска релизов)
//   freqDays — как часто отправлять уведомление (в днях)
//
// Состояние отправок хранится в Firebase, узел /notifyState:
//   lastSentAt — timestamp (мс) последней успешной отправки
//   sentCount  — сколько раз уже отправляли
//
// Переменные окружения (запасные значения, если в /settings пусто):
//   TELEGRAM_TOKEN    — токен бота (GitHub Secret, НИКОГДА не в коде)
//   TELEGRAM_CHAT_ID  — id чата/пользователя для отправки
//   FIREBASE_DB_URL   — URL базы (по умолчанию из проекта)
//   WINDOW_DAYS       — запасное окно поиска в днях (по умолчанию 90)
//   FREQ_DAYS         — запасная частота отправки в днях (по умолчанию 7)
//   ALWAYS_SEND       — "true" — слать сообщение даже если релизов нет
//   FORCE_TEST        — "true" или флаг --test — тестовый прогон
// ============================================================

import { sortGames, dateLabel, whoLabel, inWindow, starsString } from '../js/data.js';

const TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const DB_URL = (process.env.FIREBASE_DB_URL || 'https://thecleancode-abe25-default-rtdb.firebaseio.com').replace(/\/+$/, '');
const ENV_WINDOW_DAYS = process.env.WINDOW_DAYS ? Number(process.env.WINDOW_DAYS) : null;
const ENV_FREQ_DAYS = process.env.FREQ_DAYS ? Number(process.env.FREQ_DAYS) : null;
const ALWAYS_SEND = process.env.ALWAYS_SEND === 'true';
const FORCE = process.argv.includes('--test') || process.env.FORCE_TEST === 'true';

// Значения по умолчанию, если ни Firebase, ни env ничего не задали.
const DEFAULT_LEAD_DAYS = 90;   // за сколько дней предупреждать
const DEFAULT_FREQ_DAYS = 7;    // как часто отправлять (раз в N дней)
const DAY_MS = 86400000;

if (!TOKEN) { console.error('✖ TELEGRAM_TOKEN не задан'); process.exit(1); }
if (!CHAT_ID) { console.error('✖ TELEGRAM_CHAT_ID не задан'); process.exit(1); }

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&').replace(/</g, '<').replace(/>/g, '>');

/** Приводит значение к положительному целому; иначе возвращает fallback. */
function toPositiveInt(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

async function getJson(path) {
  const res = await fetch(`${DB_URL}${path}`);
  if (!res.ok) throw new Error(`GET ${path} -> HTTP ${res.status}`);
  return res.json();
}

async function putJson(path, value) {
  const res = await fetch(`${DB_URL}${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value)
  });
  if (!res.ok) throw new Error(`PUT ${path} -> HTTP ${res.status}`);
}

async function sendMessage(text) {
  const url = `https://api.telegram.org/bot${TOKEN}/sendMessage`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: CHAT_ID,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(`Telegram API: ${res.status} ${JSON.stringify(data)}`);
  }
  return data;
}

function buildMessage(list, windowDays) {
  const lines = [`🎮 <b>Ожидаемые релизы</b> (ближайшие ${windowDays} дн.)`, ''];

  for (const g of list) {
    const parts = [
      `• <b>${esc(g.title)}</b>`,
      `  ${esc(dateLabel(g))} · ${esc(whoLabel(g.who))}`,
      `  ${starsString(g.importance)}`
    ];
    lines.push(parts.join('\n'));
  }

  lines.push('', '<i>WaitingList</i>');
  return lines.join('\n');
}

async function main() {
  // 1. Настройки: приоритет — Firebase /settings, затем env, затем дефолты.
  let settings = {};
  try {
    settings = (await getJson('/settings.json')) || {};
  } catch (e) {
    console.warn('Не удалось прочитать /settings:', e.message);
  }

  const leadDays = toPositiveInt(
    settings.leadDays,
    toPositiveInt(ENV_WINDOW_DAYS, DEFAULT_LEAD_DAYS)
  );
  const freqDays = toPositiveInt(
    settings.freqDays,
    toPositiveInt(ENV_FREQ_DAYS, DEFAULT_FREQ_DAYS)
  );

  console.log(`Настройки: предупреждать за ${leadDays} дн., частота — раз в ${freqDays} дн.`);

  // 2. Проверка частоты: не слали ли недавно.
  let state = {};
  try {
    state = (await getJson('/notifyState.json')) || {};
  } catch (e) {
    console.warn('Не удалось прочитать /notifyState:', e.message);
  }

  const nowMs = Date.now();
  const lastSentAt = Number(state.lastSentAt) || 0;
  const nextAllowedAt = lastSentAt + freqDays * DAY_MS;

  if (!FORCE && lastSentAt && nowMs < nextAllowedAt) {
    const daysLeft = Math.ceil((nextAllowedAt - nowMs) / DAY_MS);
    console.log(`⏳ Частота: следующая отправка не раньше чем через ${daysLeft} дн. Пропускаю.`);
    return;
  }

  // 3. Окно поиска релизов.
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0));
  const to = new Date(from.getTime() + leadDays * DAY_MS);

  console.log(`Окно: ${from.toISOString().slice(0, 10)} .. ${to.toISOString().slice(0, 10)}`);

  const raw = (await getJson('/games.json')) || {};
  const all = Object.entries(raw).map(([id, g]) => ({ id, ...g }));

  const upcoming = sortGames(all.filter((g) => inWindow(g, from, to)));
  console.log(`Всего игр: ${all.length}; попадают в окно: ${upcoming.length}`);

  if (!upcoming.length && !FORCE && !ALWAYS_SEND) {
    console.log('Нечего отправлять.');
    return;
  }

  // 4. Отправка.
  let text;
  if (FORCE) {
    const body = upcoming.length
      ? buildMessage(upcoming, leadDays)
      : `🧪 <b>ТЕСТ</b>\nРелизов в окне нет, но уведомления настроены верно.\n\n<i>WaitingList</i>`;
    text = `🧪 <b>ТЕСТОВЫЙ ЗАПУСК</b>\n\n${body}`;
  } else {
    text = buildMessage(upcoming, leadDays);
  }

  await sendMessage(text);
  console.log('✓ Сообщение отправлено.');

  // 5. Обновляем счётчик частоты (в тестовом прогоне состояние не трогаем).
  if (!FORCE) {
    try {
      await putJson('/notifyState.json', {
        lastSentAt: nowMs,
        sentCount: (Number(state.sentCount) || 0) + 1,
        leadDays,
        freqDays
      });
    } catch (e) {
      console.warn(`Не удалось обновить /notifyState: ${e.message}`);
    }
  }
}

main().catch((err) => {
  console.error('✖ Ошибка:', err.message);
  process.exit(1);
});
