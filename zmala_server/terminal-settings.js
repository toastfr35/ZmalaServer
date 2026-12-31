// @ts-check
'use strict';
const { own } = require('./validation');
const LANGUAGES = require('../vendor/terminal-contracts/terminal-languages.json');
const { ringtoneId } = require('./ringtones');

/** Undefined preserves an existing setting; explicit null remains invalid.
 * @param {import('./types/contracts').JsonObject} update
 * @param {string} key @param {unknown} fallback */
const proposed = (update, key, fallback) => (update[key] === undefined ? fallback : update[key]);

/** @template {string | number | boolean} T
 * @param {unknown} value @param {readonly T[]} choices @param {string} message @returns {T} */
function choice(value, choices, message) {
  const match = choices.find((candidate) => candidate === value);
  if (match === undefined) throw Error(message);
  return match;
}

/** @param {unknown} value @returns {number} */
function speakerVolume(value) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100)
    throw Error('C20 speaker volume must be 0–100 percent.');
  return value;
}

/** @param {unknown} value @param {import('./types/contracts').TvProfile} profile @param {string} deviceId
 * @returns {import('./types/contracts').TvTestResults | null} */
function tvTestResults(value, profile, deviceId) {
  if (value === null) return null;
  if (!profile || !value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Invalid TV test results.');
  const result = /** @type {import('./types/contracts').JsonObject} */ (value);
  if (Object.keys(result).length !== 6) throw Error('Invalid TV test results.');
  if (result.profile !== profile || result.device_id !== deviceId)
    throw Error('TV test results do not match this Terminal and model.');
  /** @param {unknown} count */
  function attempts(count) {
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0)
      throw Error('Invalid TV test attempt count.');
    return count;
  }
  const outcomes = /** @type {const} */ (['passed', 'failed', 'skipped']);
  return {
    device_id: deviceId,
    profile,
    power: choice(result.power, outcomes, 'Invalid TV power result.'),
    source: choice(result.source, outcomes, 'Invalid TV input result.'),
    power_attempts: attempts(result.power_attempts),
    source_attempts: attempts(result.source_attempts),
  };
}

// @llr LLR-SRV-CONFIG-018
/** @param {import('./types/contracts').JsonObject} update
 * @returns {import('./types/contracts').TerminalSettings} */
function mediaDevices(update) {
  const devices = { camera: '', microphone: '', speaker: '' };
  for (const key of /** @type {const} */ (['camera', 'microphone', 'speaker'])) {
    const value = update[key];
    if (typeof value !== 'string' || value.length > 256) throw Error('Invalid media device.');
    devices[key] = value;
  }
  return devices;
}

/** Return validated fields without mutating the profile or the request.
 * Store commits these and the separately validated account fields together.
 * @param {import('./types/contracts').TerminalProfile} profile
 * @param {import('./types/contracts').JsonObject} update
 * @param {string} [deviceId]
 * @returns {import('./types/contracts').TerminalProfile} */
function terminalProfileFields(profile, update, deviceId = '') {
  if (
    typeof update.display_name !== 'string' ||
    !update.display_name.trim() ||
    update.display_name.length > 80
  )
    throw Error('Enter a display name.');
  // @llr LLR-SRV-CONFIG-017
  const language = proposed(update, 'language', profile.language || 'en');
  if (typeof language !== 'string' || !own(LANGUAGES, language))
    throw Error('Choose a supported terminal language.');
  // @llr LLR-SRV-CONFIG-021
  const tvProfile = choice(
    proposed(update, 'tv_profile', profile.tv_profile ?? ''),
    /** @type {const} */ (['', 'samsung', 'cec']),
    'Choose a supported TV model.',
  );
  const retainedResults =
    profile.tv_test_results?.device_id === deviceId && tvProfile === profile.tv_profile
      ? profile.tv_test_results
      : null;
  return {
    display_name: update.display_name.trim(),
    language,
    // @llr LLR-SRV-CONFIG-020
    command_shell: choice(
      proposed(update, 'command_shell', profile.command_shell || 'powershell'),
      /** @type {const} */ (['powershell', 'pwsh', 'cmd', 'sh', 'bash']),
      'Choose a supported command shell.',
    ),
    // @llr LLR-SRV-CONFIG-018
    audio_profile: choice(
      proposed(update, 'audio_profile', profile.audio_profile || 'normal'),
      /** @type {const} */ (['normal', 'speech']),
      'Choose a supported audio profile.',
    ),
    // @llr LLR-SRV-CONFIG-016
    video_resolution: choice(
      proposed(update, 'video_resolution', profile.video_resolution || '720p'),
      /** @type {const} */ (['480p', '720p', '1080p']),
      'Choose a supported video resolution.',
    ),
    video_fps: choice(
      proposed(update, 'video_fps', profile.video_fps ?? 15),
      /** @type {const} */ ([10, 15, 20, 25, 30]),
      'Choose a video frame rate of 10, 15, 20, 25 or 30 fps.',
    ),
    // @llr LLR-SRV-CONFIG-017
    auto_framing: choice(
      proposed(update, 'auto_framing', profile.auto_framing === true),
      [false, true],
      'Automatic framing must be enabled or disabled.',
    ),
    carousel_portraits: choice(
      proposed(update, 'carousel_portraits', profile.carousel_portraits ?? 3),
      /** @type {const} */ ([3, 5]),
      'Choose 3 or 5 carousel portraits.',
    ),
    // @llr LLR-SRV-CONFIG-025
    tv_idle_seconds: choice(
      proposed(update, 'tv_idle_seconds', profile.tv_idle_seconds ?? 1800),
      /** @type {const} */ ([0, 30, 60, 120, 300, 600, 1200, 1800]),
      'Choose a supported TV idle timeout.',
    ),
    usb_idle_seconds: choice(
      proposed(update, 'usb_idle_seconds', profile.usb_idle_seconds ?? 180),
      /** @type {const} */ ([60, 120, 180, 300, 600, 1800]),
      'Choose a supported USB idle timeout.',
    ),
    usb_power: choice(
      proposed(update, 'usb_power', profile.usb_power ?? 'always_on'),
      /** @type {const} */ (['always_on', 'camera', 'camera_and_dock']),
      'Choose a supported USB power mode.',
    ),
    tv_profile: tvProfile,
    tv_test_results: tvTestResults(
      proposed(update, 'tv_test_results', retainedResults),
      tvProfile,
      deviceId,
    ),
    c20_speaker_volume: speakerVolume(
      proposed(update, 'c20_speaker_volume', profile.c20_speaker_volume ?? 50),
    ),
    ringtone_volume: speakerVolume(
      proposed(
        update,
        'ringtone_volume',
        profile.ringtone_volume ?? profile.c20_speaker_volume ?? 50,
      ),
    ),
    action_sound_volume: speakerVolume(
      proposed(update, 'action_sound_volume', profile.action_sound_volume ?? 20),
    ),
    // @llr LLR-SRV-CONFIG-024
    ringtone: ringtoneId(proposed(update, 'ringtone', profile.ringtone ?? 'nokia')),
    terminal_settings: mediaDevices(update),
  };
}
module.exports = { terminalProfileFields };
