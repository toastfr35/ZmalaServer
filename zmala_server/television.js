'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const { readJson, writeJson } = require('./json-file');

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
        Number(end) - Number(start) <= 86400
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
/** @param {InstanceType<typeof import('./store').Store>} store @param {string} account */
// @llr LLR-SRV-CONFIG-021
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
    /** @param {Data} input */
    sync(input) {
      const tv = load();
      const status = report(input);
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
        tv.pending.push(command(input, tv.report));
        writeJson(file, tv);
      }
      return tv;
    },
  };
}
module.exports = { television };
