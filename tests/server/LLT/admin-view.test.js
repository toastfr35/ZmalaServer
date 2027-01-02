// @test S-LLT-027
// @requirements LLR-SRV-DIR-033, LLR-SRV-UI-012, LLR-SRV-UI-013, LLR-SRV-UI-014, LLR-SRV-UI-015, LLR-SRV-UI-017, LLR-SRV-CONFIG-018, LLR-SRV-CONFIG-029, LLR-SRV-CONFIG-030, LLR-SRV-CONFIG-031, LLR-SRV-CONFIG-032
// @environment display
// @plan Render the actual admin HTML/CSS/controllers in headless Chromium with every API replaced by a deterministic fixture. Verify fixed C10/C20 media information without camera, microphone or speaker selectors. Check GIF guidance and first-frame dimensions against accepted and rejected synthetic files. Check six English pages and sign-in at 320, 390, 700 and 1920 pixels, narrow labelled rows, touch sizes, modal scrolling, focused drafts and editor-local errors/cancellation. Check readable supporting text and desktop action targets, name-first terminal choices, unsaved-state feedback and a save bar that stays within the viewport while scrolled. Check ordered terminal sections, TV dialogs, favourites, profile edits and the usage chart.
// Switch appearance with the keyboard, verify persistence across navigation, and inspect both themes. Verify recording conflict dialogs, channel-first recording selection and exact broadcast times on mobile and desktop. Verify Device details is first and the other terminal sections open individually.
// Filter the account list and check that re-created rows show a decoded portrait or the account initial.
// Follow a non-default terminal identifier from Accounts and verify the selected device and subsequent selection on reload.
// @pass All computed layout and interaction assertions must pass against the mocked API; no live service or account is changed. The controls act on the selected device and keep the current draft and incomplete usage warning visible where applicable.

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const coverage = require('../../../build_tools/coverage-js.cjs');
const path = require('node:path');
const { chromium } = require('playwright');
const { storeFixture } = require('../../support/server/unit-fixture');

