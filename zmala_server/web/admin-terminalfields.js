// Device field construction only; card identity, saving and navigation live in admin-terminals.
import { el } from './admin-shared.js';
import { state } from './admin-state.js';
import { ringtoneField } from './admin-ringtones.js';

/** @param {import('../types/admin-dom').TerminalForm} form @param {string} label @param {string} key @param {string | number} value @param {object} [options] */
export function terminalField(form, label, key, value, options = {}) {
  const wrapper = el('label', label),
    input = el('input');
  input.name = key;
  input.value = String(value ?? '');
  Object.assign(input, options);
  wrapper.append(input);
  form.fields[key] = input;
  return wrapper;
}
/** @param {import('../types/admin-dom').TerminalForm} form @param {string} label @param {string} key @param {string[][]} choices @param {string} value */
export function terminalSelect(form, label, key, choices, value) {
  const wrapper = el('label', label),
    select = el('select');
  select.name = key;
  for (const [key, text] of choices) {
    const option = el('option', text);
    option.value = key;
    select.append(option);
  }
  select.value = value;
  wrapper.append(select);
  form.fields[key] = select;
  return wrapper;
}
/** @param {string} id @returns {import('../types/contracts').TerminalAccount} */
export function terminalUser(id) {
  const user = state.model.users[id];
  if (!user || user.type !== 'terminal') throw Error('Choose a terminal account.');
  return user;
}
/** @param {import('../types/admin-dom').TerminalForm} form @param {string} key @returns {HTMLInputElement} */
export function terminalInput(form, key) {
  const field = form.fields[key];
  if (!(field instanceof HTMLInputElement)) throw Error('Missing terminal input: ' + key);
  return field;
}

/** @param {import('../types/admin-dom').TerminalForm} devices @param {HTMLElement} calls @param {string} id */
export function buildCallFields(devices, calls, id) {
  const user = terminalUser(id);
  const auto = terminalField(devices, 'Auto-answer incoming calls', 'autoAnswer', '', {
    type: 'checkbox',
    checked: user.auto_answer === true,
  });
  auto.classList.add('checkbox-row');
  auto.prepend(terminalInput(devices, 'autoAnswer'));
  terminalInput(devices, 'autoAnswer').setAttribute('role', 'switch');
  const countdown = terminalField(
    devices,
    'Answer delay (seconds)',
    'countdown',
    user.auto_answer_seconds || 5,
    {
      type: 'number',
      min: '5',
      max: '600',
      required: true,
    },
  );
  countdown.append(el('small', '5–600 seconds (up to 10 minutes)'));
  countdown.classList.add('terminal-answer-delay');
  terminalInput(devices, 'autoAnswer').onchange = () => {
    terminalInput(devices, 'countdown').disabled = !terminalInput(devices, 'autoAnswer').checked;
  };
  terminalInput(devices, 'countdown').disabled = !terminalInput(devices, 'autoAnswer').checked;
  calls.append(auto, countdown);
}

/** @param {import('../types/admin-dom').TerminalForm} devices @param {HTMLElement} video @param {string} id */
export function buildVideoFields(devices, video, id) {
  const profile = state.model.profiles[id];
  // @llr LLR-SRV-CONFIG-018
  const hardware = el(
    'p',
    'Nuroum C10/C20 supplies the camera, microphone and speaker automatically. If it is waking up, the terminal waits and retries.',
    'help terminal-media-intro',
  );
  const resolution = terminalSelect(
    devices,
    'Video resolution',
    'videoResolution',
    [
      ['480p', '480p · 640 × 480'],
      ['720p', '720p · 1280 × 720'],
      ['1080p', '1080p · 1920 × 1080'],
    ],
    profile.video_resolution || '720p',
  );
  resolution.append(
    el('small', 'Applies when idle. Higher resolutions need more processing power.'),
  );
  const frameRate = terminalSelect(
    devices,
    'Video frame rate',
    'videoFps',
    [10, 15, 20, 25, 30].map((fps) => [String(fps), `${fps} fps`]),
    String(profile.video_fps ?? 15),
  );
  frameRate.append(
    el(
      'small',
      'Outgoing video target. Applies when idle; actual fps depends on camera and processing capacity. Higher rates use more bandwidth.',
    ),
  );
  const framing = terminalField(devices, 'Automatic framing', 'autoFraming', '', {
    type: 'checkbox',
    checked: profile.auto_framing === true,
  });
  framing.classList.add('checkbox-row');
  framing.prepend(terminalInput(devices, 'autoFraming'));
  terminalInput(devices, 'autoFraming').setAttribute('role', 'switch');
  framing.append(
    el(
      'small',
      'Experimental · Pi C10/C20 camera. Keeps people in view, up to 2× zoom. Applies during calls.',
    ),
  );
  // Keep help beneath the switch caption rather than as a third flex column.
  framing.classList.add('checkbox-help');
  video.append(hardware, resolution, frameRate, framing);
}

