// @test S-LLT-019
// @requirements LLR-SRV-START-007, LLR-SRV-DIR-024, LLR-SRV-DIR-027, LLR-SRV-DIR-028, LLR-SRV-DIR-032, LLR-SRV-APP-003, LLR-SRV-CONFIG-021, LLR-SRV-CONFIG-022, LLR-SRV-ENROLL-005, LLR-SRV-CONFIG-031
// @environment portable
// @plan Create isolated accounts, mutate revisions and reassign serials; assert random independent credentials, private cached terminal and phone directory views, ordering shared across accounts and invalidated by edits, compare-and-set settings, device-owned profiles and bootstrap identity. Check that each Terminal receives its own portrait and a removal advances the configuration revision. Feed network-interface fixtures to check LAN address preference and fallback. Set, replace and remove a key, update memory and change captions on both routes.
// @pass Every identity, privacy, invalidation and rejected-write assertion must pass; HTTP active-call exclusion is checked separately. Only an enabled device receives its own key and rejected or stale writes preserve settings.

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const { storeFixture } = require('../../support/server/unit-fixture');
const { defaultState, lanAddress } = require('../../../zmala_server/defaults');

test('first run and new accounts use independent credentials, never directory secrets', (t) => {
  const s = storeFixture(t),
    fresh = defaultState();
  assert.deepEqual(Object.keys(fresh.users), ['term1', 'phone1']);
  assert.deepEqual(fresh.groups.family.members, ['term1', 'phone1']);
  assert.equal(fresh.users.term1.device_id, 'windows-terminal');
  assert.equal(fresh.profiles.term1.command_shell, 'powershell');
  const secrets = [
    fresh.admin_token,
    fresh.users.term1.password,
    fresh.users.phone1.password,
    fresh.users.term1.device_token,
    s.value.users.term1.device_token,
  ];
  assert.equal(new Set(secrets).size, secrets.length);
  assert.ok(secrets.every((value) => value.length >= 24));
  s.createAccount({
    id: 'second',
    type: 'terminal',
    name: 'Other',
    emails: ['private@example.test'],
  });
  const second = { ...s.value.users.second };
  assert.notEqual(second.device_id, 'second');
  s.updateAccount('second', { id: 'renamed', type: 'terminal', name: 'New name' });
  assert.equal(s.value.users.renamed.device_id, second.device_id);
  assert.equal(s.value.users.renamed.device_token, second.device_token);
  const config = s.config('term1');
  assert.equal(config.sip.password, s.value.users.term1.password);
  for (const contact of config.contacts) {
    assert.ok(!('emails' in contact || 'password' in contact || 'device_token' in contact));
    assert.notEqual(contact.id, 'term1');
  }
  assert.ok(!JSON.stringify(config).includes('private@example.test'));
});

test('derived views reuse stable computation and invalidate after edits without live-field leakage', (t) => {
  const s = storeFixture(t);
  const build = t.mock.method(s.directory, 'buildContacts');
  const first = s.contacts('term1');
  first[0].online = true;
  first[0].name = 'Not persisted';
  assert.equal(s.contacts('term1')[0].name, 'phone1');
  assert.equal(s.contacts('term1')[0].online, undefined);
  assert.equal(build.mock.callCount(), 1);
  s.updateAccount('phone1', { name: 'Changed', type: 'app' });
  assert.equal(s.contacts('term1')[0].name, 'Changed');
  assert.equal(build.mock.callCount(), 2);
  s.deleteGroup('family');
  assert.equal(s.contacts('term1')[0].can_call, false);
});

