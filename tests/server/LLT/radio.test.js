// @test S-LLT-071
// @requirements LLR-SRV-CONFIG-030
// @environment portable
// @plan Save and reload ordered favourites against a simulated French directory and a second device.
// @pass Invalid stations, stale changes and lists beyond twelve are rejected and saved stations remain isolated.

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { storeFixture, request, response, context } = require('../../support/server/unit-fixture');
const { adminRoutes } = require('../../../zmala_server/http/admin-routes');
const { Store } = require('../../../zmala_server/store');
const path = require('node:path');

test('all packaged radio images match their content addresses and fit the terminal cache', async () => {
  const { logos, image } = require('../../../zmala_server/radio-logos');
  const fs = require('node:fs');
  const data = fs.readFileSync(
    path.join(__dirname, '../../../zmala_server/radio-logos/index.tsv'),
    'utf8',
  );
  const keys = data
    .trim()
    .split(/\r?\n/)
    .map((s) => s.split('\t')[0]);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.includes('*'));
  const paths = logos(keys.map((key) => ({ key })));
  assert.equal(logos([{ key: 'unknown' }]).unknown, paths['*']);
  for (const route of new Set(Object.values(paths))) {
    assert.match(route, /^\/api\/radio-logos\/[a-f0-9]{64}\.png$/);
    const png = await image(path.basename(route, '.png'));
    assert.ok(png && png.length <= 65536);
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.ok(png.readUInt32BE(16) <= 256 && png.readUInt32BE(20) <= 256);
  }
  assert.equal(await image('0'.repeat(64)), undefined);
});

test('French radio favourites are ordered, bounded, revisioned and scoped to one terminal', async (t) => {
  const store = storeFixture(t);
  store.createAccount({
    id: 'second',
    name: 'Second',
    type: 'terminal',
    emails: ['radio@example.test'],
  });
  const url = new URL('https://localhost/api/radio?id=second');
  const send = async (method, value) => {
    const res = response();
    await adminRoutes(request(url.pathname, { method, value }), res, url, context(store));
    return res.json();
  };
  const { stations } = await send('GET');
  const expected = stations.map((s) => s.key);
  const revision = store.value.configuration_version;
  const row = {
    countrycode: 'FR',
    stationuuid: '12345678-1234-1234-1234-123456789abc',
    name: 'Jazz',
    lastcheckok: 1,
    hls: 0,
    url: 'https://example.org/jazz',
    codec: 'AAC+',
  };
  t.mock.method(globalThis, 'fetch', async (address) => {
    assert.equal(new URL(address).searchParams.get('countrycode'), 'FR');
    return Response.json([
      { ...row, countrycode: 'GB', name: 'Wrong country' },
      { ...row, codec: ['MP3'], name: 'Bad codec' },
      { ...row, name: 'Bad URL', url: 'https://127.0.0.1/local' },
      { ...row, hls: 1, name: 'Playlist' },
      row,
    ]);
  });
  url.searchParams.set('q', 'jazz');
  const { results } = await send('GET');
  assert.deepEqual(
    results.map((s) => s.name),
    ['Jazz'],
  );
  url.searchParams.delete('q');
  for (const bad of [
    ['fip', 'fip'],
    ['https://example.org/'],
    Array.from({ length: 13 }, (_, i) => String(i)),
  ]) {
    await assert.rejects(send('PUT', { stations: bad, expected }));
  }
  const keys = [row.stationuuid, 'franceinter'];
  await send('PUT', { stations: keys, expected });
  await send('PUT', { stations: keys, expected: keys });
  assert.equal(store.value.configuration_version, revision + 1);
  await assert.rejects(send('PUT', { stations: [], expected }), /changed/);
  const reopened = new Store(path.dirname(store.file));
  assert.deepEqual(
    reopened.config('second').radio_stations.map((s) => s.key),
    keys,
  );
  assert.deepEqual(reopened.config().radio_stations, stations);
  await reopened.flush();
  await send('PUT', { stations: [], expected: keys });
  assert.deepEqual(store.config('second').radio_stations, []);
});
