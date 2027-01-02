// @test S-LLT-070
// @requirements LLR-SRV-CONFIG-021
// @environment portable
// @plan Exercise both HTTPS usage routes on isolated accounts, replay a receipt and cross a UTC month boundary.
// @pass Invalid data is rejected, valid receipts count once and estimates stay within the correct enrollment and period.

'use strict';
const { randomUUID } = require('node:crypto');
const test = require('node:test');
const assert = require('node:assert/strict');
const { storeFixture, request, response, context } = require('../../support/server/unit-fixture');
const { deviceRoutes } = require('../../../zmala_server/http/device-routes');
const { adminRoutes } = require('../../../zmala_server/http/admin-routes');
const { enrollment } = require('../../../zmala_server/astrid');
const { record, report } = require('../../../zmala_server/astrid-usage');
function receipt(ended) {
  return {
    version: 1,
    id: randomUUID(),
    ended,
    seconds: 60,
    short: [10000, 10000, 3000],
    long: [300000, 0, 2000],
    searches: 2,
    partial: false,
  };
}
test('Usage is per enrollment, authenticated, HTTPS only and idempotent', async (t) => {
  const store = storeFixture(t);
  const deviceId = store.value.local_terminal_id;
  const ctx = { ...context(store), deviceId };
  const url = new URL('https://localhost/api/device/astrid/usage');
  const data = receipt(Math.floor(Date.now() / 1000));
  const send = (value, encrypted = true) =>
    deviceRoutes(
      request(url.pathname, { method: 'POST', value, socket: { encrypted } }),
      response(),
      url,
      ctx,
    );
  await assert.rejects(send(data, false), /HTTPS/);
  await assert.rejects(send({ ...data, transcript: 'forbidden' }), /Invalid Astrid/);
  await assert.rejects(send({ ...data, seconds: -2 }), /Invalid Astrid/);
  await send(data);
  await send(data);
  const adminUrl = new URL('https://localhost/api/astrid/usage?id=' + deviceId);
  const res = response();
  await adminRoutes(
    request(adminUrl.pathname, { socket: { encrypted: true } }),
    res,
    adminUrl,
    ctx,
  );
  const { today } = res.json();
  assert.equal(today.calls, 1);
  assert.equal(today.voice, 0.05);
  assert.equal(today.web, 0.02);
  assert.equal(today.reasoning, 0.6405);
  assert.ok(!JSON.stringify(res.json()).includes(data.id));
  store.createAccount({
    id: 'second',
    name: 'Second',
    type: 'terminal',
    emails: ['two@example.test'],
  });
  assert.equal(report(enrollment(store, 'second').file).today.calls, 0);
});
test('Estimate crosses UTC month boundary and excludes earlier months from projection', (t) => {
  const store = storeFixture(t);
  const { file } = enrollment(store, store.value.local_terminal_id);
  const now = Date.UTC(2027, 1, 2, 1) / 1000;
  record(file, receipt(now - 2 * 86400), now);
  record(file, { ...receipt(now - 86400), partial: true }, now);
  const r = report(file, now);
  assert.equal(r.today.calls, 0);
  assert.equal(r.month.calls, 1);
  assert.equal(r.month.partial, 1);
  assert.equal(r.daily.length, 30);
  assert.equal(r.daily.at(-3).total, r.month.total);
  assert.equal(r.projected, r.month.total * 14);
});
