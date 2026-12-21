// Run with Playwright using CHROMIUM_PATH or WEBKIT=1. Optional PO_SCREEN saves screenshots.
'use strict';
const { chromium, webkit } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
const root = path.resolve(__dirname, '../docs');
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = path.resolve(root, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
    return res.writeHead(404).end();
  res.setHeader(
    'Content-Type',
    { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }[
      path.extname(file)
    ] || 'application/octet-stream',
  );
  fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = process.env.WEBKIT
    ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH || undefined })
    : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    const url = 'http://127.0.0.1:' + server.address().port + '/dynasty/';
    const ready = () => page.waitForSelector('#saveNow');
    const saved = () => page.waitForFunction(() => !Progress.pending && $('progressLine').dataset.state === 'ok');
    page.setDefaultTimeout(15000);
    await page.goto(url);
    await ready();
    const click = (k) =>
      page
        .locator('[data-c="' + k + '"]')
        .first()
        .click();
    const move = async (k) => {
      await click(k);
      await page.waitForSelector('#dlg[open]');
      if (await page.locator('#error').innerText()) throw Error(await page.locator('#error').innerText());
      await click('yes');
      await saved();
    };
    const shot = async (name) => {
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.PO_SCREEN)
        await page.screenshot({ path: process.env.PO_SCREEN + '/' + name + '.png', fullPage: true });
    };
    const [draftId, faId, legacyId] = await page.evaluate(() => {
      w.teams[w.me].budget = 200000000;
      w.day = O.rules(w.year).len - 20;
      const club = O.club(w);
      const pick = club.find((p) => p.s === 'M'),
        fa = club.find((p) => p.s === 'A' && p.years === 1 && !p.r5),
        old = club.find((p) => p.s === 'M' && p !== pick);
      const entry = { year: 1991, team: w.me, manual: true, hands: 'RR', price: 30000, kind: 'draft', pick: 12 };
      pick.entry = { ...entry };
      pick.start = 1991;
      fa.entry = { ...entry, kind: 'intl', pick: 0 };
      fa.sv = 1032;
      old.entry = { ...entry, manual: undefined };
      render();
      return [pick.id, fa.id, old.id];
    });
    await click('tabP');
    assert.equal(await page.locator('#table .picked35').count(), 2);
    await click('retain-legacy');
    await move('retain-tag-' + legacyId);
    assert.equal(await page.locator('#table .picked35').count(), 3);
    await saved();
    await page.reload();
    await ready();
    await click('tabP');
    assert.equal(await page.locator('#table .picked35').count(), 3);
    await click('retain-review');
    assert.match(await page.innerText('#body'), /規則五/);
    assert.match(await page.innerText('#body'), /自由球員/);
    await click('cancel');
    await page.evaluate(() => {
      w.phase = 'postseason';
      w.day = O.rules(w.year).len;
      move({ op: 'offseason' });
    });
    await page.waitForSelector('[data-c="retain-pass-offseason"]');
    assert.equal(await page.evaluate(() => w.phase), 'postseason');
    await click('retain-player-' + faId);
    await page.waitForSelector('#term');
    await page.evaluate(() => {
      w.phase = 'season';
      w.day = 0;
    });
    await move('sign');
    assert(await page.evaluate((id) => !!O.by(w, id).ext, faId));
    await page.evaluate(() => {
      w.phase = 'winter';
      w.day = O.rules(w.year).len;
      w.recruit.draftDone = w.recruit.intlDone = true;
      if (O.info(w).n40 >= 40) O.club(w).find((q) => q.s === 'R').s = 'M';
      render();
    });
    await click('next');
    await page.waitForSelector('[data-c="retain-pass-next"]');
    assert.equal(await page.evaluate(() => w.phase), 'winter');
    assert(!/自由球員資格/.test(await page.innerText('#body')));
    await shot('retention');
    await page.locator('#body [data-c="roster-protect-' + draftId + '"]').click();
    await click('yes');
    await saved();
    assert(await page.evaluate((id) => O.forty(O.by(w, id)), draftId));
    assert(!(await page.evaluate((id) => O.retention(w).some((q) => q.p.id === id), draftId)));
    assert.deepEqual(errors, []);
    console.log('PASS mobile personal tab, legacy restore, FA review and extension, Rule 5 review and protection');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
