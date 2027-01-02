'use strict';
const fs = require('node:fs');
const path = require('node:path');
const directory = path.join(__dirname, 'tv-logos');
/** @param {string} name */
function key(name) {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\+\s*1\b/g, 'plus')
    .replace(/plus1$/, 'plus')
    .replace(/5\*/g, '5star')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '')
    .replace(/(?:uhd|hd|sd)$/, '');
}
const files = new Map(
  fs
    .readdirSync(directory)
    .filter((f) => f.endsWith('.png'))
    .map((f) => [key(f.slice(0, -7)), f]),
);
const aliases = new Map(
  Object.entries({
    5: 'channel5',
    '5plus': 'channel5plus',
    more4: '4more',
    more4plus: '4moreplus',
    cbbc: 'bbccbbc',
    cbeebies: 'bbccbeebies',
    bbcrb1: 'bbcredbutton',
    adult1: 'adultsection',
    adult2: 'adultsection',
    adult3: 'adultsection',
    adult4: 'adultsection',
    adultbabestn: 'babestation',
    fr3: 'france3',
    adultsmiletv3: 'smiletv3',
    wedotvmoviesuk: 'wedotvmovies',
    lachainelequipe: 'lequipe',
    lcppublicsenat: 'lcp',
    lcpassembleenationale: 'lcp',
    franceinfochaine27: 'franceinfo',
    itv: 'itv1',
    bbc1: 'bbcone',
    bbc2: 'bbctwo',
    france3regions: 'france3',
    rmcdecouverte24: 'rmcdecouverte',
    aljazeeraeng: 'aljazeera',
  }),
);
/** @param {string} name */
function resolveLogo(name) {
  const id = key(name);
  const regional = ['bbcone', 'bbctwo', 'itv1', 'france3', 'stv'].find((prefix) =>
    id.startsWith(prefix),
  );
  return (
    files.get(aliases.get(id) || id) ||
    (regional && !id.includes('plus') ? files.get(regional) : undefined)
  );
}
/** @param {{id:number,name:string}[]} channels @param {unknown} requested */
// @llr LLR-SRV-CONFIG-029
function channelLogos(channels, requested) {
  /** @type {Record<string,string>} */
  const images = {};
  if (Array.isArray(requested)) {
    for (const id of requested.slice(0, 10)) {
      const channel = channels.find((c) => c.id === id);
      const file = channel && resolveLogo(channel.name);
      if (channel && file)
        images[String(channel.id)] = fs.readFileSync(path.join(directory, file)).toString('base64');
    }
  }
  return images;
}
module.exports = { channelLogos };
