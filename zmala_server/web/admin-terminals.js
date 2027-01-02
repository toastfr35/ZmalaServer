import {
  terminalSelect,
  terminalInput,
  terminalUser,
  buildCallFields,
  buildVideoFields,
  buildAudioFields,
  buildGeneralFields,
} from './admin-terminalfields.js';
import { query } from './admin-shared.js';
// Device association and settings editor. Serial numbers identify hardware independently of SIP usernames.
import {
  el,
  badge,
  avatar,
  online,
  registered,
  submit,
  api,
  notice,
  actionButton,
  setView,
  empty,
  link,
  confirm,
} from './admin-shared.js';
import { state, routes, $ } from './admin-state.js';
import { openWifi, serverPdf } from './admin-setup.js';
import { openConsole } from './admin-console.js';
import { buildRadio } from './admin-radio.js';
import { openDeveloperAccess } from './admin-developer.js';
/** @param {HTMLElement} card @param {string} title @param {string} kind @returns {import('../types/admin-dom').TerminalForm} */
export function terminalForm(card, title, kind) {
  const form = Object.assign(el('form', null, 'terminal-settings-form'), {
    fields: /** @type {Record<string, HTMLInputElement | HTMLSelectElement>} */ ({}),
    errorId: '',
  });
  form.dataset.kind = kind;
  form.setAttribute('aria-label', `${title} for ${terminalId(card)}`);
  form.append(el('h3', title));
  const error = el('p', null, 'banner error');
  error.id = `terminal-${kind}-error-${terminalId(card)}`;
  error.hidden = true;
  error.setAttribute('role', 'alert');
  form.errorId = error.id;
  form.append(error);
  form.addEventListener('input', () => {
    form.dataset.dirty = 'true';
    card.dataset.dirty = 'true';
    updateTerminalSaveState(card);
  });
  form.addEventListener('change', () => {
    form.dataset.dirty = 'true';
    card.dataset.dirty = 'true';
    updateTerminalSaveState(card);
  });
  return form;
}
/** @param {import('../types/admin-dom').TerminalForm} form @param {HTMLElement} card */
export function savedTerminalForm(form, card) {
  form.dataset.dirty = 'false';
  card.dataset.dirty = String(!!card.querySelector('form[data-dirty="true"]'));
  updateTerminalSaveState(card);
}
// @llr LLR-SRV-UI-017
/** @param {HTMLElement} card */
function updateTerminalSaveState(card) {
  const status = card.querySelector('.terminal-save-state');
  if (status)
    status.textContent = card.querySelector('form[data-kind=devices][data-dirty=true]')
      ? 'Unsaved settings'
      : 'Settings saved';
}
/** @param {HTMLElement} list @param {string} label @param {string} value */
function terminalDetail(list, label, value) {
  const row = el('div');
  row.append(el('dt', label), el('dd', value));
  list.append(row);
}
// @llr LLR-SRV-UI-017
/** @param {HTMLElement} summary @param {import('../types/contracts').TerminalStatus | undefined} status @param {boolean} fresh */
function appendTerminalHardware(summary, status, fresh) {
  if (!fresh) {
    terminalDetail(summary, 'Remote', 'Status unavailable');
    terminalDetail(summary, 'C10/C20', 'Status unavailable');
    return;
  }
  /** @type {Record<string, string>} */
  const remote = {
    connected: 'Connected',
    disconnected: 'Disconnected',
    unpaired: 'Not paired',
    blocked: 'Blocked',
    bluetooth_unavailable: 'Bluetooth unavailable',
    input_unavailable: 'input unavailable',
  };
  /** @type {Record<string, string>} */
  const camera = {
    connected: 'Connected',
    disconnected: 'Disconnected',
    off: 'Powered off',
    on: 'Powered on (connection unknown)',
    waking: 'Waking',
    switching: 'Changing power',
    error: 'Power/recovery error',
  };
  const battery = status?.remote_battery;
  terminalDetail(summary, 'Remote', remote[status?.remote_status || ''] || 'Unknown');
  terminalDetail(
    summary,
    'Remote battery',
    typeof battery === 'number' ? battery + '%' : 'Unknown',
  );
  const cameraState = status?.camera_status;
  let cameraDetail = camera[cameraState || ''];
  if (typeof status?.camera_powered === 'boolean') {
    const power = status.camera_powered ? 'on' : 'off';
    if (!cameraDetail) cameraDetail = 'Powered ' + power;
    else if (cameraState !== power) cameraDetail += ' · Power ' + power;
  }
  terminalDetail(summary, 'C10/C20', cameraDetail || 'Unknown');
}
/** @param {HTMLElement} connection
 * @param {import('../types/contracts').TerminalUpdateStatus | undefined} update
 * @param {number} [now] */
