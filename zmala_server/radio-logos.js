// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const folder = path.join(__dirname, 'radio-logos');
/** @type {Map<string,string>} */
const stations = new Map();
/** @type {Map<string,{offset:number,length:number}>} */
const images = new Map();

// @llr LLR-SRV-CONFIG-030
// The index contains no remote URLs. A station's stream and artwork can change independently.
try {
  const index = fs.readFileSync(path.join(folder, 'index.tsv'), 'utf8');
  for (const line of index.trim().split(/\r?\n/)) {
    const [key, digest, start, size] = line.split('\t');
    if (!/^[a-f0-9]{64}$/.test(digest)) continue;
    stations.set(key, digest);
    images.set(digest, { offset: Number(start), length: Number(size) });
  }
} catch {
  console.warn('Radio artwork unavailable. Terminals will use local artwork.');
}

/** @param {import('./types/contracts').RadioStation[]} list */
function logos(list) {
  if (!stations.has('*')) return {};
  return Object.fromEntries(
    list.map(({ key }) => {
      const digest = stations.get(key) || stations.get('*');
      return [key, '/api/radio-logos/' + digest + '.png'];
    }),
  );
}

/** @param {string} digest */
async function image(digest) {
  const entry = images.get(digest);
  if (!entry || !(entry.length > 0 && entry.length <= 65536)) return;
  const file = await fs.promises.open(path.join(folder, 'images.pack'), 'r').catch(() => null);
  if (!file) return;
  try {
    const bytes = Buffer.alloc(entry.length);
    const result = await file.read(bytes, 0, entry.length, entry.offset);
    if (
      result.bytesRead === entry.length &&
      createHash('sha256').update(bytes).digest('hex') === digest
    )
      return bytes;
  } finally {
    await file.close();
  }
}
module.exports = { logos, image };