test('account ordering is shared across device views and rebuilt after membership or name edits', (t) => {
  const s = storeFixture(t);
  s.updateAccount('term1', { type: 'terminal', name: 'Room 10' });
  s.updateAccount('phone1', { type: 'app', name: 'Room 2' });
  s.createAccount({ id: 'another', type: 'app', name: 'room 2', emails: ['another@example.test'] });
  const compare = t.mock.fn(s.directory.collator.compare);
  s.directory.collator = { compare };
  const ids = (user) => s.directory.contacts(user).map((contact) => contact.id);
  assert.deepEqual(ids('term1'), ['another', 'phone1']);
  const comparisons = compare.mock.callCount();
  assert.ok(comparisons > 0);
  assert.deepEqual(ids('phone1'), ['another', 'term1']);
  assert.deepEqual(ids('another'), ['phone1', 'term1']);
  assert.equal(compare.mock.callCount(), comparisons, 'other device views reuse the ordering');
  s.updateAccount('term1', { type: 'terminal', name: 'Room 1' });
  assert.deepEqual(ids('another'), ['term1', 'phone1']);
  assert.ok(compare.mock.callCount() > comparisons);
  s.createAccount({ id: 'last', type: 'app', name: 'Room 20', emails: ['last@example.test'] });
  assert.deepEqual(ids('another'), ['term1', 'phone1', 'last']);
  s.deleteAccount('phone1');
  assert.deepEqual(ids('another'), ['term1', 'last']);
});

test('Terminal configuration carries its own current portrait path', (t) => {
  const s = storeFixture(t);
  const firstPhoto = '/photos/aabb.png';
  const secondPhoto = '/photos/ccdd.gif';
  s.updateAccount('term1', { type: 'terminal', name: 'First', photo: firstPhoto });
  s.createAccount({
    id: 'second',
    type: 'terminal',
    name: 'Second',
    photo: secondPhoto,
    emails: ['second@example.test'],
  });
  assert.equal(s.config('term1').account_photo, firstPhoto);
  assert.equal(s.config('second').account_photo, secondPhoto);
  const revision = s.config('term1').configuration_version;
  s.updateAccount('term1', { type: 'terminal', name: 'First', photo: '' });
  assert.equal(s.config('term1').account_photo, '');
  assert.ok(s.config('term1').configuration_version > revision);
  assert.equal(s.config('second').account_photo, secondPhoto);
});

test('local settings reject protected fields and stale values, accept idempotent retries', (t) => {
  const s = storeFixture(t),
    version = s.value.configuration_version;
  for (const key of ['password', 'device_id', 'camera', 'command_shell', 'video_fps'])
    assert.throws(() => s.setDeviceSettings('term1', { [key]: 'x' }, { [key]: '' }));
  assert.throws(() => s.setDeviceSettings('term1', { language: 'fr' }, { language: 'de' }), {
    status: 409,
  });
  assert.equal(s.value.configuration_version, version);
  s.setDeviceSettings(
    'term1',
    { language: 'fr', c20_speaker_volume: 25 },
    { language: 'en', c20_speaker_volume: 50 },
  );
  assert.equal(s.config().language, 'fr');
  assert.equal(s.config().c20_speaker_volume, 25);
  const applied = s.value.configuration_version;
  s.setDeviceSettings('term1', { language: 'fr' }, { language: 'en' });
  assert.equal(s.value.configuration_version, applied);
});

test('reassociation carries serial credentials and profile, leaves personal identity and groups', (t) => {
  const s = storeFixture(t);
  s.createAccount({
    id: 'second',
    type: 'terminal',
    name: 'Second',
    emails: ['other@example.test'],
  });
  const first = { ...s.value.users.term1 },
    second = { ...s.value.users.second };
  s.value.profiles.term1.language = 'fr';
  s.associateTerminal(first.device_id, 'second');
  assert.equal(s.deviceAccount(first.device_token), 'second');
  assert.equal(s.value.users.second.password, second.password);
  assert.equal(s.value.users.second.name, second.name);
  assert.equal(s.value.users.term1.device_id, second.device_id);
  assert.equal(s.config('second').language, 'fr');
  assert.deepEqual(s.value.groups.family.members, ['term1', 'phone1']);
  assert.equal(s.bootstrap().device_id, first.device_id);
  assert.equal(s.bootstrap('second', true).server_url, `http://${s.value.host}:8080`);
  assert.deepEqual(s.bootstrap(null), {
    server_url: 'http://127.0.0.1:8080',
    device_id: 'unassigned',
    device_token: '',
  });
});