export function appendTerminalUpdate(connection, update, now = Date.now()) {
  // @llr LLR-SRV-MAINT-022
  if (update) {
    const age = now - Date.parse(update.received_at);
    const fresh = age >= 0 && age <= 60000;
    /** @type {Record<string, string>} */
    const phases = {
      idle: 'Up to date',
      request: 'Waiting for inactivity',
      updating: 'Applying update',
      checking: 'Checking update',
      rollback: 'Restoring previous version',
      recovery_failed: 'Recovery needs attention',
    };
    const detail = fresh
      ? update.error
        ? 'Update retry pending'
        : update.phase === 'idle' && update.available && update.available !== update.installed
          ? 'Update available'
          : phases[update.phase] || 'Update status unknown'
      : 'Update status unavailable';
    connection.append(
      badge(
        (update.installed ? 'Version ' + update.installed + ' · ' : '') + detail,
        fresh && update.phase === 'idle' && !update.error ? 'success' : 'neutral',
      ),
    );
  }
}
/** @param {HTMLElement} card @param {string} id */
export function terminalCardState(card, id) {
  const summary = query(card, '.terminal-summary');
  const fresh = online(id);
  const sipRegistered = registered(id);
  const status = state.model.terminal_statuses[id];
  const quick = query(card, '.terminal-quick-status');
  quick.replaceChildren(
    badge(fresh ? 'Terminal online' : 'Terminal offline', fresh ? 'success' : 'neutral'),
    el('span', sipRegistered ? 'SIP registered' : 'SIP offline'),
  );
  if (fresh && typeof status?.remote_battery === 'number')
    quick.append(el('span', `Remote ${status.remote_battery}%`));
  if (fresh && status?.camera_status === 'connected') quick.append(el('span', 'Camera connected'));
  summary.replaceChildren();
  /** @param {string} title */
  function statusGroup(title) {
    const group = el('div', null, 'terminal-status-group');
    const rows = el('dl');
    group.append(el('h3', title), rows);
    summary.append(group);
    return { group, rows };
  }
  const connection = statusGroup('Connection');
  const hardware = statusGroup('Remote & camera');
  const features = statusGroup('Call features');
  terminalDetail(connection.rows, 'SIP', sipRegistered ? 'Registered' : 'Offline');
  if (id === state.model.local_terminal_id)
    terminalDetail(connection.rows, 'Server', 'Local terminal');
  appendTerminalUpdate(connection.group, status?.update);
  appendTerminalHardware(hardware.rows, status, fresh);
  if (state.model.profiles[id].auto_framing === true) {
    const framingStatus = status?.auto_framing_status;
    /** @type {Record<string, string>} */
    const labels = {
      active: 'Active',
      waiting: 'Ready for a call',
      unavailable: 'Unavailable · full view',
      unsupported: 'Requires a Pi C10/C20 terminal',
    };
    terminalDetail(features.rows, 'Automatic framing', labels[framingStatus || ''] || 'Pending');
  }
  if (
    (state.model.profiles[id].audio_profile || 'normal') === 'speech' &&
    status?.requested_audio_profile === 'speech'
  )
    terminalDetail(
      features.rows,
      'Speech audio',
      status.audio_profile === 'speech' ? 'Active' : 'Unavailable · normal audio',
    );
  features.group.hidden = !features.rows.children.length;
  card
    .querySelectorAll('form')
    .forEach((form) =>
      form.setAttribute(
        'aria-label',
        `${form.dataset.kind === 'association' ? 'Account association' : 'Terminal settings'} for ${id}`,
      ),
    );
}
/** @param {HTMLElement} card @param {string} key @param {string} title @param {string} [description] */
function terminalSection(card, key, title, description) {
  const section = el('details', null, 'terminal-section terminal-' + key);
  const heading = el('summary');
  heading.append(el('span', title));
  if (description) heading.append(el('small', description));
  section.append(heading);
  section.dataset.section = key;
  section.setAttribute('name', 'terminal-sections-' + terminalId(card));
  return section;
}
/** @param {HTMLElement} card @param {string} id */
function buildDevicesForm(card, id) {
  // Keep the revision that produced these controls, even while polling updates state.model.
  const configurationVersion = state.model.configuration_version;
  const devices = terminalForm(card, 'Terminal settings', 'devices');
  devices.configurationVersion = configurationVersion;
  query(devices, 'h3').remove();
  // @llr LLR-SRV-UI-017
  // Keep saving beside the draft status while the long form scrolls.
  const saveBar = el('div', null, 'terminal-save-bar');
  const saveState = el('span', 'Settings saved', 'terminal-save-state');
  saveState.setAttribute('role', 'status');
  const save = el('button', 'Save changes', 'primary');
  save.type = 'submit';
  saveBar.append(saveState, save);
  // Separate visual groups share one form and one save action.
  /** @param {string} key @param {string} title @param {string} description */
  const group = (key, title, description) => {
    const section = terminalSection(card, key, title, description);
    const fields = el('div', null, 'terminal-options');
    section.append(fields);
    devices.append(section);
    return fields;
  };
  const user = terminalUser(id);
  const profile = state.model.profiles[id];
  const language = state.model.terminal_languages.find(
    (entry) => entry.code === (profile.language || 'en'),
  );
  const ringtone = state.model.ringtone_choices.find((entry) => entry.id === profile.ringtone);
  buildCallFields(
    devices,
    group('calls', 'Calls', user.auto_answer ? 'Auto-answer on' : 'Auto-answer off'),
    id,
  );
  buildVideoFields(
    devices,
    group(
      'video',
      'Video',
      `${profile.video_resolution || '720p'} · ${profile.video_fps ?? 15} fps`,
    ),
    id,
  );
  buildAudioFields(
    devices,
    group(
      'audio',
      'Audio',
      `${profile.audio_profile === 'speech' ? 'Speech' : 'Normal audio'} · ${ringtone?.name || 'Nokia'}`,
    ),
    id,
  );
  buildGeneralFields(
    devices,
    group(
      'general',
      'General',
      `${language?.native || 'English'} · ${profile.carousel_portraits ?? 3} portraits`,
    ),
    id,
  );
  devices.append(buildTerminalTools(card), saveBar);
  // A user can save from a different section after editing a numeric field.
  devices.addEventListener(
    'invalid',
    (event) => {
      const section =
        event.target instanceof HTMLElement && event.target.closest('.terminal-section');
      if (section instanceof HTMLDetailsElement) section.open = true;
    },
    true,
  );
  devices.onsubmit = (e) => {
    e.preventDefault();
    return submit(
      devices,
      async () => {
        const fields = devices.fields,
          currentId = terminalId(card);
        await api('/api/settings', 'PUT', {
          terminal_id: currentId,
          configuration_version: devices.configurationVersion,
          display_name: state.model.profiles[currentId].display_name,
          auto_answer: terminalInput(devices, 'autoAnswer').checked,
          auto_answer_seconds: Number(fields.countdown.value),
          language: fields.language.value,
          command_shell: state.model.profiles[currentId].command_shell || 'powershell',
          audio_profile: fields.audioProfile.value,
          video_resolution: fields.videoResolution.value,
          video_fps: Number(fields.videoFps.value),
          carousel_portraits: Number(fields.carouselPortraits.value),
          tv_idle_seconds: Number(fields.tvIdleSeconds.value),
          usb_idle_seconds: Number(fields.usbIdleSeconds.value),
          usb_power: fields.usbPower.value,
          tv_profile: fields.tvProfile.value,
          auto_framing: terminalInput(devices, 'autoFraming').checked,
          c20_speaker_volume: Number(fields.c20SpeakerVolume.value),
          ringtone_volume: Number(fields.ringtoneVolume.value),
          action_sound_volume: Number(fields.actionSoundVolume.value),
          // @llr LLR-SRV-CONFIG-024
          ringtone: fields.ringtone.value,
          camera: '',
          microphone: '',
          speaker: '',
        });
        savedTerminalForm(devices, card);
        await state.refresh(true);
        notice(`Saved terminal settings for ${currentId}.`);
      },
      devices.errorId,
    );
  };
  return devices;
}
/** @param {HTMLElement} card */
function buildTerminalTools(card) {
  const section = terminalSection(card, 'tools', 'Setup & maintenance');
  const tools = el('div', null, 'terminal-tool-groups');
  const downloads = el('div', null, 'terminal-tool-group');
  downloads.append(
    el('h3', 'Setup documents'),
    actionButton('Download Wi-Fi QR PDF', openWifi, 'secondary', 'down'),
    actionButton('Download server QR PDF', () => serverPdf(terminalId(card)), 'secondary', 'down'),
  );
  const maintenance = el('div', null, 'terminal-tool-group');
  maintenance.append(
    el('h3', 'Maintenance'),
    actionButton('Console', () => openConsole(terminalId(card)), 'secondary', 'terminal'),
    actionButton(
      'Developer access',
      () => openDeveloperAccess(terminalId(card)),
      'secondary',
      'settings',
    ),
  );
  tools.append(downloads, maintenance);
  section.append(tools);
  return section;
}
/** @param {HTMLElement} card @param {string} id */
function buildAssociationForm(card, id) {
  // @llr LLR-SRV-UI-016
  const configurationVersion = state.model.configuration_version;
  const form = terminalForm(card, 'Account association', 'association');
  const serial = terminalUser(id).device_id;
  const row = el('div', null, 'terminal-association-row');
  const serialField = el('div', null, 'terminal-serial');
  serialField.append(el('span', 'Serial number'), el('code', serial));
  row.append(serialField);
  form.append(row);
  const choices = Object.keys(state.model.profiles).map((key) => [
    key,
    `${state.model.users[key].name} (${key})`,
  ]);
  row.append(terminalSelect(form, 'Associated account', 'accountId', choices, id));
  const change = el('button', 'Change association', 'secondary');
  change.type = 'submit';
  change.disabled = true;
  form.fields.accountId.onchange = () => {
    change.disabled = form.fields.accountId.value === id;
  };
  row.append(change);
  form.onsubmit = (event) => {
    event.preventDefault();
    const next = form.fields.accountId.value;
    if (next === id) return;
    confirm(
      'Change terminal account?',
      `Associate serial ${serial} with ${state.model.users[next].name} (${next})? The two terminals exchange account associations. Device settings remain with each serial. End any calls first.`,
      async () => {
        await api('/api/terminal-association', 'PUT', {
          serial_number: serial,
          account_id: next,
          configuration_version: configurationVersion,
        });
        state.terminalCards.clear();
        state.terminalId = next;
        history.replaceState(null, '', '/terminals?terminal=' + encodeURIComponent(next));
        await state.refresh(true);
        notice('Account association changed. Connected terminals update automatically.');
      },
      'Change association',
    );
  };
  return form;
}
/** @param {string} id @param {string} [openSection] */
export function buildTerminalCard(id, openSection = 'device-details') {
  const card = el('section', null, 'panel terminal-card');
  card.dataset.terminalId = id;
  const details = terminalSection(
    card,
    'device-details',
    'Device details',
    'Connection · hardware · account',
  );
  details.append(el('div', null, 'terminal-summary'), buildAssociationForm(card, id));
  const tv = terminalSection(card, 'television', 'Television', 'Channels · scan · recordings');
  buildTelevision(tv, id);
  const radio = terminalSection(card, 'radio', 'Radio', 'France · Up to 12 favourites');
  buildRadio(radio, id);
  const astrid = terminalSection(card, 'astrid', 'Astrid', 'AI assistant · OpenAI');
  buildAstrid(astrid, id);
  card.append(
    el('div', null, 'terminal-quick-status'),
    details,
    tv,
    radio,
    astrid,
    buildDevicesForm(card, id),
  );
  for (const section of card.querySelectorAll('details.terminal-section'))
    if (section instanceof HTMLDetailsElement)
      section.open = section.dataset.section === openSection;
  terminalCardState(card, id);
  return card;
}
// @llr LLR-SRV-UI-017
export function renderTerminals() {
  $('page-actions').replaceChildren();
  const ids = Object.keys(state.model.profiles);
  const id = state.terminalId;
  const selected = ids.includes(id);
  const [directoryTitle, , directoryDescription] = routes['/terminals'];
  const title = selected ? state.model.users[id].name : directoryTitle;
  $('page-title').textContent = title;
  $('page-description').textContent = selected
    ? `sip:${id}@${state.model.host}`
    : directoryDescription;
  document.title = title + ' · Zmala';
  if (!ids.length) {
    state.terminalCards.clear();
    setView(
      empty(
        'Add your first terminal',
        'Create an account with type Terminal to configure its devices and settings.',
        link('Go to accounts', '/accounts', 'primary'),
      ),
    );
    return;
  }
  for (const id of state.terminalCards.keys())
    if (!ids.includes(id)) state.terminalCards.delete(id);
  if (!selected) {
    const list = el('ul', null, 'terminal-directory');
    for (const id of ids) {
      const user = state.model.users[id];
      const row = el('li');
      const entry = link('', '/terminals?terminal=' + encodeURIComponent(id));
      const identity = el('span', null, 'person-cell');
      const portrait = avatar(user);
      portrait.setAttribute('aria-hidden', 'true');
      identity.append(portrait, el('strong', user.name));
      entry.append(identity, el('code', id));
      row.append(entry);
      list.append(row);
    }
    setView(list);
    return;
  }
  let card = state.terminalCards.get(state.terminalId);
  if (!card || card.dataset.dirty !== 'true') {
    const openSection = card
      ?.querySelector('.terminal-section[open]')
      ?.getAttribute('data-section');
    card = buildTerminalCard(state.terminalId, card ? (openSection ?? '') : undefined);
    state.terminalCards.set(state.terminalId, card);
  }
  terminalCardState(card, state.terminalId);
  setView(card);
}

