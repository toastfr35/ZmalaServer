// @llr LLR-SRV-CONFIG-030
import { api, el, actionButton } from './admin-shared.js';
/** @typedef {import('../types/contracts').RadioStation} Station */

/** @param {HTMLDetailsElement} section @param {string} id */
export function buildRadio(section, id) {
  const url = '/api/radio?id=' + encodeURIComponent(id);
  const box = el('div', null, 'radio-panel');
  const list = el('div');
  const results = el('div', null, 'radio-results');
  const count = el('strong');
  const message = el('small');
  message.setAttribute('role', 'status');
  const search = el('form', null, 'radio-line');
  const input = el('input');
  input.type = 'search';
  input.placeholder = 'Station name';
  input.maxLength = 80;
  input.setAttribute('aria-label', 'Search French stations');
  const find = el('button', 'Search', 'secondary');
  search.append(input, find);
  const save = actionButton(
    'Save favourites',
    async () => {
      const stations = keys();
      save.disabled = true;
      box.inert = true;
      try {
        await api(url, 'PUT', { expected, stations });
        expected = stations;
        message.textContent = 'Favourites saved';
      } catch (error) {
        message.textContent = error instanceof Error ? error.message : 'Could not save favourites.';
        save.disabled = false;
      } finally {
        box.inert = false;
      }
    },
    'primary',
  );
  const header = el('div', null, 'radio-line');
  header.append(count, save);
  const left = el('div');
  left.append(header, message, list);
  const right = el('div');
  right.append(
    el('strong', 'French stations'),
    search,
    results,
    el('small', 'Radio Browser · Direct HTTPS streams'),
  );
  box.append(left, right);
  const loading = el('div', null, 'radio-panel');
  section.append(loading);
  /** @type {Station[]} */
  let chosen = [];
  /** @type {Station[]} */
  let matches = [];
  /** @type {WeakMap<Station,string>} */
  const artwork = new WeakMap();
  /** @param {Station[]} stations @param {Record<string,string>} [logos] */
  function rememberLogos(stations, logos) {
    for (const station of stations) {
      const url = logos?.[station.key];
      if (url && /^\/api\/radio-logos\/[a-f0-9]{64}\.png$/.test(url)) artwork.set(station, url);
    }
  }
  /** @type {string[]} */
  let expected = [];
  const keys = () => chosen.map((s) => s.key);
  /** @param {Station} station */
  function row(station) {
    const line = el('div', null, 'radio-line radio-station');
    const label = el('span', station.name);
    const logo = artwork.get(station);
    if (logo) {
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = logo;
      img.onerror = () => img.remove();
      line.append(img);
    }
    label.title = station.name;
    line.append(label);
    return line;
  }
  function showMatches() {
    results.replaceChildren();
    if (!matches.length) results.append(el('small', 'No matching stations. Try a different name.'));
    for (const station of matches) {
      const line = row(station);
      const picked = keys().includes(station.key);
      const add = actionButton(picked ? 'Added' : 'Add', () => {
        chosen.push(station);
        render();
      });
      add.disabled = picked || chosen.length >= 12;
      add.setAttribute('aria-label', (picked ? 'Added ' : 'Add ') + station.name);
      line.append(el('small', station.codec), add);
      results.append(line);
    }
  }
  function render() {
    count.textContent = 'Favourites · ' + chosen.length + ' / 12';
    save.disabled = JSON.stringify(keys()) === JSON.stringify(expected);
    message.textContent = !chosen.length
      ? 'An empty list hides Radio on the terminal.'
      : chosen.length === 12
        ? 'Remove a station to add another.'
        : save.disabled
          ? 'In terminal order'
          : 'Unsaved changes';
    list.replaceChildren();
    chosen.forEach((station, i) => {
      const line = row(station);
      line.prepend(el('b', String(i + 1)));
      for (const [direction, symbol] of /** @type {const} */ ([
        [-1, '↑'],
        [1, '↓'],
        [0, '×'],
      ])) {
        const button = actionButton(symbol, () => {
          chosen.splice(i, 1);
          if (direction) chosen.splice(i + direction, 0, station);
          render();
        });
        button.disabled = direction !== 0 && !chosen[i + direction];
        button.title =
          (direction === -1 ? 'Move up ' : direction ? 'Move down ' : 'Remove ') + station.name;
        button.setAttribute('aria-label', button.title);
        line.append(button);
      }
      list.append(line);
    });
    if (!find.disabled) showMatches();
  }
  async function lookup() {
    find.disabled = true;
    results.textContent = 'Searching…';
    try {
      const data = /** @type {{results:Station[],logos?:Record<string,string>}} */ (
        /** @type {unknown} */ (await api(url + '&q=' + encodeURIComponent(input.value)))
      );
      matches = data.results;
      rememberLogos(matches, data.logos);
      showMatches();
    } catch (error) {
      results.textContent = error instanceof Error ? error.message : 'Search unavailable.';
    } finally {
      find.disabled = false;
    }
  }
  search.onsubmit = (event) => {
    event.preventDefault();
    if (!find.disabled) void lookup();
  };
  let started = false;
  section.addEventListener('toggle', async () => {
    if (!section.open || started) return;
    started = true;
    loading.textContent = 'Loading favourites…';
    try {
      const data = /** @type {{stations:Station[],logos?:Record<string,string>}} */ (
        /** @type {unknown} */ (await api(url))
      );
      rememberLogos(data.stations, data.logos);
      chosen = data.stations;
      expected = keys();
      render();
      loading.replaceWith(box);
      await lookup();
    } catch (error) {
      started = false;
      loading.textContent = error instanceof Error ? error.message : 'Could not load favourites.';
    }
  });
}