test('USB power and TV selections persist with device-bound, idempotent TV results', async (t) => {
  const s = storeFixture(t);
  const initial = s.config('term1');
  assert.equal(initial.usb_power, 'always_on');
  assert.equal(initial.tv_profile, '');
  s.setDeviceSettings(
    'term1',
    { usb_power: 'camera', tv_profile: 'cec' },
    {
      usb_power: 'always_on',
      tv_profile: '',
    },
  );
  const results = {
    device_id: initial.device_id,
    profile: 'cec',
    power: 'passed',
    source: 'skipped',
    power_attempts: 2,
    source_attempts: 0,
  };
  for (const invalid of [
    { ...results, device_id: 'different-terminal' },
    { ...results, profile: 'samsung' },
  ])
    assert.throws(() =>
      s.setDeviceSettings('term1', { tv_test_results: invalid }, { tv_test_results: null }),
    );
  s.setDeviceSettings('term1', { tv_test_results: results }, { tv_test_results: null });
  const revision = s.config('term1').configuration_version;
  s.setDeviceSettings('term1', { tv_test_results: { ...results } }, { tv_test_results: null });
  assert.equal(s.config('term1').configuration_version, revision);
  assert.deepEqual(s.config('term1').tv_test_results, results);
  await s.flush();
  const { Store } = require('../../../zmala_server/store');
  assert.deepEqual(new Store(s.dir).config('term1').tv_test_results, results);
  s.setDeviceSettings('term1', { tv_profile: 'samsung' }, { tv_profile: 'cec' });
  assert.equal(s.config('term1').tv_test_results, null);
  assert.equal(s.config('term1').usb_power, 'camera');
});

test('LAN selection prefers physical private IPv4 then external IPv4 then loopback', (t) => {
  const address = (ip, internal = false, family = 'IPv4') => ({ address: ip, internal, family });
  const network = t.mock.method(os, 'networkInterfaces', () => ({
    lo: [address('127.0.0.1', true)],
    vpn: [address('10.0.0.2')],
    eth0: [address('fe80::1', false, 'IPv6'), address('192.168.1.81')],
  }));
  assert.equal(lanAddress(), '192.168.1.81');
  network.mock.mockImplementation(() => ({ eth0: [address('203.0.113.7')] }));
  assert.equal(lanAddress(), '203.0.113.7');
  network.mock.mockImplementation(() => ({}));
  assert.equal(lanAddress(), '127.0.0.1');
});

test('phone views share the revision cache without exposing secrets or retaining stale permissions', (t) => {
  const s = storeFixture(t);
  const build = t.mock.method(s.directory, 'buildContacts');
  const first = s.appConfig('phone1');
  first.contacts[0].name = 'Not persisted';
  first.contacts[0].online = true;
  const next = s.appConfig('phone1');
  assert.equal(next.contacts[0].name, 'term1');
  assert.equal(next.contacts[0].online, undefined);
  assert.equal(build.mock.callCount(), 1);
  assert.ok(!('password' in next.contacts[0] || 'device_token' in next.contacts[0]));
  s.updateAccount('term1', { name: 'Renamed', type: 'terminal' });
  assert.equal(s.appConfig('phone1').contacts[0].name, 'Renamed');
  assert.equal(build.mock.callCount(), 2);
  s.deleteGroup('family');
  assert.deepEqual(s.appConfig('phone1').contacts, []);
  assert.equal(build.mock.callCount(), 3);
});