/** @param {HTMLElement} card @returns {string} */
function terminalId(card) {
  const id = card.dataset.terminalId;
  if (!id) throw Error('Terminal card has no account identity.');
  return id;
}

/** @typedef {{text:string,category:string,date:string,hits:number}} AstridNote */
/** @typedef {{revision:string,enabled:boolean,notes:string[],archive?:AstridNote[],auto?:string[]}} AstridMemory */
/** @param {HTMLElement} editor @param {string} url @param {string} serial
 * @param {Record<string,string>} defaults @param {Record<string,string>} profile @param {AstridMemory} memory */
function astridEditor(editor, url, serial, defaults, profile, memory) {
  const grid = el('div', null, 'astrid-grid');
  const fields = new Map();
  const feedback = el('small', 'Changes apply to the next conversation.');
  feedback.setAttribute('role', 'status');
  const save = actionButton(
    'Save profile',
    async () => {
      const draft = Object.fromEntries(
        [...fields].map(([name, field]) => [name, field.value.trim()]),
      );
      await api(url, 'PUT', { serial, profile: draft });
      if ([...fields].some(([name, field]) => field.value.trim() !== draft[name])) return;
      for (const [name, field] of fields) field.value = draft[name] || defaults[name];
      save.disabled = true;
      feedback.textContent = 'Profile saved for the next conversation.';
    },
    'primary',
  );
  save.disabled = true;
  for (const [name, title, hint] of [
    ['greeting', 'Greeting', 'The first words Astrid says'],
    ['personality', 'Personality and tone', 'How should Astrid speak?'],
    ['goals', 'Goals', 'What should Astrid help with?'],
    [
      'household',
      'People and household',
      'Who uses this terminal? Include names and relationships if useful.',
    ],
    ['preferences', 'Preferences and routines', 'Favourite programmes, hobbies or daily routines'],
  ]) {
    const label = el('label', title);
    const field = el('textarea');
    field.rows = name === 'greeting' ? 2 : 4;
    field.maxLength = name === 'greeting' ? 240 : 1200;
    field.value = profile[name] || defaults[name] || '';
    field.placeholder = hint;
    field.oninput = () => {
      save.disabled = false;
      feedback.textContent = 'Unsaved profile changes';
    };
    fields.set(name, field);
    label.append(field);
    grid.append(label);
  }
  const actions = el('div', null, 'tv-bar');
  actions.append(save, feedback);
  const box = el('div', null, 'astrid-memory');
  editor.replaceChildren(
    el('h3', 'Conversation profile'),
    el(
      'small',
      'Shared by everyone using this terminal. The profile, important notes and relevant search results are shared with OpenAI. Leave a field blank to use its default.',
    ),
    grid,
    actions,
    box,
  );
  function renderMemory() {
    const enabled = el('input');
    enabled.type = 'checkbox';
    enabled.checked = memory.enabled;
    const label = el('label', null, 'astrid-learn');
    label.append(enabled, 'Remember everyday preferences and interests automatically');
    const important = memory.notes.map((text) => ({
      text,
      category: 'Autre',
      date: new Date().toISOString().slice(0, 10),
      hits: 1,
    }));
    const auto = new Set(memory.auto || []);
    const archive = (memory.archive || []).map((n) => ({ ...n }));
    const title = el('h4');
    const count = el('h4');
    const list = el('div', null, 'astrid-notes');
    const history = el('div', null, 'astrid-notes');
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Search long-term memory';
    search.setAttribute('aria-label', search.placeholder);
    const info = el('small', '');
    info.setAttribute('role', 'status');
    let page = 0;
    const apply = actionButton(
      'Save memory',
      async () => {
        const notes = important.map((n) => n.text.trim()).filter(Boolean);
        const draft = {
          revision: memory.revision,
          enabled: enabled.checked,
          notes,
          auto: notes.filter((n) => auto.has(n)),
          archive: archive.filter((n) => n.text.trim()),
        };
        box.inert = true;
        try {
          const result = await api(url, 'PUT', { serial, memory: draft });
          memory = /** @type {AstridMemory} */ (/** @type {unknown} */ (result));
          renderMemory();
          notice('Memory saved for the next conversation.');
        } finally {
          box.inert = false;
        }
      },
      'primary',
    );
    apply.disabled = true;
    function dirty() {
      apply.disabled = false;
      info.textContent = 'Unsaved memory changes';
    }
    enabled.onchange = dirty;
    const pager = el('div', null, 'tv-bar');
    const previous = actionButton('Previous', () => {
      page--;
      draw();
    });
    const next = actionButton('Next', () => {
      page++;
      draw();
    });
    const range = el('small');
    pager.append(previous, range, next);
    /** @param {AstridNote} entry @param {boolean} pinned */
    function row(entry, pinned) {
      const line = el('div', null, 'astrid-note');
      const note = el('input');
      note.value = entry.text;
      note.maxLength = 160;
      note.setAttribute('aria-label', pinned ? 'Memory note' : 'Long-term note');
      note.oninput = () => {
        auto.delete(entry.text);
        entry.text = note.value;
        dirty();
      };
      const source = pinned ? important : archive;
      const target = pinned ? archive : important;
      function remove() {
        auto.delete(entry.text);
        source.splice(source.indexOf(entry), 1);
        dirty();
      }
      const move = actionButton(pinned ? 'Unpin' : 'Pin', () => {
        remove();
        target.unshift(entry);
        search.value = '';
        page = 0;
        draw();
      });
      move.disabled = target.length >= (pinned ? 400 : 30);
      line.append(note);
      if (!pinned) {
        const category = el('select');
        category.setAttribute('aria-label', 'Category');
        for (const name of [
          'Loisirs',
          'Jardin',
          'Culture',
          'Télévision',
          'Cuisine',
          'Préférence',
          'Autre',
        ]) {
          const opt = el('option', name);
          opt.value = name;
          category.append(opt);
        }
        category.value = entry.category;
        category.onchange = () => {
          entry.category = category.value;
          dirty();
        };
        line.append(category, el('small', entry.date + ' · ×' + entry.hits));
      } else if (auto.has(entry.text)) {
        line.append(
          actionButton('Pin', () => {
            auto.delete(entry.text);
            dirty();
            draw();
          }),
        );
        move.textContent = 'Move to history';
      }
      line.append(
        move,
        actionButton('Remove', () => {
          remove();
          draw();
        }),
      );
      return line;
    }
    /** @param {boolean} pinned */
    function add(pinned) {
      const target = pinned ? important : archive;
      target.unshift({
        text: '',
        date: new Date().toISOString().slice(0, 10),
        category: 'Autre',
        hits: 1,
      });
      page = 0;
      search.value = '';
      draw();
      (pinned ? list : history).querySelector('input')?.focus();
    }
    const addImportant = actionButton('Add important note', () => add(true));
    const addHistory = actionButton('Add long-term note', () => add(false));
    function draw() {
      title.textContent = 'Important · ' + important.length + ' / 30';
      count.textContent = 'Long-term · ' + archive.length + ' / 400';
      list.replaceChildren(...important.map((n) => row(n, true)));
      const matches = archive.filter((n) =>
        (n.text + ' ' + n.category + ' ' + n.date)
          .toLowerCase()
          .includes(search.value.toLowerCase()),
      );
      page = Math.max(0, Math.min(page, Math.ceil(matches.length / 8) - 1));
      const offset = page * 8;
      history.replaceChildren(...matches.slice(offset, offset + 8).map((n) => row(n, false)));
      if (!matches.length)
        history.append(
          el('small', search.value ? 'No matching notes.' : 'No long-term memories yet.'),
        );
      pager.hidden = matches.length <= 8;
      previous.disabled = page === 0;
      next.disabled = offset + 8 >= matches.length;
      range.textContent =
        offset + 1 + '–' + Math.min(offset + 8, matches.length) + ' of ' + matches.length;
      addImportant.disabled = important.length >= 30;
      addHistory.disabled = archive.length >= 400;
    }
    search.oninput = () => {
      page = 0;
      draw();
    };
    const top = el('div', null, 'tv-bar');
    top.append(title, addImportant);
    const bottom = el('div', null, 'tv-bar');
    bottom.append(count, search, addHistory);
    const controls = el('div', null, 'tv-bar');
    controls.append(apply, info);
    box.replaceChildren(
      el('h3', 'Learned memory'),
      label,
      el(
        'small',
        'Learning happens after calls. Turning it off keeps existing notes. Everyone using this terminal shares these memories.',
      ),
      top,
      el(
        'small',
        'Available in every call. Repeated preferences move here automatically. Pin to protect a note from automatic changes.',
      ),
      list,
      bottom,
      el(
        'small',
        'Searched when relevant. Each note shows its date and number of mentions. The oldest notes are replaced when full.',
      ),
      history,
      pager,
      controls,
    );
    draw();
  }
  renderMemory();
}

