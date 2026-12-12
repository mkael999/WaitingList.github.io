// ============================================================
// Telegram-нотификатор для GitHub Actions.
// Читает игры из Firebase Realtime Database (REST), находит релизы
// в ближайшем окне и отправляет уведомление в Telegram.
//
// Переменные окружения:
//   TELEGRAM_TOKEN    — токен бота (GitHub Secret, НИКОГДА не в коде)
//   TELEGRAM_CHAT_ID  — id чата/пользователя для отправки
//   FIREBASE_DB_URL   — URL базы (по умолчанию из проекта)
//   WINDOW_DAYS       — окно поиска в днях (по умолчанию 90)
//   NOTIFY_MODE       — "once" (по умолчанию) или "daily"
//   ALWAYS_SEND       — "true" — слать сообщение даже если релизов нет
//   FORCE_TEST        — "true" или флаг --test — тестовый прогон
// ============================================================

import { sortGames, dateLabel, whoLabel, inWindow, starsString } from '../js/data.js';

const TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const DB_URL = (process.env.FIREBASE_DB_URL || 'https://thecleancode-abe25-default-rtdb.firebaseio.com').replace(/\/+$/, '');
const WINDOW_DAYS = Number(process.env.WINDOW_DAYS || 90);
const MODE = (process.env.NOTIFY_MODE || 'once').toLowerCase();
const ALWAYS_SEND = process.env.ALWAYS_SEND === 'true';
const FORCE = process.argv.includes('--test') || process.env.FORCE_TEST === 'true';

if (!TOKEN) { console.error('✖ TELEGRAM_TOKEN не задан'); process.exit(1); }
if (!CHAT_ID) { console.error('✖ TELEGRAM_CHAT_ID не задан'); process.exit(1); }

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&').replace(/</g, '<').replace(/>/g, '>');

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
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0));
  const to = new Date(from.getTime() + WINDOW_DAYS * 86400000);

  console.log(`Окно: ${from.toISOString().slice(0, 10)} .. ${to.toISOString().slice(0, 10)} (${WINDOW_DAYS} дн.)`);

  const raw = (await getJson('/games.json')) || {};
  const all = Object.entries(raw).map(([id, g]) => ({ id, ...g }));

  let upcoming = sortGames(all.filter((g) => inWindow(g, from, to)));
  console.log(`Всего игр: ${all.length}; попадают в окно: ${upcoming.length}`);

  let notified = {};
  if (MODE === 'once' && !FORCE) {
    try { notified = (await getJson('/notified.json')) || {}; }
    catch (e) { console.warn('Не удалось прочитать /notified:', e.message); }
    upcoming = upcoming.filter((g) => notified[g.id] !== g.date);
    console.log(`После фильтра «уже уведомляли»: ${upcoming.length}`);
  }

  if (!upcoming.length && !FORCE && !ALWAYS_SEND) {
    console.log('Нечего отправлять.');
    return;
  }

  let text;
  if (FORCE) {
    const body = upcoming.length
      ? buildMessage(upcoming, WINDOW_DAYS)
      : `🧪 <b>ТЕСТ</b>\nРелизов в окне нет, но уведомления настроены верно.\n\n<i>WaitingList</i>`;
    text = `🧪 <b>ТЕСТОВЫЙ ЗАПУСК</b>\n\n${body}`;
  } else {
    text = buildMessage(upcoming, WINDOW_DAYS);
  }

  await sendMessage(text);
  console.log('✓ Сообщение отправлено.');

  // Отмечаем уведомлённые игры (если разрешена запись)
  if (MODE === 'once') {
    for (const g of upcoming) {
      try { await putJson(`/notified/${g.id}.json`, g.date); }
      catch (e) { console.warn(`Не удалось отметить ${g.id}: ${e.message}`); }
    }
  }
}

main().catch((err) => {
  console.error('✖ Ошибка:', err.message);
  process.exit(1);
});