test('Astrid defaults on with a key, honors both switches and never publishes credentials in snapshots', async (t) => {
  const { context, request, response } = require('../../support/server/unit-fixture');
  const { createHandler } = require('../../../zmala_server/http/handler');
  const store = storeFixture(t);
  const handler = createHandler(context(store));
  const { admin_token: admin, users } = store.value;
  const { device_id: serial, device_token: device } = users.term1;
  const route = '/api/astrid?id=term1';
  const live = '/api/device/astrid';
  const key = 'sk-test-00000000000000000000';
  async function send(token, url, method = 'GET', value = undefined, encrypted = true) {
    const res = response();
    await handler(
      request(url, {
        headers: { authorization: 'Bearer ' + token },
        method,
        value,
        socket: { encrypted },
      }),
      res,
    );
    return res;
  }
  const write = (change) => send(admin, route, 'PUT', { serial, ...change });
  const setDevice = (enabled) =>
    send(device, '/api/device/settings', 'POST', {
      settings: { astrid_enabled: enabled },
      expected: { astrid_enabled: !enabled },
    });
  assert.equal(store.config('term1').astrid_enabled, false);
  assert.equal((await send(device, live)).status, 403);
  assert.equal((await setDevice(true)).status, 409);
  assert.equal((await send(device, route)).status, 401);
  assert.equal((await send(admin, route, 'PUT', { serial, key }, false)).status, 403);
  assert.equal((await write({ key, captions: true })).status, 400);
  assert.equal((await write({ remove: true })).status, 400);
  assert.equal((await send(admin, route, 'DELETE', { serial, memory: {} })).status, 400);
  assert.equal(store.config('term1').astrid_configured, false);
  assert.equal((await write({ serial: 'wrong', key })).status, 409);
  assert.equal((await write({ key: 'bad' })).status, 400);
  assert.deepEqual((await write({ key })).json(), {
    astrid_configured: true,
    astrid_enabled: true,
    astrid_captions: false,
  });
  assert.equal((await write({ captions: true })).json().astrid_captions, true);
  assert.equal(store.config('term1').astrid_captions, true);
  const hidden = await send(device, '/api/device/settings', 'POST', {
    settings: { astrid_captions: false },
    expected: { astrid_captions: true },
  });
  assert.equal(hidden.json().astrid_captions, false);
  assert.equal(hidden.json().astrid_enabled, true);
  assert.equal((await send(users.phone1.device_token, live)).status, 403);
  assert.equal((await send(device, live, 'GET', undefined, false)).status, 403);
  const profile = {
    greeting: 'Bonjour !',
    personality: 'Tutoyer',
    goals: 'Aider',
    household: 'Maison de test',
    preferences: 'Jardinage',
  };
  assert.equal((await write({ profile: { ...profile, greeting: '<say>' } })).status, 400);
  assert.equal((await write({ profile })).status, 200);
  const settings = (await send(admin, route)).json();
  assert.deepEqual(settings.profile, profile);
  assert.equal(settings.key, undefined);
  const endpoint = live + '/memory';
  const archive = Array.from({ length: 400 }, (_, i) => ({
    text: 'Film ' + i,
    category: 'Culture',
    date: '2026-04-01',
    hits: 1,
  }));
  const draft = { ...settings.memory, notes: ['Aime · jazz'], archive };
  assert.equal((await send(device, endpoint, 'POST', draft, false)).status, 403);
  assert.equal((await send(device, endpoint, 'POST', draft)).status, 200);
  const saved = (await send(admin, route)).json().memory;
  assert.deepEqual(saved.notes, draft.notes);
  assert.deepEqual(saved.archive, archive);
  assert.equal((await send(device, endpoint, 'POST', { ...saved, notes: [] })).status, 409);
  assert.equal(
    (await write({ memory: { ...saved, archive: [...archive, archive[0]] } })).status,
    400,
  );
  assert.equal((await write({ memory: { ...saved, notes: Array(31).fill('x') } })).status, 400);
  assert.equal(
    (await write({ memory: { ...saved, archive: [{ ...archive[0], date: '2025-02-31' }] } }))
      .status,
    400,
  );
  assert.equal((await write({ memory: draft })).status, 409);
  assert.equal((await write({ memory: { ...saved, notes: [], enabled: false } })).status, 200);
  assert.equal((await send(device, endpoint, 'POST', saved)).status, 409);
  const reply = await send(device, live);
  assert.deepEqual(reply.json().profile, profile);
  assert.deepEqual(reply.json().memory.notes, []);
  assert.equal((await send(device, endpoint, 'POST', reply.json().memory)).status, 403);
  assert.equal(
    JSON.stringify([store.config('term1'), store.admin(), store.value]).includes(profile.household),
    false,
  );
  assert.equal(reply.json().key, key);
  assert.equal(reply.headers['Cache-Control'], 'no-store');
  assert.equal(
    JSON.stringify([store.value, store.config('term1'), store.admin()]).includes(key),
    false,
  );
  assert.equal((await setDevice(false)).json().astrid_enabled, false);
  assert.equal((await send(device, live)).status, 403);
  assert.equal((await write({ key: key + '2' })).json().astrid_enabled, false);
  assert.equal((await write({ enabled: true })).json().astrid_enabled, true);
  assert.equal((await send(device, live)).json().key, key + '2');
  assert.equal((await send(admin, route, 'DELETE', { serial })).json().astrid_configured, false);
  assert.equal((await send(device, live)).status, 403);
  assert.equal(store.config('term1').astrid_enabled, false);
});