/** @typedef {ReturnType<typeof import('../astrid-usage').report>} UsageReport */

/** @param {string} id */
function openUsage(id) {
  const dialog = el('dialog', null, 'astrid-usage');
  dialog.setAttribute('aria-label', 'Usage & costs');
  const head = el('div', null, 'tv-bar');
  const body = el('div');
  const status = el('small');
  status.setAttribute('role', 'status');
  const refresh = actionButton('Refresh', load);
  head.append(
    el('h2', 'Usage & costs'),
    refresh,
    actionButton('Close', () => dialog.close()),
  );
  dialog.append(
    head,
    el('small', terminalUser(id).name + ' · Astrid · Estimated USD · UTC'),
    body,
    status,
  );
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  async function load() {
    status.textContent = 'Loading usage…';
    refresh.disabled = true;
    try {
      const data = /** @type {UsageReport} */ (
        /** @type {unknown} */ (await api('/api/astrid/usage?id=' + encodeURIComponent(id)))
      );
      renderUsage(body, data);
      status.textContent = data.since
        ? 'Tracking since ' +
          data.since +
          '. Estimates use OpenAI list prices. Discounts and credits are excluded.'
        : 'Usage will appear here after the first conversation.';
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Could not load usage.';
    } finally {
      refresh.disabled = false;
    }
  }
  void load();
}

