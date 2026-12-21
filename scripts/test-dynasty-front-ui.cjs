'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http');
const root = path.resolve(__dirname, '../docs');
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = path.resolve(root, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return res.writeHead(404).end();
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
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e);
    });
    page.setDefaultTimeout(12000);
    const click = (k) =>
      page
        .locator('[data-c="' + k + '"]:visible')
        .first()
        .click();
    const ok = async () => {
      await click('yes');
      await page.waitForFunction(() => !Progress.pending);
    };
    const width = async () =>
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && innerWidth === 393));
    await page.goto('http://127.0.0.1:' + server.address().port + '/dynasty/');
    await page.waitForSelector('#saveNow');
    await click('z-nav-desk');
    await width();
    await click('f-fa');
    const id = await page.evaluate(
      () => w.ps.find((p) => p.s === 'F' && p.sv < 860 && p.opts > 0 && O.N.quote(w, p, 1) < O.info(w).free).id,
    );
    await page.evaluate((id) => cmd('p' + id), id);
    await click('sign');
    await ok();
    await click('z-nav-desk');
    await click('f-round');
    await ok();
    assert.equal(await page.evaluate(() => w.exchange.bids[0].round), 1);
    await page.reload();
    await page.waitForSelector('#saveNow');
    await click('z-nav-desk');
    await click('f-round');
    await ok();
    await width();
    assert.equal(await page.evaluate(() => w.exchange.results.length), 1);
    console.log('PASS FA bidding • round, autosave, reload, decision');
    await click('z-nav-roster');
    await page.evaluate(() => cmd('trim'));
    await ok();
    await click('week');
    await ok();
    await click('z-nav-desk');
    await width();
    const pid = await page.evaluate(() => w.exchange.offers[0].give[0]);
    await click('f-counter-0');
    await page.waitForSelector('#vote9 .good9');
    await page.selectOption('#retain28', '25');
    await width();
    await page.evaluate((id) => cmd('p' + id), pid);
    await click('f-shop-' + pid);
    await click('f-take-0');
    await ok();
    assert(await page.evaluate((pid) => O.by(w, pid).t !== w.me, pid));
    console.log('PASS 7-day worker, incoming offer, counter, shop, trade');
    await click('z-nav-museum');
    await page.waitForSelector('#orgview .front-grid');
    for (const mode of ['club', 'records', 'honors', 'draft', 'trades']) {
      await click('f-page-' + mode);
      await width();
    }
    assert((await page.locator('#orgview').innerText()).includes('WAR'));
    await click('f-scope-all');
    await width();
    await click('f-page-records');
    await click('f-stat-HR');
    await width();
    await page.setViewportSize({ width: 1280, height: 850 });
    await click('f-page-club');
    assert.equal(errors.length, 0);
    console.log('PASS history pages, full league, 393px and desktop');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
  server.close();
});
