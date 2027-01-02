// @ts-check
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { httpError } = require('./http/responses');

// @llr LLR-SRV-CONFIG-021
/** @typedef {InstanceType<typeof import('./store').Store>} Store */
/** @typedef {{text:string,category:string,date:string,hits:number}} HistoryNote */
/** @typedef {{key?:string,enabled?:boolean,captions?:boolean,profile?:Record<string,string>,memory?:{notes:string[],revision:string,enabled:boolean,archive?:HistoryNote[],auto?:string[]}}} Preference */

const defaults = {
  greeting: 'Bonjour, je suis Astrid, votre assistante virtuelle. Je vous écoute.',
  personality: 'Parle avec chaleur et calme. Vouvoie la personne. Réponds en une ou deux phrases.',
  goals:
    'Aide la personne au quotidien. Réponds simplement à ses questions et accompagne-la dans ses choix.',
  household: '',
  preferences: '',
};

/** @param {unknown} input */
function parseProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw httpError(400, 'Invalid Astrid profile.');
  /** @type {Record<string,string>} */
  const profile = {};
  for (const [name, value] of Object.entries(input)) {
    if (
      !Object.hasOwn(defaults, name) ||
      typeof value !== 'string' ||
      value.length > (name === 'greeting' ? 240 : 1200) ||
      (name === 'greeting' && /[<>]/.test(value)) ||
      /sk-[a-zA-Z0-9_-]{16,}/.test(value)
    )
      throw httpError(
        400,
        'Check the profile fields. Do not include keys or markup in the greeting.',
      );
    if (value.trim()) profile[name] = value.trim();
  }
  return profile;
}

/** @param {Store} store @param {string} id */
function adminSettings(store, id) {
  const value = read(enrollment(store, id).file);
  return { ...status(value), defaults, profile: value.profile || {}, memory: memoryOf(value) };
}

/** @param {Preference} value */
function memoryOf(value) {
  return value.memory ?? { revision: '', enabled: true, notes: [] };
}

/** @param {Preference} value @param {unknown} input @param {boolean} device */
function updateMemory(value, input, device) {
  const current = memoryOf(value);
  if (
    !input ||
    typeof input !== 'object' ||
    !('notes' in input) ||
    !Array.isArray(input.notes) ||
    input.notes.length > 30 ||
    input.notes.some(
      (n) =>
        typeof n !== 'string' ||
        !n.trim() ||
        n.length > 160 ||
        /[\r\n]/.test(n) ||
        /sk-[a-zA-Z0-9_-]{16,}/.test(n),
    ) ||
    !('revision' in input) ||
    !('enabled' in input) ||
    typeof input.enabled !== 'boolean'
  )
    throw httpError(400, 'Use up to 30 important notes without credentials.');
  if (current.revision !== input.revision)
    throw httpError(409, 'Memory changed. Reopen Astrid to review the latest notes.');
  if (device && (!current.enabled || !input.enabled || !value.key || value.enabled === false))
    throw httpError(403, 'Learning is disabled.');
  const archive = 'archive' in input ? input.archive : (current.archive ?? []);
  const auto = 'auto' in input ? input.auto : (current.auto ?? []);
  if (!Array.isArray(archive) || archive.length > 400 || !Array.isArray(auto) || auto.length > 30)
    throw httpError(400, 'Invalid memory size.');
  const notes = [...new Set(input.notes.map((n) => n.trim()))];
  const seen = new Set(notes.map((n) => n.toLowerCase()));
  const history = archive.map((n) => {
    if (
      !n ||
      typeof n.text !== 'string' ||
      !n.text.trim() ||
      n.text.length > 160 ||
      /[\r\n]|sk-[a-zA-Z0-9_-]{16,}/.test(n.text) ||
      typeof n.category !== 'string' ||
      !['Loisirs', 'Jardin', 'Culture', 'Télévision', 'Cuisine', 'Préférence', 'Autre'].includes(
        n.category,
      ) ||
      typeof n.date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(n.date) ||
      !Number.isFinite(Date.parse(n.date)) ||
      new Date(n.date).toISOString().slice(0, 10) !== n.date ||
      n.date.startsWith('0000') ||
      !Number.isInteger(n.hits) ||
      n.hits < 1 ||
      n.hits > 9999
    )
      throw httpError(400, 'Invalid long-term note.');
    const text = n.text.trim();
    if (seen.has(text.toLowerCase())) throw httpError(400, 'Remove duplicate notes before saving.');
    seen.add(text.toLowerCase());
    return { text, category: n.category, date: n.date, hits: n.hits };
  });
  if (device && current.notes.some((n) => !current.auto?.includes(n) && !notes.includes(n)))
    throw httpError(409, 'Pinned notes can only be changed by the administrator.');
  value.memory = {
    notes,
    archive: history,
    auto: notes.filter(
      (n) =>
        auto.includes(n) && (!device || !current.notes.includes(n) || current.auto?.includes(n)),
    ),
    enabled: input.enabled,
    revision: randomUUID(),
  };
}