/** @param {HTMLElement} body @param {UsageReport} data */
function renderUsage(body, { today, month, daily, projected, observed, since }) {
  /** @param {number} value */
  const usd = (value) => (value > 0 && value < 0.005 ? '< $0.01' : '$' + value.toFixed(2));
  /** @param {number} seconds */
  const time = (seconds) =>
    Math.floor(seconds / 60) + 'm ' + String(seconds % 60).padStart(2, '0') + 's';
  const cards = el('div', null, 'usage-summary');
  /** @param {string} label @param {number|null} value @param {string} detail */
  function card(label, value, detail) {
    const item = el('div');
    item.append(
      el('small', label),
      el('strong', value === null ? '—' : usd(value)),
      el('small', detail),
    );
    cards.append(item);
  }
  card('Today', since ? today.total : null, time(today.seconds));
  card('This month', since ? month.total : null, time(month.seconds));
  card(
    'Month-end projection',
    projected,
    since ? 'Based on ' + observed + (observed === 1 ? ' day' : ' days') : 'Awaiting usage',
  );
  body.replaceChildren(cards);
  if (!since) return;
  const chart = el('div', null, 'usage-chart');
  const caption = el('div', null, 'usage-caption');
  const detail = el('small');
  caption.append(el('strong', 'Daily cost · 30 days'), detail);
  const max = Math.max(...daily.map((day) => day.total), 0.001);
  daily.forEach((day) => {
    const bar = el('button');
    bar.type = 'button';
    const label = day.date + ' · ' + (day.date < since ? 'No data' : usd(day.total));
    bar.setAttribute('aria-label', label);
    bar.setAttribute('aria-pressed', 'false');
    const fill = el('span');
    fill.style.height = day.total ? Math.max(4, (100 * day.total) / max) + '%' : '2px';
    bar.append(fill);
    function select() {
      chart.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
      bar.setAttribute('aria-pressed', 'true');
      detail.textContent = label;
    }
    bar.onclick = bar.onfocus = bar.onmouseenter = select;
    chart.append(bar);
    if (day === daily[daily.length - 1]) select();
  });
  const rows = el('div', null, 'usage-breakdown');
  /** @param {string} name @param {string|number} a @param {string|number} b */
  function row(name, a, b) {
    const line = el('div');
    line.append(el('span', name), el('span', String(a)), el('span', String(b)));
    rows.append(line);
  }
  row('Breakdown', 'Today', 'This month');
  row('Conversations', today.calls, month.calls);
  row('Voice · GPT-Live', usd(today.voice), usd(month.voice));
  row('Reasoning · Terra', usd(today.reasoning), usd(month.reasoning));
  row(
    'Web searches',
    today.searches + ' · ' + usd(today.web),
    month.searches + ' · ' + usd(month.web),
  );
  row('Estimated total', usd(today.total), usd(month.total));
  body.append(caption, chart, rows);
  if (month.partial)
    body.append(
      el(
        'p',
        month.partial +
          ' conversation' +
          (month.partial === 1 ? ' has' : 's have') +
          ' incomplete usage this month. Totals may be inaccurate.',
        'tv-note',
      ),
    );
}