test('admin component fits phones and desktop and preserves modal drafts', async (t) => {
  const s = storeFixture(t),
    browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const navigate = page.goto.bind(page);
  page.goto = async (...args) => {
    await coverage.collectPage(page);
    return navigate(...args);
  };
  t.after(async () => {
    await coverage.collectPage(page);
    await browser.close();
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  s.createAccount({
    id: 'term2',
    name: 'Second terminal',
    type: 'terminal',
    emails: ['second@example.test'],
  });
  const model = {
    ...s.admin(),
    sip_status: {
      registrations: [],
      events: [{ time: new Date().toISOString(), message: 'Fixture event' }],
      active_calls: 0,
      calls: [],
    },
    terminal_statuses: {},
    callbacks: [],
  };
  let signedIn = true;
  let savedSettings;
  model.profiles.term1.terminal_settings = {
    camera: 'old camera',
    microphone: 'old microphone',
    speaker: 'HDMI',
  };
  const start = Math.floor(Date.now() / 1000) + 3600;
  let scheduled;
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url()),
      name = url.pathname;
    if (name.startsWith('/api/')) {
      let status = 200,
        body = {};
      if (name === '/api/auth/status') body = { setup_required: false, can_setup: false };
      else if (!signedIn) {
        status = 401;
        body = { error: 'Sign in' };
      } else if (name.startsWith('/api/radio-logos/')) {
        return route.fulfill({
          contentType: 'image/png',
          body: Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
            'base64',
          ),
        });
      } else if (name === '/api/radio') {
        if (route.request().method() === 'PUT')
          assert.deepEqual(route.request().postDataJSON(), {
            stations: ['new', 'old'],
            expected: ['old'],
          });
        body = {
          stations: [{ key: 'old', name: 'FIP', codec: 'MP3' }],
          results: [{ key: 'new', name: 'RMC', codec: 'AAC' }],
          logos: {
            old: '/api/radio-logos/' + 'a'.repeat(64) + '.png',
            new: 'https://example.invalid/remote.png',
          },
        };
      } else if (name === '/api/astrid/usage') {
        const totals = {
          calls: 2,
          seconds: 95,
          voice: 0.079,
          reasoning: 0.008,
          searches: 2,
          web: 0.02,
          total: 0.107,
          partial: 1,
        };
        body = {
          since: '2027-01-01',
          today: totals,
          month: totals,
          observed: 2,
          projected: 1.66,
          daily: Array.from({ length: 30 }, (_, i) => ({
            date: '2027-01-' + String(i + 1).padStart(2, '0'),
            total: i === 29 ? 0.107 : 0,
          })),
        };
      } else if (name === '/api/astrid') {
        const update = route.request().postDataJSON();
        body = {
          defaults: {
            greeting: 'Bonjour',
            personality: 'Calme',
            goals: 'Aider',
            household: '',
            preferences: '',
          },
          memory: { notes: ['Aime · jazz'], enabled: true, revision: '' },
          ...update?.memory,
          astrid_configured: !!update,
          astrid_enabled: !!update && update.enabled !== false,
        };
      } else if (name === '/api/television') {
        if (route.request().method() === 'POST') scheduled = route.request().postDataJSON();
        body =
          url.searchParams.get('guide') === '7'
            ? {
                programmes: [
                  [start, start + 1800, 'Evening News'],
                  [start + 1800, start + 3600, 'Late News'],
                ],
              }
            : {
                pending: [],
                seen: Date.now(),
                report: {
                  enabled: true,
                  scan: 'Complete',
                  channels: [{ id: 7, name: 'Seven', visible: true }],
                  recordings: [
                    {
                      id: 'x',
                      channel: 7,
                      start: start + 1900,
                      end: start + 3700,
                      title: 'Film',
                      state: 'scheduled',
                    },
                  ],
                },
              };
      } else if (route.request().method() !== 'GET') {
        if (name === '/api/settings') savedSettings = route.request().postDataJSON();
        status = 409;
        body = { error: 'Fixture conflict: reopen editor' };
      } else if (name.startsWith('/api/admin')) body = model;
      else if (name === '/api/server/ssh') body = { supported: false };
      else if (name === '/api/server/backup/status') body = { result: 'none' };
      await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      return;
    }
    if (name === '/photos/b.png') {
      await route.fulfill({ status: 404, body: '' });
      return;
    }
    if (name === '/zmala-mark-transparent.png' || name === '/photos/a.png') {
      await route.fulfill({
        contentType: 'image/png',
        path: path.resolve(__dirname, '../../../zmala_server/assets/zmala-mark-transparent.png'),
      });
      return;
    }
    const file =
      name === '/zmala-icon.svg'
        ? path.resolve(__dirname, '../../../zmala_server/assets/zmala-icon.svg')
        : path.resolve(
            __dirname,
            '../../../zmala_server/web',
            /\.(js|css)$/.test(name) ? path.basename(name) : 'admin.html',
          );
    const contentType = file.endsWith('.js')
      ? 'text/javascript'
      : file.endsWith('.css')
        ? 'text/css'
        : file.endsWith('.svg')
          ? 'image/svg+xml'
          : 'text/html';
    await route.fulfill({ status: 200, contentType, body: coverage.browserSource(file) });
  });
  model.users.term1.photo = '/photos/a.png';
  model.users.phone1.photo = '/photos/b.png';
  await page.goto('http://zmala.test/accounts');
  const search = page.getByRole('searchbox');
  await search.fill('phone1');
  await page.locator('#account-rows .avatar').filter({ hasText: /^P$/ }).waitFor();
  await search.fill('term1');
  await page.waitForFunction(() => {
    const image = document.querySelector('#account-rows .avatar img');
    return image?.getAttribute('src') === '/photos/a.png' && image.naturalWidth > 0;
  });
  delete model.users.term1.photo;
  delete model.users.phone1.photo;
  await search.fill('');
  assert.equal(await page.getByRole('link', { name: 'phone1', exact: true }).count(), 0);
  await page
    .getByRole('row')
    .filter({ hasText: 'term2' })
    .getByRole('link', { name: 'Terminal', exact: true })
    .click();
  await page.getByRole('heading', { level: 1, name: 'Second terminal', exact: true }).waitFor();
  await page.reload();
  await page.getByRole('heading', { level: 1, name: 'Second terminal', exact: true }).waitFor();
  assert.equal(await page.getByLabel('Select terminal').count(), 0);
  await page.goto('http://zmala.test/terminals?terminal=removed');
  await page.locator('.terminal-directory').waitFor();

  for (const width of [320, 390, 700, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('http://zmala.test/');
    const currentTheme = await page.locator('html').getAttribute('data-theme');
    const nextTheme = width === 320 || width === 700 ? 'light' : 'dark';
    if ((currentTheme || 'dark') !== nextTheme)
      await page.getByRole('button', { name: 'Switch to ' + nextTheme + ' mode' }).press('Enter');
    for (const [route, title] of [
      ['/', ''],
      ['/accounts', 'Accounts'],
      ['/groups', 'Groups'],
      ['/terminals', 'Terminals'],
      ['/callbacks', 'Callbacks'],
      ['/activity', 'Activity'],
    ]) {
      await page.goto('http://zmala.test' + route);
      await page.locator('#view > *').first().waitFor();
      assert.equal(await page.locator('h1').innerText(), title);
      assert.equal(
        await page.locator('html').evaluate((el) => getComputedStyle(el).colorScheme),
        nextTheme,
      );
      const theme = await page.locator('#theme-toggle').boundingBox();
      assert.ok(theme.x < 30 && theme.y + theme.height > 770 && theme.height >= 44);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        `${route} overflow at ${width}`,
      );
      const color = await page
        .locator('body')
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      assert.notEqual(color, 'rgb(255, 255, 255)');
      if (process.env.ZMALA_UI_SCREENSHOTS) {
        const fs = require('node:fs');
        fs.mkdirSync(process.env.ZMALA_UI_SCREENSHOTS, { recursive: true });
        await page.screenshot({
          path: path.join(
            process.env.ZMALA_UI_SCREENSHOTS,
            `${route.slice(1) || 'overview'}-${width}.png`,
          ),
          fullPage: true,
        });
      }
      if (route === '/activity')
        assert.match(await page.locator('#view').innerText(), /Fixture event/);
      if (route === '/accounts' && width <= 700) {
        assert.equal(
          await page
            .locator('#account-rows td')
            .first()
            .evaluate((el) => getComputedStyle(el).display),
          'block',
        );
        assert.equal(
          await page.locator('#account-rows td').first().getAttribute('data-label'),
          'Account',
        );
      }
      if (route === '/terminals') {
        await page.locator('.terminal-directory a[href$="=term1"]').click();
        await page.locator('.terminal-card[data-terminal-id="term1"]').waitFor();
        assert.ok(
          await page.getByRole('heading', { name: 'Remote & camera', exact: true }).isVisible(),
        );
        assert.deepEqual(
          await page.locator('.terminal-section > summary > span').allTextContents(),
          [
            'Device details',
            'Television',
            'Radio',
            'Astrid',
            'Calls',
            'Video',
            'Audio',
            'General',
            'Setup & maintenance',
          ],
        );
        assert.equal(
          await page.locator('.terminal-section[open]').getAttribute('data-section'),
          'device-details',
        );
        const astrid = page.locator('.terminal-astrid');
        await astrid.locator('summary').click();
        await astrid.getByRole('button', { name: 'Usage & costs' }).click();
        const usage = page.getByRole('dialog', { name: 'Usage & costs' });
        await usage.getByText('$1.66').waitFor();
        await usage.getByText(/incomplete usage/).waitFor();
        assert.equal(await usage.locator('.usage-chart button').count(), 30);
        assert.ok(await usage.evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
        await usage.getByRole('button', { name: 'Close' }).click();
        await astrid.getByLabel('People and household').fill('Une famille');
        await astrid.getByRole('button', { name: 'Save profile' }).click();
        await astrid.getByText('Profile saved for the next conversation.').waitFor();
        await astrid.getByLabel('Memory note').fill('Jazz et piano');
        await astrid.getByRole('button', { name: 'Save memory' }).click();
        await astrid.getByRole('button', { name: 'Save memory', disabled: true }).waitFor();
        assert.equal(await astrid.getByLabel('Memory note').inputValue(), 'Jazz et piano');
        await astrid.getByRole('button', { name: 'Unpin', exact: true }).click();
        assert.equal(await astrid.getByLabel('Long-term note').inputValue(), 'Jazz et piano');
        await astrid.getByRole('button', { name: 'Pin', exact: true }).click();
        await astrid.getByRole('button', { name: 'Add long-term note' }).click();
        await astrid.getByLabel('Long-term note').fill('Tomates');
        await astrid.getByLabel('Search long-term memory').fill('Absent');
        await astrid.getByText('No matching notes.').waitFor();
        await astrid.getByLabel('Search long-term memory').fill('');
        await astrid.getByRole('button', { name: 'Save memory' }).click();
        await astrid.getByRole('button', { name: 'Save memory', disabled: true }).waitFor();
        assert.equal(await astrid.getByLabel('Long-term note').inputValue(), 'Tomates');
        const input = astrid.getByLabel('OpenAI API key');
        await input.fill('sk-test-0000000000000000000');
        assert.equal(await input.getAttribute('type'), 'password');
        await astrid.getByRole('button', { name: 'Save key' }).click();
        await astrid.getByRole('button', { name: 'Disable Astrid' }).click();
        await astrid.getByRole('button', { name: 'Enable Astrid' }).waitFor();
        assert.equal(await astrid.locator('input[type=password]').inputValue(), '');
        assert.ok(await astrid.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
        const radio = page.locator('.terminal-radio');
        await radio.locator('summary').click();
        await radio.getByRole('button', { name: 'Add RMC' }).click();
        assert.equal(await radio.locator('.radio-station img').count(), 1);
        await radio.getByRole('button', { name: 'Move up RMC' }).click();
        await radio.getByRole('button', { name: 'Save favourites' }).click();
        await radio.getByText('Favourites saved').waitFor();
        assert.ok(await radio.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
        await page.locator('.terminal-section[data-section="television"] > summary').click();
        await page.getByRole('button', { name: /Visible channels/ }).click();
        const channels = page.getByRole('dialog', { name: 'Visible channels' });
        await channels.getByLabel('Find a channel').fill('Seven');
        await channels.getByRole('button', { name: 'Close' }).click();
        await page.getByRole('button', { name: /^Recordings \(/ }).click();
        const recordings = page.getByRole('dialog', { name: 'Recordings' });
        await recordings.getByText('Film', { exact: true }).waitFor();
        assert.ok(await recordings.evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Set times manually' }).click();
        await page
          .getByRole('dialog', { name: 'Manual recording' })
          .getByLabel('Title')
          .fill('Film');
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'New recording', exact: true }).click();
        const guide = page.locator('dialog.tv-guide');
        assert.equal(await guide.locator('.tv-show').count(), 0);
        await guide.getByLabel('Channel', { exact: true }).selectOption('7');
        scheduled = null;
        await guide.getByText('Late News').click();
        const blocked = page.getByRole('dialog', { name: 'Recording conflict' });
        await blocked.getByText(/Film on Seven/).waitFor();
        await blocked.getByRole('button', { name: 'OK' }).click();
        assert.equal(scheduled, null);
        assert.equal(await guide.getByRole('button', { name: 'Schedule recording' }).count(), 0);
        await guide.getByText('Evening News').click();
        assert.ok(await guide.evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
        scheduled = null;
        await guide.getByRole('button', { name: 'Schedule recording' }).click();
        await guide.waitFor({ state: 'detached' });
        assert.deepEqual(scheduled, {
          action: 'schedule',
          channel: 7,
          start,
          end: start + 1800,
          title: 'Evening News',
        });
        await page.locator('.terminal-section[data-section="device-details"] > summary').click();
        const tools = page.locator('.terminal-tools > summary');
        await tools.press('Enter');
        await page.getByRole('button', { name: 'Developer access', exact: true }).waitFor();
        assert.equal(await page.locator('.terminal-section[open]').count(), 1);
        await page.locator('.terminal-audio > summary').click();
        await page.getByLabel('Call volume (%)', { exact: false }).selectOption('65');
        assert.equal(await page.locator('.terminal-save-state').innerText(), 'Unsaved settings');
        await page.locator('.terminal-general > summary').click();
        assert.equal(await page.locator('.terminal-section[open]').count(), 1);
        await page.getByRole('combobox', { name: /^Language/ }).scrollIntoViewIfNeeded();
        const saveBox = await page
          .getByRole('button', { name: 'Save changes', exact: true })
          .boundingBox();
        assert.ok(
          saveBox.y >= 0 && saveBox.y + saveBox.height <= 800,
          `${width}: save bar offscreen`,
        );
        assert.ok(
          await page
            .locator('form[data-kind=devices] label small')
            .first()
            .evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 12),
        );

        await page.locator('.terminal-video > summary').click();
        await page.getByText('Nuroum C10/C20 supplies', { exact: false }).waitFor();
        for (const label of ['Camera', 'Microphone', 'Speaker']) {
          assert.equal(await page.getByLabel(label, { exact: true }).count(), 0);
        }
      }
      {
        const sizes = await page
          .locator('nav a, #page-actions button, .icon-button:visible')
          .evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().height));
        assert.ok(
          sizes.every((height) => height >= 44),
          `${route}: undersized touch target`,
        );
      }
    }
  }
  await page.goto('http://zmala.test/terminals?terminal=term1');
  await page.locator('form[data-kind=devices] button[type=submit]').click();
  await page.getByText('Fixture conflict: reopen editor', { exact: true }).waitFor();
  assert.ok(savedSettings);
  for (const key of ['camera', 'microphone', 'speaker']) assert.equal(savedSettings[key], '');
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('http://zmala.test/accounts');
  await page.getByRole('button', { name: 'New account', exact: true }).click();
  await page.locator('#edit-name').fill('Unsaved fixture');
  await page.locator('#edit-id').fill('fixture');
  await page.locator('#edit-emails').fill('fixture@example.test');
  const dialog = page.locator('#account-dialog');
  assert.equal(await dialog.evaluate((el) => getComputedStyle(el).overflowY), 'auto');
  assert.ok((await dialog.boundingBox()).height <= 640);
  assert.match(await page.locator('#portrait-help').innerText(), /480 × 480/);
  assert.match(await page.locator('#edit-photo').getAttribute('accept'), /image\/gif/);
  const { gif } = require('../../support/server/portrait-fixture');
  const invalid = gif();
  invalid.writeUInt16LE(479, 6);
  await page
    .locator('#edit-photo')
    .setInputFiles({ name: 'wrong.gif', mimeType: 'image/gif', buffer: invalid });
  await page.locator('#account-error').filter({ hasText: '479 × 480' }).waitFor();
  await page
    .locator('#edit-photo')
    .setInputFiles({ name: 'portrait.gif', mimeType: 'image/gif', buffer: gif() });
  await page.locator('#account-picture-preview img').waitFor();
  assert.equal(await page.locator('#account-error').innerText(), '');
  await page.locator('#edit-photo').setInputFiles([]);
  await page.locator('#account-save').click();
  await page.getByText('Fixture conflict: reopen editor', { exact: true }).waitFor();
  assert.equal(await page.locator('#edit-name').inputValue(), 'Unsaved fixture');
  assert.equal(await dialog.getAttribute('open'), '');
  await page.keyboard.press('Escape');
  assert.equal(await dialog.getAttribute('open'), null);
  await page.goto('http://zmala.test/groups');
  await page.getByRole('button', { name: 'New group', exact: true }).click();
  await page.locator('#group-name').fill('Unsaved group');
  await page.locator('#group-save').click();
  await page.locator('#group-error').filter({ hasText: 'Fixture conflict' }).waitFor();
  assert.equal(await page.locator('#group-name').inputValue(), 'Unsaved group');
  await page.keyboard.press('Escape');
  signedIn = false;
  for (const width of [320, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('http://zmala.test/');
    await page.locator('.signin-card').waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    if (width === 320) {
      assert.ok(
        (await page
          .locator('.signin-card input')
          .first()
          .evaluate((el) => parseFloat(getComputedStyle(el).fontSize))) >= 16,
      );
    }
  }
  assert.deepEqual(errors, []);
});
