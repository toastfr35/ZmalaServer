// @ts-check
// @llr LLR-SRV-CONFIG-030
'use strict';
const { httpError } = require('./http/responses');
/** @typedef {import('./types/contracts').RadioStation} Station */
/** @typedef {import('./types/contracts').TerminalProfile} Profile */

/** @type {Station[]} */
const defaults = [
  ['franceinter', 'France Inter', 'Généraliste'],
  ['franceinfo', 'franceinfo', 'Actualités'],
  ['franceculture', 'France Culture', 'Culture et société'],
  ['francemusique', 'France Musique', 'Classique et jazz'],
  ['fip', 'FIP', 'Musiques du monde'],
  ['europe', 'Europe 1', 'Actualités et débats'],
].map(([key, name, genre]) => ({
  key,
  name,
  genre,
  codec: 'MP3',
  url:
    key === 'europe'
      ? 'https://europe1.lmn.fm/europe1.mp3'
      : 'https://icecast.radiofrance.fr/' + key + '-midfi.mp3',
}));

/** @param {Profile} profile */
function favourites(profile) {
  return profile.radio_stations ?? defaults;
}

/** @type {Map<string,Station>} */
const recent = new Map();
/** @param {Profile} profile @param {unknown} keys @param {unknown} expected */
function resolveStations(profile, keys, expected) {
  const current = favourites(profile);
  if (JSON.stringify(current.map((s) => s.key)) !== JSON.stringify(expected))
    throw httpError(409, 'Favourites changed. Reload the terminal page before saving.');
  if (!Array.isArray(keys) || keys.length > 12 || new Set(keys).size !== keys.length)
    throw httpError(400, 'Choose up to 12 different stations.');
  return keys.map((key) => {
    const station = [...current, ...defaults].find((item) => item.key === key) || recent.get(key);
    if (!station) throw httpError(400, 'Unknown station. Please search again.');
    return station;
  });
}

/** @param {unknown} row @returns {Station | undefined} */
function frenchStation(row) {
  if (!row || typeof row !== 'object') return;
  const entry = /** @type {Record<string,unknown>} */ (row);
  const { stationuuid: key, name, countrycode, codec, hls, lastcheckok } = entry;
  if (
    countrycode !== 'FR' ||
    lastcheckok !== 1 ||
    hls !== 0 ||
    typeof key !== 'string' ||
    !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(key) ||
    typeof name !== 'string' ||
    !name.trim() ||
    typeof codec !== 'string' ||
    !['MP3', 'AAC', 'AAC+'].includes(codec)
  )
    return;
  for (const raw of [entry.url_resolved, entry.url]) {
    if (typeof raw !== 'string' || raw.length > 512 || !URL.canParse(raw)) continue;
    const url = new URL(raw);
    if (
      url.protocol !== 'https:' ||
      url.port ||
      url.username ||
      url.password ||
      !/\.[a-z]{2,}$/i.test(url.hostname) ||
      /\.(local|internal|localhost)$/i.test(url.hostname) ||
      /\.(m3u8?|pls|asx)$/i.test(url.pathname)
    )
      continue;
    return {
      key,
      name: name.trim().replace(/\s+/g, ' ').slice(0, 64),
      genre: 'France',
      url: url.href,
      codec: codec === 'MP3' ? 'MP3' : 'AAC',
    };
  }
}

/** @param {string} text */
const normalise = (text) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f\s]/g, '');
/** @param {string} query */
async function search(query) {
  const name = query.trim();
  if (name.length > 80) throw httpError(400, 'Search for a shorter name.');
  const results = defaults.filter((s) => normalise(s.name).includes(normalise(name)));
  const params = new URLSearchParams({
    countrycode: 'FR',
    name,
    hidebroken: 'true',
    limit: '160',
    order: 'clickcount',
    reverse: 'true',
  });
  const mirrors = ['de1', 'at1', 'fi1'];
  const start = Math.floor(Math.random() * mirrors.length);
  for (let i = 0; i < mirrors.length; i++) {
    const mirror = mirrors[(start + i) % mirrors.length];
    try {
      const response = await fetch(
        'https://' + mirror + '.api.radio-browser.info/json/stations/search?' + params,
        {
          signal: AbortSignal.timeout(4500),
          redirect: 'error',
          headers: { 'User-Agent': 'ZmalaRadio/1.0' },
        },
      );
      if (!response.ok) continue;
      const rows = await response.json();
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        const station = frenchStation(row);
        if (
          !station ||
          results.some(
            (s) => s.key === station.key || normalise(s.name) === normalise(station.name),
          )
        )
          continue;
        results.push(station);
        recent.delete(station.key);
        recent.set(station.key, station);
        if (recent.size > 2048) recent.delete(recent.keys().next().value || '');
        if (results.length >= 40) break;
      }
      return results;
    } catch {
      /* Try the next directory mirror. */
    }
  }
  if (results.length) return results;
  throw httpError(503, 'Radio Browser is unavailable. Please try again.');
}
module.exports = { favourites, resolveStations, search };