/** @param {HTMLDetailsElement} section @param {string} id */
function buildAstrid(section, id) {
  const url = '/api/astrid?id=' + encodeURIComponent(id);
  const serial = terminalUser(id).device_id;
  const panel = el('div', null, 'tv-panel');
  const editor = el('div', null, 'astrid-editor');
  section.append(panel, editor);
  let revision = 0;
  /** @param {string} method @param {Record<string,unknown>} [change] */
  async function refresh(method, change) {
    const current = ++revision;
    const result =
      /** @type {{astrid_enabled:boolean,astrid_configured:boolean,astrid_captions:boolean,profile?:Record<string,string>,defaults?:Record<string,string>,memory?:AstridMemory}} */ (
        /** @type {unknown} */ (await api(url, method, change))
      );
    if (current !== revision || !section.open) return;
    if (method === 'GET' && result.defaults && result.memory)
      astridEditor(editor, url, serial, result.defaults, result.profile || {}, result.memory);
    const configured = result.astrid_configured;
    const enabled = result.astrid_enabled;
    const bar = el('div', null, 'tv-bar');
    const stateLabel = el('strong', enabled ? 'Astrid enabled' : 'Astrid disabled');
    stateLabel.setAttribute('role', 'status');
    bar.append(stateLabel, el('small', configured ? 'OpenAI key saved' : 'No OpenAI key'));
    if (configured)
      bar.append(
        actionButton(enabled ? 'Disable Astrid' : 'Enable Astrid', () =>
          refresh('PUT', { serial, enabled: !enabled }),
        ),
      );
    const captions = result.astrid_captions === true;
    const toggle = actionButton(
      captions ? 'Hide conversation text' : 'Show conversation text',
      () => refresh('PUT', { serial, captions: !captions }),
    );
    bar.append(toggle);
    bar.append(actionButton('Usage & costs', () => openUsage(id), 'secondary', 'activity'));
    const row = el('div', null, 'tv-bar');
    const input = el('input');
    input.type = 'password';
    input.autocomplete = 'new-password';
    input.spellcheck = false;
    input.placeholder = configured ? 'New OpenAI API key' : 'OpenAI API key';
    input.setAttribute('aria-label', input.placeholder);
    const save = actionButton(
      configured ? 'Replace key' : 'Save key',
      async () => {
        const key = input.value.trim();
        input.value = '';
        save.disabled = true;
        await refresh('PUT', { serial, key });
      },
      'primary',
    );
    save.disabled = true;
    input.oninput = () => {
      save.disabled = !input.value.trim();
    };
    row.append(input, save);
    if (configured)
      row.append(
        actionButton('Remove key', () =>
          confirm(
            'Remove OpenAI key?',
            'This stops Astrid on this terminal and removes her from Calls.',
            () => refresh('DELETE', { serial }),
            'Remove key',
          ),
        ),
      );
    panel.replaceChildren(
      bar,
      row,
      el(
        'small',
        'Astrid appears in Calls. The first key enables her automatically. The terminal retrieves the key over HTTPS when a conversation starts.',
      ),
    );
  }
  section.addEventListener('toggle', () => {
    revision++;
    panel.replaceChildren();
    editor.replaceChildren();
    if (section.open)
      refresh('GET').catch((error) => {
        panel.textContent = error.message;
      });
  });
}

