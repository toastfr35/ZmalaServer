// @test S-HLT-039
// @requirements HLR-SRV-CONFIG-027, HLR-SRV-CONFIG-028
// @environment portable
// @plan Edit favourites and an assistant profile through the admin router, fetch the live session and inspect ordinary configuration and usage for two terminals.
// @pass Only the selected terminal receives the edits and live key. Ordinary and usage responses exclude the private profile and credentials.

'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { storeFixture, context, request, response } = require('../../support/server/unit-fixture');
const { createHandler } = require('../../../zmala_server/http/handler');

test('the media and assistant editors share the selected terminal without exposing its secrets', async (t) => {
  const store = storeFixture(t);
  store.createAccount({
    id: 'other',
    name: 'Other',
    type: 'terminal',
    emails: ['two@example.test'],
  });
  const handle = createHandler(context(store));
  const { admin_token: admin, users } = store.value;
  const { device_id: serial, device_token: device } = users.term1;
  async function send(token, url, value) {
    const res = response();
    await handle(
      request(url, {
        headers: { authorization: 'Bearer ' + token },
        method: value ? 'PUT' : 'GET',
        socket: { encrypted: true },
        value,
      }),
      res,
    );
    return res;
  }
  const route = '/api/astrid?id=term1';
  const key = 'sk-' + randomUUID();
  const greeting = 'Private greeting';
  const radio = '/api/radio?id=term1';
  const { stations } = (await send(admin, radio)).json();
  const { radio_logos: logos } = (await send(device, '/api/config')).json();
  assert.deepEqual(
    Object.keys(logos),
    stations.map((s) => s.key),
  );
  const icon = await send(device, logos.fip);
  assert.equal(icon.status, 200);
  assert.equal(icon.headers['Content-Type'], 'image/png');
  assert.equal(icon.bytes.toString('ascii', 1, 4), 'PNG');
  assert.equal((await send(admin, logos.fip)).status, 200);
  assert.notEqual((await send(users.phone1.device_token, logos.fip)).status, 200);
  assert.notEqual((await send('invalid', logos.fip)).status, 200);
  const expected = stations.map((s) => s.key);
  assert.equal((await send(admin, radio, { expected, stations: [] })).status, 200);
  assert.equal((await send(admin, route, { serial, key })).status, 200);
  assert.equal((await send(admin, route, { serial, profile: { greeting } })).status, 200);
  const live = (await send(device, '/api/device/astrid')).json();
  assert.equal(live.key, key);
  assert.equal(live.profile.greeting, greeting);
  assert.equal((await send(users.other.device_token, '/api/device/astrid')).status, 403);
  assert.deepEqual(store.config('term1').radio_stations, []);
  assert.deepEqual((await send(device, '/api/config')).json().radio_logos, {});
  assert.deepEqual(store.config('other').radio_stations, stations);
  const usage = (await send(admin, '/api/astrid/usage?id=term1')).json();
  assert.equal(usage.daily.length, 30);
  for (const value of [store.config('term1'), store.config('other'), usage]) {
    assert.ok(!JSON.stringify(value).includes(key));
    assert.ok(!JSON.stringify(value).includes(greeting));
  }
});