/** @param {import('../types/admin-dom').TerminalForm} devices @param {HTMLElement} sound @param {string} id */
export function buildAudioFields(devices, sound, id) {
  const profile = state.model.profiles[id];
  const audio = terminalSelect(
    devices,
    'Audio processing',
    'audioProfile',
    [
      ['normal', 'Normal audio'],
      ['speech', 'Speech · 16 kHz (Linux C10/C20)'],
    ],
    profile.audio_profile || 'normal',
  );
  audio.append(el('small', 'Echo cancellation stays enabled.'));
  const info = el('details', null, 'terminal-help');
  info.append(
    el('summary', 'About audio processing'),
    el(
      'p',
      'Speech processing is available on Linux C10/C20 terminals. Windows uses normal audio. Changes apply when idle.',
      'help',
    ),
  );
  audio.append(info);
  // @llr LLR-SRV-UI-017
  const volume = terminalSelect(
    devices,
    'Call volume (%)',
    'c20SpeakerVolume',
    Array.from({ length: 21 }, (_, index) => [String(index * 5), `${index * 5}%`]),
    String(Math.round((profile.c20_speaker_volume ?? 50) / 5) * 5),
  );
  volume.append(
    el(
      'small',
      'C10/C20 call playback only. 5% steps. Default: 50%. Ringtone and button sounds have separate levels.',
    ),
  );
  sound.append(audio, volume, ringtoneField(devices, id));
  for (const [key, field, title, fallback] of [
    ['ringtone_volume', 'ringtoneVolume', 'Ringtone volume (%)', profile.c20_speaker_volume ?? 50],
    ['action_sound_volume', 'actionSoundVolume', 'Button sounds volume (%)', 20],
  ]) {
    sound.append(
      terminalSelect(
        devices,
        String(title),
        String(field),
        Array.from({ length: 21 }, (_, i) => [String(i * 5), `${i * 5}%`]),
        String(
          Math.round(
            Number(
              profile[/** @type {'ringtone_volume' | 'action_sound_volume'} */ (key)] ?? fallback,
            ) / 5,
          ) * 5,
        ),
      ),
    );
  }
}

// @llr LLR-SRV-CONFIG-025
/** @param {import('../types/admin-dom').TerminalForm} devices @param {HTMLElement} general @param {string} id */
export function buildGeneralFields(devices, general, id) {
  const profile = state.model.profiles[id];
  const languages = state.model.terminal_languages.map((l) => [l.code, l.native]);
  general.append(
    terminalSelect(devices, 'Language', 'language', languages, profile.language || 'en'),
    terminalSelect(
      devices,
      'Carousel portraits',
      'carouselPortraits',
      [
        ['3', '3 portraits'],
        ['5', '5 portraits'],
      ],
      String(profile.carousel_portraits ?? 3),
    ),
    terminalSelect(
      devices,
      'Return to TV after inactivity',
      'tvIdleSeconds',
      [
        ['30', '30 seconds'],
        ['60', '1 minute'],
        ['120', '2 minutes'],
        ['300', '5 minutes'],
        ['600', '10 minutes'],
        ['1200', '20 minutes'],
        ['1800', '30 minutes'],
        ['0', 'Never'],
      ],
      String(profile.tv_idle_seconds ?? 1800),
    ),
  );
  const power = terminalSelect(
    devices,
    'USB power',
    'usbPower',
    [
      ['always_on', 'Always on'],
      ['camera', 'Auto on/off for camera only'],
      ['camera_and_dock', 'Auto on/off for camera and remote dock'],
    ],
    profile.usb_power ?? 'always_on',
  );
  const timer = terminalSelect(
    devices,
    'USB idle timeout',
    'usbIdleSeconds',
    [
      ['60', '1 minute'],
      ['120', '2 minutes'],
      ['180', '3 minutes'],
      ['300', '5 minutes'],
      ['600', '10 minutes'],
      ['1800', '30 minutes'],
    ],
    String(profile.usb_idle_seconds ?? 180),
  );
  const group = el('div', '', 'terminal-usb');
  const hint = el('small');
  function updateTimer() {
    const mode = devices.fields.usbPower.value;
    devices.fields.usbIdleSeconds.disabled = mode === 'always_on';
    hint.textContent =
      mode === 'always_on'
        ? 'USB stays on. Select an automatic mode to set a sleep timer.'
        : 'Calls, TV viewing and recordings keep USB awake.' +
          (mode === 'camera_and_dock' ? ' The dock stays powered below 25% battery.' : '');
  }
  devices.fields.usbPower.addEventListener('change', updateTimer);
  updateTimer();
  group.append(power, timer, hint);
  const television = terminalSelect(
    devices,
    'TV model',
    'tvProfile',
    [
      ['', 'Use Terminal selection'],
      ['samsung', 'Samsung Smart TV'],
      ['cec', 'Other TV (HDMI-CEC)'],
    ],
    profile.tv_profile ?? '',
  );
  const results = profile.tv_test_results;
  const outcomes = { passed: 'Passed', failed: 'Failed', skipped: 'Skipped' };
  /** @param {number} count */
  const attempts = (count) => `${count} attempt${count === 1 ? '' : 's'}`;
  general.append(
    television,
    el(
      'p',
      results
        ? `TV tests · Power: ${outcomes[results.power]} (${attempts(results.power_attempts)}) · Input: ${outcomes[results.source]} (${attempts(results.source_attempts)})`
        : 'TV tests have not been saved.',
      'help',
    ),
    group,
  );
}