/** @param {HTMLDetailsElement} section @param {string} id */
function buildTelevision(section, id) {
  let waitingForBooking = false;
  const url = '/api/television?id=' + encodeURIComponent(id);
  const body = el('div', null, 'tv-panel');
  section.append(body);
  let revision = 0;
  /** @param {import('../types/contracts').JsonObject} [input] */
  async function refresh(input) {
    const request = ++revision;
    const tv = /** @type {import('../types/contracts').Television} */ (
      /** @type {unknown} */ (await api(url, input ? 'POST' : 'GET', input))
    );
    if (request !== revision) return;
    if (input?.action === 'schedule') waitingForBooking = true;
    if (waitingForBooking && !tv.pending.length) {
      waitingForBooking = false;
      if (tv.result === 'Recording conflict')
        recordingConflict(
          'Another programme was booked on the terminal. Refresh the recordings list to see the latest schedule.',
        );
    }
    const report = tv.report;
    const toolbar = el('div', null, 'tv-bar');
    const retry = actionButton('Refresh', () => refresh());
    body.replaceChildren(toolbar);
    if (!report) {
      toolbar.append(el('span', 'Waiting for a TV-capable terminal.'), retry);
      return;
    }
    const status = el('div', null, 'tv-status');
    status.append(
      el('strong', report.enabled ? 'TV mode enabled' : 'TV mode disabled'),
      el('small', report.scan + ' · Updated ' + new Date(tv.seen).toLocaleString()),
    );
    toolbar.append(
      status,
      actionButton(report.enabled ? 'Disable TV mode' : 'Enable TV mode', () =>
        refresh({ action: 'enable', enabled: !report.enabled }),
      ),
      actionButton('Scan channels', () => refresh({ action: 'scan' })),
      retry,
    );
    if (tv.pending.length) {
      const note = el('div', 'Waiting for the terminal to apply changes…', 'tv-note');
      note.setAttribute('role', 'status');
      body.append(note);
      toolbar.querySelectorAll('button').forEach((b) => (b.disabled = b !== retry));
      setTimeout(() => {
        if (section.open && request === revision)
          refresh().catch(
            () => (note.textContent = 'Could not check changes. Use Refresh to retry.'),
          );
      }, 3000);
      return;
    }
    if (tv.result) body.append(el('small', tv.result));
    const actions = el('div', null, 'tv-bar tv-actions');
    body.append(actions);
    const channels = el('div', null, 'tv-channels');
    const summary = el('strong');
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Find a channel';
    search.setAttribute('aria-label', 'Find a channel');
    const list = el('div', null, 'tv-list');
    const station = el('select');
    const boxes = report.channels.map((channel) => {
      const label = el('label');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = channel.visible;
      label.append(box, document.createTextNode(channel.name));
      list.append(label);
      station.add(new Option(channel.name, String(channel.id)));
      return box;
    });
    const save = actionButton(
      'Save channels',
      async () => {
        await refresh({
          action: 'select',
          visible: report.channels.filter((_, i) => boxes[i].checked).map((c) => c.id),
        });
        channels.closest('dialog')?.close();
      },
      'primary',
    );
    const count = () => {
      summary.textContent =
        'Visible channels (' + boxes.filter((b) => b.checked).length + ' of ' + boxes.length + ')';
      save.disabled = !boxes.some((b, i) => b.checked !== report.channels[i].visible);
    };
    list.onchange = count;
    count();
    const empty = el('small', 'No matching channels');
    empty.hidden = true;
    search.oninput = () => {
      const query = search.value.trim().toLowerCase();
      for (const label of list.querySelectorAll('label'))
        label.hidden = !label.textContent?.toLowerCase().includes(query);
      empty.hidden = !!list.querySelector('label:not([hidden])');
    };
    /** @param {boolean} checked */
    function mark(checked) {
      for (const box of boxes) if (!box.parentElement?.hidden) box.checked = checked;
      count();
    }
    const tools = el('div', null, 'tv-bar');
    tools.append(
      search,
      actionButton('Select shown', () => mark(true)),
      actionButton('Clear shown', () => mark(false)),
    );
    channels.append(tools, list, empty, save);
    if (boxes.length) {
      const visible = report.channels.filter((c) => c.visible).length;
      actions.append(
        actionButton(
          'Visible channels · ' + visible + ' of ' + boxes.length,
          () => {
            search.value = '';
            search.dispatchEvent(new Event('input'));
            boxes.forEach((b, i) => (b.checked = report.channels[i].visible));
            count();
            tvDialog('Visible channels', channels);
          },
          'secondary',
          'television',
        ),
      );
      channels.insertBefore(summary, list);
    } else
      body.append(
        el('div', 'Scan channels to set up the TV guide and schedule recordings.', 'tv-note'),
      );
    const form = el('form', null, 'tv-form');
    /** @param {string} name @param {HTMLInputElement | HTMLSelectElement} field */
    function field(name, field) {
      const label = el('label', name);
      label.append(field);
      form.append(label);
      field.required = true;
    }
    const start = el('input'),
      end = el('input'),
      title = el('input');
    start.type = end.type = 'datetime-local';
    title.maxLength = 120;
    title.placeholder = 'Programme name';
    start.onchange = () => {
      end.min = start.value;
      if (start.value && end.value <= start.value)
        end.valueAsNumber = start.valueAsNumber + 3600000;
    };
    field('Channel', station);
    field('Title', title);
    field('Start (local time)', start);
    field('End (local time)', end);
    form.append(
      actionButton(
        'Schedule recording',
        async () => {
          end.setCustomValidity(
            end.value && end.value <= start.value ? 'Choose an end time after the start.' : '',
          );
          if (!form.reportValidity()) return;
          const from = new Date(start.value).getTime() / 1000;
          const until = new Date(end.value).getTime() / 1000;
          if (blockOverlap(report, from, until)) return;
          try {
            await refresh({
              action: 'schedule',
              title: title.value,
              channel: Number(station.value),
              start: from,
              end: until,
            });
            form.closest('dialog')?.close();
          } catch (error) {
            if (!serverConflict(error)) throw error;
          }
        },
        'primary',
      ),
    );
    form.onsubmit = (e) => e.preventDefault();
    const recordings = el('div', null, 'tv-recordings');
    actions.append(
      actionButton(
        'Recordings (' + report.recordings.length + ')',
        () => tvDialog('Recordings', recordings),
        'secondary',
        'video',
      ),
    );
    if (boxes.length) {
      actions.append(
        actionButton(
          'Set times manually',
          () => tvDialog('Manual recording', form),
          'secondary',
          'time',
        ),
        actionButton(
          'New recording',
          () => openRecordingGuide(url, report, refresh),
          'primary',
          'plus',
        ),
      );
    }
    if (!report.recordings.length) recordings.append(el('p', 'No recordings scheduled or saved.'));
    for (const r of [...report.recordings].sort((a, b) => a.start - b.start)) {
      const row = el('div', null, 'tv-bar tv-recording');
      const name = report.channels.find((c) => c.id === r.channel)?.name || String(r.channel);
      const info = el('div', null, 'tv-status');
      const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
      info.append(
        el('strong', r.title),
        el(
          'small',
          name +
            ' · ' +
            dates.format(new Date(r.start * 1000)) +
            ' – ' +
            (new Date(r.start * 1000).toDateString() === new Date(r.end * 1000).toDateString()
              ? new Date(r.end * 1000).toLocaleTimeString(undefined, { timeStyle: 'short' })
              : dates.format(new Date(r.end * 1000))),
        ),
      );
      const badge = el('span', r.state, 'tv-state');
      badge.dataset.state = r.state;
      row.append(info, badge);
      const cancel = ['scheduled', 'recording'].includes(r.state);
      const label = cancel ? 'Cancel recording' : 'Delete recording';
      row.append(
        actionButton(label, () =>
          confirm(
            label + '?',
            r.title,
            async () => {
              await refresh({ action: cancel ? 'cancel' : 'delete', recording: r.id });
              recordings.closest('dialog')?.close();
            },
            label,
          ),
        ),
      );
      recordings.append(row);
    }
  }
  section.addEventListener('toggle', () => {
    if (section.open) refresh().catch((error) => (body.textContent = error.message));
  });
}

