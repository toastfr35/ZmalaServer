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
  panel,
  submit,
  api,
  notice,
  actionButton,
  setView,
  empty,
  link,
  confirm,
} from './admin-shared.js';
import { state, $ } from './admin-state.js';
import { openWifi, serverPdf } from './admin-setup.js';
import { openConsole } from './admin-console.js';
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
  const u = state.model.users[id];
  query(card, 'h2').textContent = u.name;
  query(card, '.terminal-address').textContent = `sip:${id}@${state.model.host}`;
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
  const tools = el('div', null, 'button-row');
  const setup = el('details', null, 'terminal-setup');
  setup.append(el('summary', 'Setup', 'secondary'));
  const menu = el('div', null, 'terminal-setup-menu');
  /** @param {import('../types/admin').Action} action */
  const setupAction = (action) => () => {
    setup.open = false;
    return action();
  };
  menu.append(
    actionButton('Download Wi-Fi QR PDF', setupAction(openWifi), 'secondary', 'down'),
    actionButton(
      'Download server QR PDF',
      setupAction(() => serverPdf(terminalId(card))),
      'secondary',
      'down',
    ),
  );
  setup.append(menu);
  tools.append(
    setup,
    actionButton('Console', () => openConsole(terminalId(card)), 'secondary', 'terminal'),
    actionButton(
      'Developer access',
      () => openDeveloperAccess(terminalId(card)),
      'secondary',
      'terminal',
    ),
  );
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
  const u = state.model.users[id],
    card = panel(u.name, `sip:${id}@${state.model.host}`);
  card.classList.add('terminal-card');
  card.dataset.terminalId = id;
  query(card, '.panel-heading p').classList.add('terminal-address');
  const details = terminalSection(
    card,
    'device-details',
    'Device details',
    'Connection · hardware · account',
  );
  details.append(el('div', null, 'terminal-summary'), buildAssociationForm(card, id));
  const tv = terminalSection(card, 'television', 'Television', 'Channels · scan · recordings');
  buildTelevision(tv, id);
  card.append(el('div', null, 'terminal-quick-status'), details, tv, buildDevicesForm(card, id));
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
  if (!ids.includes(state.terminalId)) {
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
  const chooser = el('label', 'Terminal', 'terminal-dropdown'),
    select = el('select');
  select.setAttribute('aria-label', 'Select terminal');
  for (const id of ids) {
    const option = el('option', `${state.model.users[id].name} (${id})`);
    option.value = id;
    select.append(option);
  }
  select.value = state.terminalId;
  select.onchange = () => {
    state.terminalId = select.value;
    const url = new URL(location.href);
    url.searchParams.set('terminal', select.value);
    history.replaceState(null, '', url);
    renderTerminals();
  };
  chooser.append(select);
  let card = state.terminalCards.get(state.terminalId);
  if (!card || card.dataset.dirty !== 'true') {
    const openSection = card
      ?.querySelector('.terminal-section[open]')
      ?.getAttribute('data-section');
    card = buildTerminalCard(state.terminalId, card ? (openSection ?? '') : undefined);
    state.terminalCards.set(state.terminalId, card);
  }
  terminalCardState(card, state.terminalId);
  // Reuse dirty cards so switching terminals or saving another form preserves drafts.
  card.querySelector('.terminal-dropdown')?.remove();
  query(card, '.panel-heading').append(chooser);
  setView(card);
}

/** @param {HTMLElement} card @returns {string} */
function terminalId(card) {
  const id = card.dataset.terminalId;
  if (!id) throw Error('Terminal card has no account identity.');
  return id;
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
      el('strong', report.enabled ? 'TV is on' : 'TV is off'),
      el('small', report.scan + ' · Updated ' + new Date(tv.seen).toLocaleString()),
    );
    toolbar.append(
      status,
      actionButton(report.enabled ? 'Turn TV off' : 'Turn TV on', () =>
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
    const channels = el('details', null, 'tv-channels');
    const summary = el('summary');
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
      () =>
        refresh({
          action: 'select',
          visible: report.channels.filter((_, i) => boxes[i].checked).map((c) => c.id),
        }),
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
    channels.append(summary, tools, list, empty, save);
    if (boxes.length) body.append(channels);
    else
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
          } catch (error) {
            if (!serverConflict(error)) throw error;
          }
        },
        'primary',
      ),
    );
    form.onsubmit = (e) => e.preventDefault();
    if (boxes.length) {
      const manual = el('details', null, 'tv-channels');
      manual.append(el('summary', 'Enter recording times manually'), form);
      body.append(
        actionButton(
          'New recording',
          () => openRecordingGuide(url, report, refresh),
          'primary',
          'plus',
        ),
        manual,
      );
    }
    body.append(el('h3', 'Recordings (' + report.recordings.length + ')'));
    if (!report.recordings.length) body.append(el('small', 'No recordings scheduled or saved.'));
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
            dates.format(new Date(r.end * 1000)),
        ),
      );
      row.append(info, el('span', r.state, 'tv-state'));
      const cancel = ['scheduled', 'recording'].includes(r.state);
      const label = cancel ? 'Cancel recording' : 'Delete recording';
      row.append(
        actionButton(label, () =>
          confirm(
            label + '?',
            r.title,
            () => refresh({ action: cancel ? 'cancel' : 'delete', recording: r.id }),
            label,
          ),
        ),
      );
      body.append(row);
    }
  }
  section.addEventListener('toggle', () => {
    if (section.open) refresh().catch((error) => (body.textContent = error.message));
  });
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
