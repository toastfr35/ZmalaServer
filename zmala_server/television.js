'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const { readJson, writeJson } = require('./json-file');

const DAY_SECONDS = 24 * 60 * 60;
const MAX_PROGRAMMES = 1024;
const MAX_GUIDES = 64;
const GUIDE_TTL_MS = 5 * 60_000;
const EMPTY_GUIDE_TTL_MS = 15_000;
const GUIDE_TIMEOUT_MS = 30_000;

/** @typedef {{id:number,name:string,visible:boolean}} Channel
 * @typedef {{id:string,channel:number,title:string,start:number,end:number,state:string}} Recording
 * @typedef {{enabled:boolean,scan:string,channels:Channel[],recordings:Recording[]}} Report
 * @typedef {import('./types/contracts').JsonObject} Data
 * @typedef {{pending:Data[],report?:Report,seen?:number,result?:string}} Television */

/** @param {unknown} value */
function positive(value) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0)
    throw Error('Expected a positive integer.');
  return value;
}
/** @param {unknown} value */
function label(value) {
  if (typeof value !== 'string' || value.length > 160) throw Error('Invalid television text.');
  return value;
}
/** @param {Data} input @returns {Report} */
function report(input) {
  const { enabled, channels, recordings } = input;
  if (
    typeof enabled !== 'boolean' ||
    !Array.isArray(channels) ||
    channels.length > 500 ||
    !Array.isArray(recordings) ||
    recordings.length > 256
  )
    throw Error('Invalid TV status.');
  return {
    enabled,
    scan: label(input.scan),
    channels: channels.map((c) => ({
      id: positive(c.id),
      name: label(c.name),
      visible: c.visible === true,
    })),
    recordings: recordings.map((r) => ({
      id: label(r.id),
      channel: positive(r.channel),
      title: label(r.title),
      start: positive(r.start),
      end: positive(r.end),
      state: label(r.state),
    })),
  };
}
/** @param {Data} input @param {Report} current */
function command(input, current) {
  const { action, channel, start, end, recording } = input;
  const id = crypto.randomUUID();
  switch (action) {
    case 'scan':
      return { id, action };
    case 'enable':
      if (typeof input.enabled === 'boolean') return { id, action, enabled: input.enabled };
      break;
    case 'select': {
      const ids = new Set(current.channels.map((c) => c.id));
      if (
        Array.isArray(input.visible) &&
        input.visible.length <= ids.size &&
        input.visible.every((n) => ids.has(n))
      )
        return { id, action, visible: input.visible };
      break;
    }
    case 'schedule':
      if (
        current.channels.some((c) => c.id === channel) &&
        positive(end) > positive(start) &&
        Number(end) > Date.now() / 1000 &&
        Number(end) - Number(start) <= DAY_SECONDS
      )
        return { id, action, channel, start, end, title: label(input.title) };
      break;
    case 'cancel':
    case 'delete':
      if (
        current.recordings.some(
          (r) =>
            r.id === recording &&
            (action === 'cancel'
              ? ['scheduled', 'recording'].includes(r.state)
              : ['recorded', 'failed'].includes(r.state)),
        )
      )
        return { id, action, recording };
  }
  throw Error('Check the channel, recording and time, then refresh.');
}
// Listings are short-lived and never block the durable command queue.
/** @typedef {[number,number,string]} Programme */
/** @type {Map<string, {expires:number, programmes:Programme[]|null}>} */
const guides = new Map();

/** @param {unknown} row @param {number} now @returns {Programme} */
function programme(row, now) {
  if (!Array.isArray(row) || row.length !== 3) throw Error('Invalid programme.');
  const start = positive(row[0]);
  const end = positive(row[1]);
  if (end <= start || end - start > DAY_SECONDS || start > now / 1000 + 8 * DAY_SECONDS)
    throw Error('Invalid programme.');
  return [start, end, label(row[2])];
}

/** @param {string} file @param {Channel} station */
function guideKey(file, station) {
  return JSON.stringify([file, station.id, station.name]);
}