/** Follow enrollment through account reassignment. Never serialize the key into server.json.
 * @param {Store} store @param {string} id */
function enrollment(store, id) {
  const account = store.terminalAccount(id);
  if (!account) throw httpError(403, 'A terminal account is required.');
  const digest = createHash('sha256')
    .update(JSON.stringify([account.device_id, account.device_token]))
    .digest('hex');
  return { serial: account.device_id, file: path.join(store.dir, 'astrid', digest + '.json') };
}

/** @param {string} file @returns {Preference} */
function read(file) {
  if (!fs.existsSync(file)) return {};
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      (value.enabled === undefined || typeof value.enabled === 'boolean') &&
      (value.key === undefined || validKey(value.key))
    )
      return value;
  } catch {
    /* Never expose parse errors containing credentials. */
  }
  throw httpError(503, 'Astrid settings unavailable.');
}

/** @param {unknown} key */
function validKey(key) {
  return typeof key === 'string' && /^sk-[a-zA-Z0-9_-]{16,1024}$/.test(key);
}

/** @param {Preference} value */
function status(value) {
  return {
    astrid_captions: value.captions === true,
    astrid_configured: !!value.key,
    astrid_enabled: !!value.key && value.enabled !== false,
  };
}

/** @param {Store} store @param {string} id */
function astridStatus(store, id) {
  try {
    return status(read(enrollment(store, id).file));
  } catch {
    return status({});
  } // The rest of the terminal must remain usable.
}

/** @param {Store} store @param {string} id @param {Record<string,unknown>} change */
function changeAstrid(store, id, change, device = false) {
  const { file, serial } = enrollment(store, id);
  if (change.serial !== serial)
    throw httpError(409, 'Terminal association changed. Reload the page.');
  const value = read(file);
  if (Object.keys(change).length !== 2) throw httpError(400, 'Choose one Astrid setting.');
  if ('memory' in change) updateMemory(value, change.memory, device);
  else if ('profile' in change) value.profile = parseProfile(change.profile);
  else if (typeof change.captions === 'boolean') value.captions = change.captions;
  else if (typeof change.enabled === 'boolean') {
    if (!value.key) throw httpError(409, 'Set an OpenAI key first.');
    value.enabled = change.enabled;
  } else if (change.remove === true) delete value.key;
  else if (typeof change.key === 'string' && validKey(change.key.trim()))
    value.key = change.key.trim();
  else throw httpError(400, 'Enter a valid OpenAI API key.');
  const temporary = file + '.' + randomUUID();
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(temporary, JSON.stringify(value), { flag: 'wx', mode: 0o600, flush: true });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  store.changed();
  return status(value);
}

/** @param {Store} store @param {string} id */
function liveSettings(store, id) {
  const value = read(enrollment(store, id).file);
  if (!value.key || value.enabled === false) throw httpError(403, 'Astrid is unavailable.');
  return { key: value.key, profile: { ...defaults, ...value.profile }, memory: memoryOf(value) };
}

/** @param {import('node:http').IncomingMessage} req */
function requireHttps(req) {
  if (!('encrypted' in req.socket && req.socket.encrypted === true))
    throw httpError(403, 'Astrid requires HTTPS.');
}
module.exports = {
  adminSettings,
  astridStatus,
  changeAstrid,
  liveSettings,
  requireHttps,
  enrollment,
};