/** @param {string} title @param {HTMLElement} content */
function tvDialog(title, content) {
  const dialog = el('dialog', null, 'tv-manager');
  dialog.setAttribute('aria-label', title);
  const header = el('div', null, 'tv-bar');
  header.append(
    el('h2', title),
    actionButton('Close', () => dialog.close()),
  );
  dialog.append(header, content);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

/** @param {string} details */
function recordingConflict(details) {
  const popup = el('dialog');
  popup.setAttribute('aria-label', 'Recording conflict');
  popup.append(
    el('h2', 'Recording conflict'),
    el('p', 'This terminal can only record one programme at a time.'),
    el('strong', details),
    el(
      'p',
      'The existing recording is unchanged. Choose another time or cancel it from Recordings first.',
    ),
    actionButton('OK', () => popup.close(), 'primary'),
  );
  popup.onclose = () => popup.remove();
  document.body.append(popup);
  popup.showModal();
}
/** @param {unknown} error */
function serverConflict(error) {
  if (!(error instanceof Error) || !error.message.startsWith('Recording conflict: ')) return false;
  recordingConflict(error.message.slice('Recording conflict: '.length));
  return true;
}
/** @param {NonNullable<import('../types/contracts').Television['report']>} report
 * @param {number} start @param {number} end */
function blockOverlap(report, start, end) {
  const booking = report.recordings.find(
    (r) => ['scheduled', 'recording'].includes(r.state) && start < r.end && end > r.start,
  );
  if (!booking) return false;
  const station =
    report.channels.find((c) => c.id === booking.channel)?.name || 'Channel ' + booking.channel;
  const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  recordingConflict(
    booking.title +
      ' on ' +
      station +
      ' · ' +
      format.format(booking.start * 1000) +
      ' – ' +
      format.format(booking.end * 1000),
  );
  return true;
}

// @llr LLR-SRV-CONFIG-021
/** @param {string} url
 * @param {NonNullable<import('../types/contracts').Television['report']>} report
 * @param {(request:import('../types/contracts').JsonObject)=>Promise<void>} schedule */
function openRecordingGuide(url, report, schedule) {
  const dialog = el('dialog', null, 'tv-guide');
  dialog.setAttribute('aria-label', 'New recording');
  const header = el('div', null, 'tv-bar');
  header.append(
    el('h2', 'New recording'),
    actionButton('Close', () => dialog.close()),
  );
  const channel = el('select');
  channel.setAttribute('aria-label', 'Channel');
  channel.add(new Option('Choose a channel', ''));
  for (const c of report.channels) channel.add(new Option(c.name, String(c.id)));
  const label = el('label', 'Channel');
  label.append(channel);
  const content = el('div', null, 'tv-programmes');
  const status = el('small', 'Select a channel to see its TV guide.');
  status.setAttribute('role', 'status');
  dialog.append(header, label, status, content);
  document.body.append(dialog);
  let revision = 0;
  dialog.onclose = () => {
    revision++;
    dialog.remove();
  };
  dialog.showModal();
  channel.focus();

  /** @param {number} id @param {[number,number,string][]} rows */
  function show(id, rows) {
    const day = el('select');
    day.setAttribute('aria-label', 'Day');
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Find a programme';
    search.setAttribute('aria-label', search.placeholder);
    const tools = el('div', null, 'tv-bar');
    const list = el('div', null, 'tv-guide-list');
    const footer = el('div', null, 'tv-guide-choice');
    const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
    const date = new Intl.DateTimeFormat(undefined, {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
    });
    const days = [...new Set(rows.map(([start]) => date.format(start * 1000)))];
    day.add(new Option('All days', ''));
    for (const d of days) day.add(new Option(d, d));
    tools.append(day, search);
    content.replaceChildren(tools, list, footer);
    status.textContent =
      'Choose a programme. Times are shown in ' +
      Intl.DateTimeFormat().resolvedOptions().timeZone +
      '.';
    function filter() {
      list.replaceChildren();
      footer.replaceChildren();
      let last = '';
      for (const [start, end, title] of rows) {
        const d = date.format(start * 1000);
        if (
          (day.value && d !== day.value) ||
          !title.toLowerCase().includes(search.value.trim().toLowerCase()) ||
          end * 1000 <= Date.now()
        )
          continue;
        if (last !== d) list.append(el('h3', d));
        last = d;
        const period = time.format(start * 1000) + ' – ' + time.format(end * 1000);
        const current = start * 1000 <= Date.now();
        const booked = report.recordings.some(
          (r) =>
            ['scheduled', 'recording'].includes(r.state) && r.channel === id && r.start === start,
        );
        const button = el('button', null, 'tv-show');
        button.type = 'button';
        button.disabled = booked;
        button.setAttribute('aria-pressed', 'false');
        button.append(
          el('span', period),
          el('strong', title),
          el(
            'small',
            booked ? 'Scheduled' : current ? 'On now' : Math.ceil((end - start) / 60) + ' min',
          ),
        );
        button.onclick = () => {
          list.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
          footer.replaceChildren();
          if (blockOverlap(report, start, end)) return;
          button.setAttribute('aria-pressed', 'true');
          const info = el('div', null, 'tv-status');
          info.append(el('strong', title), el('small', d + ' · ' + period));
          const save = actionButton(
            'Schedule recording',
            async () => {
              if (end * 1000 <= Date.now()) {
                filter();
                return;
              }
              channel.disabled = save.disabled = day.disabled = search.disabled = true;
              list.inert = true;
              try {
                await schedule({ action: 'schedule', channel: id, start, end, title });
                dialog.close();
              } catch (error) {
                if (!serverConflict(error))
                  info.append(
                    el(
                      'small',
                      error instanceof Error ? error.message : 'Could not schedule recording.',
                    ),
                  );
                channel.disabled = save.disabled = day.disabled = search.disabled = false;
                list.inert = false;
              }
            },
            'primary',
          );
          footer.replaceChildren(info, save);
        };
        list.append(button);
      }
      if (!last) list.append(el('p', 'No matching programmes.'));
      list.scrollTop = 0;
    }
    day.onchange = search.oninput = filter;
    filter();
  }

  async function load() {
    const request = ++revision;
    const id = Number(channel.value);
    content.replaceChildren();
    if (!id) {
      status.textContent = 'Select a channel to see its TV guide.';
      return;
    }
    status.textContent = 'Getting the TV guide from the terminal…';
    const deadline = Date.now() + 20000;
    while (dialog.open && request === revision) {
      try {
        const result = /** @type {{programmes:[number,number,string][]|null}} */ (
          /** @type {unknown} */ (await api(url + '&guide=' + id))
        );
        if (request !== revision || !dialog.open) return;
        if (result.programmes) {
          if (result.programmes.length) return show(id, result.programmes);
          status.textContent =
            'No listings for this channel. Try another channel or enter times manually.';
          break;
        }
        if (Date.now() >= deadline) {
          status.textContent =
            'No guide received. Check the terminal connection and software version.';
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      } catch {
        if (request !== revision || !dialog.open) return;
        status.textContent = 'Could not load the TV guide.';
        break;
      }
    }
    if (request === revision && dialog.open) content.append(actionButton('Retry', load));
  }
  channel.onchange = load;
}