/** @param {string} file @param {Channel[]} channels @param {unknown} response */
function exchangeGuide(file, channels, response) {
  const now = Date.now();
  if (
    response &&
    typeof response === 'object' &&
    'channel' in response &&
    'programmes' in response
  ) {
    const channel = channels.find((c) => c.id === response.channel);
    const entry = channel && guides.get(guideKey(file, channel));
    const rows = response.programmes;
    if (
      entry &&
      !entry.programmes &&
      entry.expires > now &&
      Array.isArray(rows) &&
      rows.length <= MAX_PROGRAMMES
    ) {
      entry.programmes = rows.map((row) => programme(row, now));
      entry.expires = now + (rows.length ? GUIDE_TTL_MS : EMPTY_GUIDE_TTL_MS);
    }
  }
  if (!guides.size) return;
  return channels.find((c) => {
    const entry = guides.get(guideKey(file, c));
    return entry && !entry.programmes && entry.expires > now;
  })?.id;
}

/** @param {InstanceType<typeof import('./store').Store>} store @param {string} account */
// @llr LLR-SRV-CONFIG-029
function television(store, account) {
  const device = store.terminalAccount(account)?.device_id;
  if (!device) throw Error('Choose an enrolled terminal.');
  const file = path.join(
    store.dir,
    'television-' + crypto.createHash('sha256').update(device).digest('hex') + '.json',
  );
  /** @returns {Television} */
  const load = () => readJson(file, { pending: [] });
  return {
    /** @param {number} channel */
    guide(channel) {
      const station = load().report?.channels.find((c) => c.id === channel);
      if (!station) throw Error('Choose a reported channel.');
      const now = Date.now();
      for (const [key, value] of guides) if (value.expires <= now) guides.delete(key);
      const key = guideKey(file, station);
      const cached = guides.get(key);
      if (cached)
        return { programmes: cached.programmes?.filter((p) => p[1] > now / 1000) ?? null };
      if (guides.size >= MAX_GUIDES) guides.delete(guides.keys().next().value || '');
      guides.set(key, { expires: now + GUIDE_TIMEOUT_MS, programmes: null });
      return { programmes: null };
    },
    /** @param {Data} input */
    sync(input) {
      const tv = load();
      const status = report(input);
      const wantGuide = exchangeGuide(file, status.channels, input.guide);
      if (tv.pending.length && tv.pending[0].id === input.ack) {
        tv.pending.shift();
        tv.result = label(input.result);
      }
      if (
        JSON.stringify(status) !== JSON.stringify(tv.report) ||
        input.ack ||
        Date.now() - (tv.seen || 0) > 60000
      ) {
        tv.report = status;
        tv.seen = Date.now();
        writeJson(file, tv);
      }
      return {
        command: tv.pending[0] || null,
        ...(wantGuide ? { wantGuide } : {}),
        ...(Array.isArray(input.wantLogos)
          ? { logos: require('./tv-logos').channelLogos(status.channels, input.wantLogos) }
          : {}),
      };
    },
    /** @param {Data} [input] */
    manage(input) {
      const tv = load();
      if (input) {
        if (!tv.report || tv.pending.length >= 32) throw Error('Wait for the terminal to sync.');
        const next = command(input, tv.report);
        if (next.action === 'schedule') {
          const bookings = [
            ...tv.report.recordings.filter((r) => ['scheduled', 'recording'].includes(r.state)),
            ...tv.pending.filter((r) => r.action === 'schedule'),
          ];
          const conflict = bookings.find(
            (r) => Number(next.start) < Number(r.end) && Number(next.end) > Number(r.start),
          );
          if (conflict) {
            const name =
              tv.report.channels.find((c) => c.id === conflict.channel)?.name ||
              'Channel ' + conflict.channel;
            throw Error(
              'Recording conflict: ' +
                conflict.title +
                ' on ' +
                name +
                ' (' +
                new Date(Number(conflict.start) * 1000).toISOString() +
                ' to ' +
                new Date(Number(conflict.end) * 1000).toISOString() +
                ')',
            );
          }
        }
        tv.pending.push(next);
        writeJson(file, tv);
      }
      return tv;
    },
  };
}
module.exports = { television };
