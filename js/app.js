// ============================================================
// WaitingList — фронтенд: Firebase RTDB, облако слов, список,
// фильтр «для кого», карточка игры и режим редактирования.
// ============================================================

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import {
  getDatabase, ref, onValue, push, set, remove
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { firebaseConfig } from './firebase-config.js';
import {
  sortGames, dateLabel, whoLabel, parseGameDate, starsString
} from './data.js';
import { initBackground } from './background.js';

// ---------- Firebase ----------
const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const gamesRef = ref(db, 'games');
const settingsRef = ref(db, 'settings');

// ---------- Состояние ----------
let games = [];        // [{ id, title, dateType, date, importance, who, genre, description, notes }]
let filter = 'all';    // all | both | max | liza
let editing = false;

// ---------- DOM ----------
const $ = (sel) => document.querySelector(sel);

/** Обрезает строку до max символов, добавляя многоточие. */
function truncate(str, max = 20) {
  const s = String(str == null ? '' : str).trim();
  return s.length > max ? s.slice(0, max).trimEnd() + '…' : s;
}
const cloudEl = $('#cloud');
const cloudEmpty = $('#cloud-empty');
const listEl = $('#list');
const listEmpty = $('#list-empty');
const editorEl = $('#editor');
const editorListEl = $('#editor-list');
const countEl = $('#count');
const modalEl = $('#modal');
const modalBody = $('#modal-body');
const connStatus = $('#conn-status');
const form = $('#game-form');
const dateWrap = $('#date-input-wrap');
const dateTypeSel = $('#dateType');
const formMsg = $('#form-msg');
const setLeadEl = $('#s-lead');
const setFreqEl = $('#s-freq');
const setMsg = $('#settings-msg');

initBackground($('#bg'));

// ============================================================
// Рендер
// ============================================================

function filteredGames() {
  if (filter === 'all') return games;
  if (filter === 'both') return games.filter((g) => (g.who || 'both') === 'both');
  return games.filter((g) => g.who === filter);
}

function render() {
  const list = sortGames(filteredGames());
  renderCloud(list);
  renderList(list);
  renderEditorList(sortGames(games));
}

// Палитра градиентов для облака: подбираются по хешу названия, чтобы
// соседние игры визуально различались, но палитра оставалась «в тон».
const CLOUD_GRADIENTS = [
  ['#a855f7', '#38bdf8'], // фиолет → голубой
  ['#38bdf8', '#2563eb'], // голубой → синий
  ['#ff2d95', '#a855f7'], // малиновый → фиолет
  ['#f97316', '#facc15'], // оранжевый → жёлтый
  ['#22c55e', '#a3e635'], // зелёный → лайм
  ['#e2e8f0', '#94a3b8'], // белый → серый
  ['#06b6d4', '#22d3ee'], // бирюза
  ['#f43f5e', '#fb7185'], // роза
  ['#8b5cf6', '#ec4899'], // фиолет → малиновый
  ['#10b981', '#38bdf8'], // изумруд → небо
  ['#f59e0b', '#ef4444'], // янтарь → красный
  ['#a78bfa', '#f0abfc']  // светлый фиолет → светлый розовый
];

const WHO_ICON = { both: '👫', max: '🐨', liza: '😺' };

function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function renderCloud(list) {
  cloudEl.innerHTML = '';
  if (!list.length) {
    cloudEmpty.classList.remove('hidden');
    return;
  }
  cloudEmpty.classList.add('hidden');

  // Сортируем по важности (важное — крупнее), затем по дате
  const words = [...list].sort((a, b) => (b.importance || 0) - (a.importance || 0));

  for (const g of words) {
    const imp = Math.max(1, Math.min(5, Number(g.importance) || 3));
    const grad = CLOUD_GRADIENTS[hashString((g.title || '') + (g.id || '')) % CLOUD_GRADIENTS.length];

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cloud-word who-${g.who || 'both'}`;
    // Размер шрифта считает CSS через clamp() по переменной --imp,
    // чтобы на узких экранах слова не вылезали за пределы блока.
    btn.style.setProperty('--imp', imp);
    btn.style.opacity = (0.66 + imp * 0.068).toFixed(2);
    btn.style.setProperty('--cw-a', grad[0]);
    btn.style.setProperty('--cw-b', grad[1]);
    btn.title = `${g.title}\n${dateLabel(g)} · ${whoLabel(g.who)} · ${starsString(g.importance)}`;

    const title = document.createElement('span');
    title.className = 'cw-title';
    title.textContent = g.title || '—';

    const meta = document.createElement('span');
    meta.className = 'cw-meta';
    const who = document.createElement('span');
    who.className = 'cw-who';
    who.textContent = WHO_ICON[g.who || 'both'];
    const year = document.createElement('span');
    year.className = 'cw-year';
    year.textContent = parseGameDate(g).year || '';
    meta.append(who, year);

    btn.append(title, meta);
    btn.addEventListener('click', () => openModal(g));
    cloudEl.appendChild(btn);
  }
}

function renderList(list) {
  listEl.innerHTML = '';
  if (!list.length) {
    listEmpty.classList.remove('hidden');
    return;
  }
  listEmpty.classList.add('hidden');

  for (const g of list) {
    const row = document.createElement('div');
    row.className = `game-row who-${g.who || 'both'}`;
    row.addEventListener('click', () => openModal(g));

    const main = document.createElement('div');
    main.className = 'row-main';
    const title = document.createElement('span');
    title.className = 'row-title';
    title.textContent = g.title || '—';
    const date = document.createElement('span');
    date.className = 'row-date';
    date.textContent = dateLabel(g);
    main.append(title, date);

    const meta = document.createElement('div');
    meta.className = 'row-meta';
    const badge = document.createElement('span');
    badge.className = `badge who-${g.who || 'both'}`;
    badge.textContent = whoLabel(g.who);
    meta.appendChild(badge);

    if (g.genre) {
      const genre = document.createElement('span');
      genre.className = 'badge';
      genre.textContent = truncate(g.genre, 20);
      genre.title = g.genre;
      meta.appendChild(genre);
    }

    const stars = document.createElement('span');
    stars.className = 'stars';
    stars.innerHTML = starsString(g.importance).replace(/☆/g, '<span class="off">☆</span>');
    meta.appendChild(stars);

    row.append(main, meta);
    listEl.appendChild(row);
  }
}

function renderEditorList(list) {
  editorListEl.innerHTML = '';
  countEl.textContent = `всего: ${list.length}`;
  if (!list.length) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'Список пуст. Добавь первую игру или загрузи демо-данные.';
    editorListEl.appendChild(p);
    return;
  }
  for (const g of list) {
    const row = document.createElement('div');
    row.className = 'editor-row';

    const main = document.createElement('div');
    main.className = 'er-main';
    const title = document.createElement('span');
    title.className = 'er-title';
    title.textContent = g.title || '—';
    const info = document.createElement('span');
    info.className = 'er-date';
    info.textContent = `${dateLabel(g)} · ${whoLabel(g.who)} · ${starsString(g.importance)}`;
    main.append(title, info);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn btn-danger';
    del.textContent = 'Удалить';
    del.addEventListener('click', () => deleteGame(g));

    row.append(main, del);
    editorListEl.appendChild(row);
  }
}

// ============================================================
// Карточка игры
// ============================================================

function openModal(g) {
  const block = (title, text) => {
    const b = document.createElement('div');
    b.className = 'modal-block';
    const h = document.createElement('h4');
    h.textContent = title;
    const p = document.createElement('p');
    if (text) p.textContent = text;
    else { p.textContent = '—'; p.className = 'empty-note'; }
    b.append(h, p);
    return b;
  };

  modalBody.innerHTML = '';

  const h = document.createElement('h3');
  h.className = 'modal-title';
  h.textContent = g.title || '—';

  const sub = document.createElement('div');
  sub.className = 'modal-sub';
  const date = document.createElement('span');
  date.className = 'modal-date';
  date.textContent = dateLabel(g);
  const badge = document.createElement('span');
  badge.className = `badge who-${g.who || 'both'}`;
  badge.textContent = whoLabel(g.who);
  const stars = document.createElement('span');
  stars.className = 'stars';
  stars.innerHTML = starsString(g.importance).replace(/☆/g, '<span class="off">☆</span>');
  sub.append(date, badge, stars);

  modalBody.append(h, sub);
  modalBody.appendChild(block('Жанр', g.genre));
  modalBody.appendChild(block('Описание', g.description));
  modalBody.appendChild(block('Заметки', g.notes));

  modalEl.classList.remove('hidden');
}

function closeModal() {
  modalEl.classList.add('hidden');
}

modalEl.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeModal(); closeEditor(); }
});

// ============================================================
// Режим редактирования
// ============================================================

function openEditor() {
  editing = true;
  editorEl.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  renderDateInput();
}

function closeEditor() {
  editing = false;
  editorEl.classList.add('hidden');
  document.body.style.overflow = '';
}

$('#edit-toggle').addEventListener('click', openEditor);
$('#editor-close').addEventListener('click', closeEditor);

// ---------- Динамическое поле даты ----------
function renderDateInput() {
  const type = dateTypeSel.value;
  dateWrap.innerHTML = '';

  const label = document.createElement('label');
  label.textContent = 'Дата';
  const row = document.createElement('div');
  row.className = 'date-row';

  if (type === 'exact') {
    const i = document.createElement('input');
    i.type = 'date';
    i.id = 'dateInput';
    row.appendChild(i);
  } else if (type === 'month') {
    const i = document.createElement('input');
    i.type = 'month';
    i.id = 'dateInput';
    row.appendChild(i);
  } else if (type === 'quarter') {
    const y = document.createElement('input');
    y.type = 'number'; y.min = '2000'; y.max = '2100';
    y.placeholder = 'Год'; y.value = new Date().getFullYear() + 1;
    y.id = 'yearInput';
    const q = document.createElement('select');
    q.id = 'quarterInput';
    ['Q1', 'Q2', 'Q3', 'Q4'].forEach((v, idx) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = ['I квартал', 'II квартал', 'III квартал', 'IV квартал'][idx];
      q.appendChild(o);
    });
    row.append(y, q);
  } else if (type === 'season') {
    const y = document.createElement('input');
    y.type = 'number'; y.min = '2000'; y.max = '2100';
    y.placeholder = 'Год'; y.value = new Date().getFullYear() + 1;
    y.id = 'yearInput';
    const s = document.createElement('select');
    s.id = 'seasonInput';
    [['spring', 'Весна'], ['summer', 'Лето'], ['autumn', 'Осень'], ['winter', 'Зима']]
      .forEach(([v, t]) => {
        const o = document.createElement('option');
        o.value = v; o.textContent = t;
        s.appendChild(o);
      });
    row.append(y, s);
  } else {
    const y = document.createElement('input');
    y.type = 'number'; y.min = '2000'; y.max = '2100';
    y.placeholder = 'Год'; y.value = new Date().getFullYear() + 1;
    y.id = 'yearInput';
    row.appendChild(y);
  }

  dateWrap.append(label, row);
}

dateTypeSel.addEventListener('change', renderDateInput);

// ---------- Сбор значения даты из формы ----------
function collectDate() {
  const type = dateTypeSel.value;
  const pad = (n) => String(n).padStart(2, '0');

  if (type === 'exact') {
    const v = ($('#dateInput') || {}).value;
    if (!v) return null;
    return { dateType: 'exact', date: v };
  }
  if (type === 'month') {
    const v = ($('#dateInput') || {}).value;
    if (!v) return null;
    return { dateType: 'month', date: v };
  }
  const year = ($('#yearInput') || {}).value;
  if (!year) return null;

  if (type === 'quarter') {
    const q = ($('#quarterInput') || {}).value || 'Q1';
    return { dateType: 'quarter', date: `${year}-${q}` };
  }
  if (type === 'season') {
    const s = ($('#seasonInput') || {}).value || 'spring';
    return { dateType: 'season', date: `${year}-${s}` };
  }
  return { dateType: 'year', date: String(year) };
}

// ---------- Добавление ----------
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  formMsg.className = 'form-msg';
  formMsg.textContent = '';

  const data = new FormData(form);
  const title = String(data.get('title') || '').trim();
  if (!title) { showMsg('Укажи название.', true); return; }

  const dateInfo = collectDate();
  if (!dateInfo) { showMsg('Укажи дату.', true); return; }

  const importance = Math.max(1, Math.min(5, Number(data.get('importance')) || 3));

  const game = {
    title,
    dateType: dateInfo.dateType,
    date: dateInfo.date,
    importance,
    who: data.get('who') || 'both',
    genre: String(data.get('genre') || '').trim(),
    description: String(data.get('description') || '').trim(),
    notes: String(data.get('notes') || '').trim(),
    createdAt: Date.now()
  };

  try {
    await set(push(gamesRef), game);
    form.reset();
    $('#f-importance').value = '3';
    renderDateInput();
    showMsg(`Добавлено: ${title}`);
  } catch (err) {
    console.error(err);
    showMsg('Ошибка записи в Firebase. Проверь правила доступа.', true);
  }
});

function showMsg(text, isErr = false) {
  formMsg.textContent = text;
  formMsg.className = 'form-msg' + (isErr ? ' err' : '');
}

// ---------- Удаление ----------
async function deleteGame(g) {
  if (!confirm(`Удалить «${g.title}»?`)) return;
  try {
    await remove(ref(db, `games/${g.id}`));
  } catch (err) {
    console.error(err);
    alert('Не удалось удалить. Проверь правила доступа Firebase.');
  }
}

// ============================================================
// Демо-данные
// ============================================================

const SEED = [
  { title: 'The Witcher 4', dateType: 'year', date: '2028', importance: 5, who: 'both', genre: 'Action RPG', description: 'Новая сага в мире Ведьмака на Unreal Engine 5.', notes: 'Ждём оба.' },
  { title: 'BioShock: Memento Mori', dateType: 'year', date: '2028', importance: 4, who: 'both', genre: 'FPS / immersive sim', description: 'Возвращение легендарной серии BioShock.', notes: '' },
  { title: 'Lies of P 2', dateType: 'year', date: '2027', importance: 4, who: 'liza', genre: 'Soulslike', description: 'Продолжение Lies of P по мотивам Пиноккио.', notes: 'Лиза — фанат сосаликов.' },
  { title: 'It Takes Another Two', dateType: 'year', date: '2028', importance: 3, who: 'both', genre: 'Co-op adventure', description: 'Кооперативное приключение на двоих.', notes: 'Играем вдвоём.' },
  { title: 'Lords of the Fallen 2', dateType: 'quarter', date: '2027-Q1', importance: 3, who: 'liza', genre: 'Soulslike', description: 'Продолжение мрачного соулслайка.', notes: '' },
  { title: 'God of War: Laufey', dateType: 'exact', date: '2027-02-16', importance: 5, who: 'both', genre: 'Action-adventure', description: 'Новая глава God of War.', notes: 'Точная дата — не пропустить!' },
  { title: 'The Witcher 3: Songs of the Past', dateType: 'year', date: '2027', importance: 4, who: 'both', genre: 'Action RPG', description: 'Новое приключение в мире Ведьмака 3.', notes: '' },
  { title: 'Fable', dateType: 'exact', date: '2027-02-23', importance: 4, who: 'max', genre: 'Action RPG', description: 'Перезапуск Fable от Playground Games.', notes: 'Макс ждёт больше всех.' },
  { title: "Assassin's Creed: Codename Hexe", dateType: 'year', date: '2027', importance: 3, who: 'liza', genre: 'Action-adventure', description: 'Мрачная часть AC про охоту на ведьм.', notes: '' }
];

function testGame() {
  const t = new Date();
  t.setDate(t.getDate() + 2); // послезавтра
  const iso = t.toISOString().slice(0, 10);
  return {
    title: '🎮 ТЕСТ: Проверка уведомлений',
    dateType: 'exact',
    date: iso,
    importance: 2,
    who: 'both',
    genre: 'Test',
    description: 'Тестовая запись, создана кнопкой демо-данных. Выходит послезавтра — должна прийти в Telegram.',
    notes: 'Удали, когда убедишься, что уведомления работают.'
  };
}

$('#seed-btn').addEventListener('click', async () => {
  if (!confirm('Добавить демо-игры (включая тестовую на послезавтра)?')) return;
  try {
    const all = [...SEED, testGame()];
    for (const g of all) {
      await set(push(gamesRef), { ...g, createdAt: Date.now() });
    }
    showMsg(`Загружено ${all.length} игр.`);
  } catch (err) {
    console.error(err);
    showMsg('Ошибка записи. Проверь правила доступа Firebase.', true);
  }
});

// ============================================================
// Фильтр «для кого»
// ============================================================

$('#who-filter').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-who]');
  if (!btn) return;
  filter = btn.dataset.who;
  document.querySelectorAll('#who-filter button').forEach((b) => {
    b.classList.toggle('active', b === btn);
  });
  render();
});

// ============================================================
// Настройки уведомлений (/settings)
// ============================================================

const SETTINGS_DEFAULTS = { leadDays: 90, freqDays: 7 };

function applySettings(s) {
  s = s || {};
  const lead = Number(s.leadDays) > 0 ? Number(s.leadDays) : SETTINGS_DEFAULTS.leadDays;
  const freq = Number(s.freqDays) > 0 ? Number(s.freqDays) : SETTINGS_DEFAULTS.freqDays;
  // Не затираем поле, если пользователь прямо сейчас его редактирует.
  if (document.activeElement !== setLeadEl) setLeadEl.value = lead;
  if (document.activeElement !== setFreqEl) setFreqEl.value = freq;
}

onValue(settingsRef, (snap) => applySettings(snap.val()), (err) => {
  console.error(err);
});

async function saveSettings() {
  const leadDays = Math.max(1, Math.min(365, Number(setLeadEl.value) || SETTINGS_DEFAULTS.leadDays));
  const freqDays = Math.max(1, Math.min(90, Number(setFreqEl.value) || SETTINGS_DEFAULTS.freqDays));
  setLeadEl.value = leadDays;
  setFreqEl.value = freqDays;
  setMsg.className = 'form-msg';
  setMsg.textContent = 'Сохраняю…';
  try {
    await set(settingsRef, { leadDays, freqDays, updatedAt: Date.now() });
    console.log(`Настройки уведомлений сохранены: leadDays=${leadDays}, freqDays=${freqDays}`);
    setMsg.textContent = `Сохранено: за ${leadDays} дн., раз в ${freqDays} дн.`;
  } catch (err) {
    console.error(err);
    setMsg.className = 'form-msg err';
    setMsg.textContent = 'Ошибка записи. Проверь правила доступа Firebase.';
  }
}

$('#settings-save').addEventListener('click', saveSettings);
// Дополнительно автосохранение при изменении поля — на случай, если кнопку не нажали.
setLeadEl.addEventListener('change', saveSettings);
setFreqEl.addEventListener('change', saveSettings);

// ============================================================
// Подписка на Firebase
// ============================================================

onValue(gamesRef, (snap) => {
  const val = snap.val() || {};
  games = Object.entries(val).map(([id, g]) => ({ id, ...g }));
  connStatus.textContent = 'online · Firebase';
  connStatus.className = 'status ok';
  render();
}, (err) => {
  console.error(err);
  connStatus.textContent = 'нет связи с Firebase';
  connStatus.className = 'status err';
});

// Первичная отрисовка формы
renderDateInput();
