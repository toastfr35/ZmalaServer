// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { readJson } = require('./json-file');
const { httpError } = require('./http/responses');

const DAY = 86400;
/** @typedef {{calls:number,seconds:number,partial:number,searches:number,voice:number,reasoning:number,web:number,total:number}} Totals */
/** @typedef {{days:Record<string, Totals>,seen:Record<string,number>}} Ledger */
/** @param {number} seconds */
const date = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);
/** @param {string} enrollmentFile */
const filename = (enrollmentFile) =>
  path.join(path.dirname(enrollmentFile), 'usage', path.basename(enrollmentFile));

/** @param {string} file @returns {Ledger} */
function read(file) {
  return readJson(file, () => ({ days: {}, seen: {} }));
}

function empty() {
  return {
    calls: 0,
    seconds: 0,
    partial: 0,
    searches: 0,
    voice: 0,
    reasoning: 0,
    web: 0,
    total: 0,
  };
}

/** @param {Totals} target @param {Totals} source */
function add(target, source) {
  for (const key of /** @type {(keyof Totals)[]} */ (Object.keys(target)))
    target[key] += source[key];
}

/** @param {unknown} value @param {number} max @returns {value is number} */
const count = (value, max) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;
/** @param {unknown} tokens @returns {tokens is number[]} */
const validTokens = (tokens) =>
  Array.isArray(tokens) && tokens.length === 3 && tokens.every((n) => count(n, 100000000));

// Standard USD list rates. Store the estimate once so future price changes leave history intact.
// https://developers.openai.com/api/docs/pricing
// @llr LLR-SRV-CONFIG-032
/** @param {string} enrollmentFile @param {Record<string,unknown>} receipt @param {number} [now] */
function record(enrollmentFile, receipt, now = Math.floor(Date.now() / 1000)) {
  const { version, id, ended, seconds, short, long, searches, partial } = receipt;
  if (
    version !== 1 ||
    Object.keys(receipt).length !== 8 ||
    typeof id !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) ||
    !count(ended, now + 300) ||
    ended < now - 31 * DAY ||
    !count(seconds, 86400) ||
    !count(searches, 10000) ||
    typeof partial !== 'boolean' ||
    !validTokens(short) ||
    !validTokens(long)
  )
    throw httpError(400, 'Invalid Astrid usage receipt.');
  const file = filename(enrollmentFile);
  const ledger = read(file);
  if (Object.hasOwn(ledger.seen, id)) return;
  const day = date(ended);
  const bucket = (ledger.days[day] ??= empty());
  if (bucket.calls >= 1440) throw httpError(429, 'Too many Astrid sessions.');
  const voice = (seconds * 0.05) / 60;
  const reasoning =
    (short[0] + short[1] * 0.05 + short[2] * 5 + long[0] * 2 + long[1] * 0.1 + long[2] * 7.5) /
    1000000;
  const web = searches * 0.01;
  add(bucket, {
    calls: 1,
    seconds,
    partial: Number(partial),
    searches,
    voice,
    reasoning,
    web,
    total: voice + reasoning + web,
  });
  ledger.seen[id] = ended;
  for (const [key, stamp] of Object.entries(ledger.seen))
    if (stamp < now - 31 * DAY) delete ledger.seen[key];
  const cutoff = date(now - 399 * DAY);
  for (const key of Object.keys(ledger.days)) if (key < cutoff) delete ledger.days[key];
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.' + randomUUID();
  try {
    fs.writeFileSync(tmp, JSON.stringify(ledger), { flag: 'wx', mode: 0o600, flush: true });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** @param {string} enrollmentFile @param {number} [now] */
function report(enrollmentFile, now = Math.floor(Date.now() / 1000)) {
  const { days } = read(filename(enrollmentFile));
  const today = date(now);
  const since =
    Object.keys(days)
      .filter((key) => key >= date(now - 399 * DAY) && key <= today)
      .sort()[0] ?? null;
  const month = empty();
  for (const [key, value] of Object.entries(days)) {
    if (key.slice(0, 7) === today.slice(0, 7) && key <= today) add(month, value);
  }
  const daily = Array.from({ length: 30 }, (_, i) => {
    const key = date(now - (29 - i) * DAY);
    return { date: key, total: days[key]?.total ?? 0 };
  });
  const d = new Date(now * 1000);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const first = since && since.slice(0, 7) === today.slice(0, 7) ? Number(since.slice(-2)) : 1;
  const observed = d.getUTCDate() - first + 1;
  const projected = since ? (month.total * (lastDay - first + 1)) / observed : null;
  return { since, today: days[today] ?? empty(), month, daily, projected, observed };
}

module.exports = { record, report };
