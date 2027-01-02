// @test S-HLT-010
// @requirements HLR-SRV-CONFIG-014, HLR-SRV-CONFIG-015, HLR-SRV-CONFIG-027
// @environment portable
// @plan Check USB idle defaults, accepted intervals, persistence and invalid values. Send valid, invalid, foreign and stale setting updates through HTTP, reload the store and inspect generated device configuration; verify per-channel guide requests, overlap protection, caching, validation, TV command acknowledgement and channel selection, assert device ownership, persistence, privacy and answer-delay ring budget. Request channel logos and listings, simulate delayed replies and book using the reported guide.
// @pass All named assertion cases must pass; skips and visual/hardware checks are recorded separately. Only the requested service is returned and stale responses do not replace accepted data.

'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { httpFixture } = require('../../support/server/http-fixture');
const { Store } = require('../../../zmala_server/store');

test('local settings are device-scoped, validated, durable and conflict-aware', async () => {
  const fixture = await httpFixture();
  const { store, base, directory } = fixture;
  try {
    store.createAccount({
      id: 'other',
      name: 'Other',
      type: 'terminal',
      emails: ['other@example.test'],
    });
    assert.equal(store.config('term1').tv_idle_seconds, 1800);
    delete store.value.profiles.term1.usb_idle_seconds;
    assert.equal(store.config('term1').usb_idle_seconds, 180);
    delete store.value.profiles.term1.tv_idle_seconds;
    assert.equal(store.config('term1').tv_idle_seconds, 1800); // Existing installations.
    const token = store.value.users.term1.device_token;
    const untouched = JSON.stringify(store.config('other'));
    const tv = require('../../../zmala_server/television').television(store, 'term1');
    const report = {
      enabled: true,
      scan: 'Complete',
      channels: [{ id: 1, name: 'One', visible: true }],
      recordings: [],
    };
    const sync = async (body) =>
      (
        await fetch(base + '/api/device/television', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      ).json();
    assert.equal((await sync(report)).command, null);
    const artwork = await sync({
      ...report,
      channels: ['BBC ONE NE&C', 'France 3 Bretagne', 'Unknown'].map((name, i) => ({
        id: i + 1,
        name,
        visible: true,
      })),
      wantLogos: [1, 2, 3, 4],
    });
    assert.deepEqual(Object.keys(artwork.logos), ['1', '2']);
    assert.ok(artwork.logos[1].startsWith('iVBOR'));
    await sync(report);
    assert.throws(() => tv.guide(77));
    assert.equal(tv.guide(1).programmes, null);
    assert.equal((await sync(report)).wantGuide, 1);
    const start = Math.floor(Date.now() / 1000) + 3600;
    const programmes = [[start, start + 1800, 'Evening News']];
    assert.throws(() =>
      tv.sync({ ...report, guide: { channel: 1, programmes: [[start, start, 'Bad']] } }),
    );
    assert.equal(
      (await sync({ ...report, guide: { channel: 1, programmes } })).wantGuide,
      undefined,
    );
    // A duplicate response must not overwrite a completed request.
    await sync({ ...report, guide: { channel: 1, programmes: [] } });
    assert.deepEqual(tv.guide(1).programmes, programmes);
    assert.equal((await sync(report)).wantGuide, undefined);
    const booking = { channel: 1, start, end: start + 1800, title: 'First' };
    const overlap = {
      action: 'schedule',
      channel: 1,
      start: start + 1799,
      end: start + 2400,
      title: 'Second',
    };
    for (const state of ['scheduled', 'recording']) {
      await sync({ ...report, recordings: [{ ...booking, state, id: 'booking' }] });
      assert.throws(() => tv.manage(overlap), /Recording conflict: First on One/);
      assert.equal(tv.manage().pending.length, 0);
    }
    await sync(report);
    tv.manage({ ...booking, action: 'schedule' });
    assert.throws(() => tv.manage(overlap), /Recording conflict/);
    tv.manage({ ...overlap, start: booking.end });
    for (const title of ['First', 'Second']) {
      const { command } = await sync(report);
      assert.equal(command.title, title);
      await sync({ ...report, ack: command.id, result: 'OK' });
    }
    assert.throws(() => tv.manage({ action: 'select', visible: [2] }));
    for (const request of [
      { action: 'scan' },
      { action: 'select', visible: [] },
      { action: 'enable', enabled: false },
      { action: 'schedule', channel: 1, title: 'One', start: 2000000000, end: 2000000600 },
    ]) {
      tv.manage(request);
      const { command } = await sync(report);
      assert.equal(command.action, request.action);
      assert.equal((await sync(report)).command.id, command.id);
      assert.equal((await sync({ ...report, ack: command.id, result: 'OK' })).command, null);
    }
    const post = (body, bearer = token) =>
      fetch(base + '/api/device/settings', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    assert.equal(
      (await post({ settings: { language: 'fr' }, expected: { language: 'en' } }, 'wrong')).status,
      401,
    );
    for (const settings of [
      { language: 'fr' },
      { auto_framing: true },
      { carousel_portraits: 5 },
      { c20_speaker_volume: 76 },
      ...[60, 120, 180, 300, 600, 1800].map((seconds) => ({ usb_idle_seconds: seconds })),
      ...[0, 30, 60, 120, 300, 600, 1200, 1800].map((seconds) => ({ tv_idle_seconds: seconds })),
      ...[10, 30, 60, 120, 300, 600].map((seconds) => ({
        auto_answer: true,
        auto_answer_seconds: seconds,
      })),
      { auto_answer: false },
    ]) {
      const previous = store.config('term1');
      const expected = Object.fromEntries(Object.keys(settings).map((key) => [key, previous[key]]));
      const reply = await post({ settings, expected });
      assert.equal(reply.status, 200);
      const config = await reply.json();
      for (const [key, value] of Object.entries(settings)) {
        assert.equal(config[key], value);
        assert.equal(new Store(directory).config('term1')[key], value);
      }
    }
    // Other terminal's configuration version is global; all its actual fields stay unchanged.
    const other = JSON.parse(untouched);
    other.configuration_version = store.value.configuration_version;
    assert.deepEqual(store.config('other'), other);
    const invalid = [
      { settings: { sip: {} }, expected: { sip: {} } },
      { settings: { language: 'en' }, expected: { language: 'fr' }, terminal_id: 'other' },
      { settings: { auto_answer_seconds: 601 }, expected: { auto_answer_seconds: 600 } },
      { settings: { carousel_portraits: 4 }, expected: { carousel_portraits: 5 } },
      { settings: { auto_framing: 'yes' }, expected: { auto_framing: true } },
      { settings: { c20_speaker_volume: -1 }, expected: { c20_speaker_volume: 76 } },
      ...[0, 30, 181, '60', true, null].map((value) => ({
        settings: { usb_idle_seconds: value },
        expected: { usb_idle_seconds: 1800 },
      })),
      ...[-1, 31, 1201, true, '30', null].map((value) => ({
        settings: { tv_idle_seconds: value },
        expected: { tv_idle_seconds: 1800 },
      })),
      { settings: {}, expected: {} },
      { settings: [], expected: {} },
    ];
    const before = JSON.stringify(store.value);
    for (const body of invalid) assert.equal((await post(body)).status, 400);
    assert.equal(JSON.stringify(store.value), before);
    assert.equal(
      (await post({ settings: { language: 'de' }, expected: { language: 'en' } })).status,
      409,
    );
    assert.equal(store.config('term1').language, 'fr');
    // A lost acknowledgement can safely retry the same field/value.
    const version = store.value.configuration_version;
    assert.equal(
      (await post({ settings: { language: 'fr' }, expected: { language: 'en' } })).status,
      200,
    );
    assert.equal(store.value.configuration_version, version);
  } finally {
    await fixture.close();
  }
});

test('ringing budget covers a ten-minute answer delay, with normal manual-call timeout', async () => {
  const fixture = await httpFixture();
  try {
    const { store } = fixture;
    assert.equal(store.ringTimeout('term1'), 60);
    store.value.users.term1.auto_answer = true;
    store.value.users.term1.auto_answer_seconds = 600;
    assert.equal(store.ringTimeout('term1'), 630);
    assert.equal(store.ringTimeout('phone1'), 60);
  } finally {
    await fixture.close();
  }
});
