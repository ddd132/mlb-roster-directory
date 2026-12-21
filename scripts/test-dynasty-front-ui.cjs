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
    const before = await page.evaluate(() => [w.me, w.year, w.day, w.exchange.trades.length]);
    await page.goto(new URL('index.html?v=30.1&view=honors', page.url()).href);
    await page.waitForSelector('#orgview [data-c="f-page-honors"].active');
    assert.deepEqual(await page.evaluate(() => [w.me, w.year, w.day, w.exchange.trades.length]), before);
    console.log('PASS honors direct entry restores the same club, day and transaction history');
    await page.goto(new URL('./?v=30.1', page.url()).href);
    await page.waitForSelector('[data-c="z-nav-roster"].active');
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
    // Synthetic archive: the same player wins for different clubs. One champion has no regular-season line.
    await page.setViewportSize({ width: 393, height: 852 });
    const names = await page.evaluate(() => {
      const [a, b] = w.ps.filter((p) => p.t === 'NYA');
      const c = w.ps.find((p) => p.t === w.me);
      const season = (year, manager, honors, series) =>
        JSON.stringify({ ...w.season, year, manager, honors, series, names: {} });
      b.s = 'X';
      b.t = 'RET';
      w = {
        ...w, year: 2000, phase: 'season', season: { ...w.season, year: 2000 },
        archive: {
          1996: season(1996, w.me),
          1997: season(1997, 'NYA', { NYA: { [a.id]: ['cy'] } }),
          1998: season(1998, w.me, { [w.me]: { [a.id]: ['cy', 'star'], [b.id]: ['glove'] },
            NYA: { [c.id]: ['cy'] } }),
          1999: season(1999, w.me, { [w.me]: { [a.id]: ['cy'], [b.id]: ['champion','wsMvp'] } },
            { winner: w.me, loser: 'NYA', losses: 2, players: [b.id, 987654321], mvp: b.id, name: b.name }),
        },
      };
      return [a.name, b.name, c.name];
    });
    await click('f-page-honors');
    await page.waitForSelector('.award-list');
    const winners = (type) => page.locator('.award-list [data-award="' + type + '"] button').allTextContents();
    assert.deepEqual(await winners('cy'), [names[0], names[0]]);
    assert.deepEqual(await winners('glove'), [names[1]]);
    assert.deepEqual(await winners('wsMvp'), [names[1]]);
    assert.deepEqual(await winners('champion'), [names[1]]);
    assert.match(await page.locator('.award-list').innerText(), /球員 #987654321/);
    assert.match(await page.locator('#orgview').innerText(), /1996 年未保存/);
    await click('f-awardType-cy');
    assert.equal(await page.locator('.award-row').count(), 2);
    await click('f-awardScope-managed');
    assert.equal((await winners('cy')).length, 3);
    await click('f-awardScope-all');
    assert.equal((await winners('cy')).length, 4);
    await click('f-page-records');
    await click('f-page-honors');
    assert.equal((await winners('cy')).length, 2);
    assert.equal((await winners('star')).length, 1);
    await width();
    console.log('PASS team award years, former clubs, retirees, series-only players, filters and deduplication');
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
