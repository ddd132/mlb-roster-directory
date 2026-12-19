// Run with Playwright. Set WEBKIT=1 to use WebKit.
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
    await page.goto(url);
    await ready();
    page.setDefaultTimeout(7000);
    await page.click('[data-c="z-nav-hall"]');
    const ids = await page.evaluate(() => {
      const b = w.teams[w.me],
        players = w.ps.filter((p) => p.s === 'M').slice(0, 3);
      b.hofBook = { years: [], players: {}, other: {} };
      players.forEach((p, i) => {
        p.s = 'X';
        p.t = 'RET';
        p.name = ['Ana', 'Zed', 'Bob'][i];
        b.hofBook.players[p.id] = [
          [1, 2],
          [4, 6],
          [7, 1],
        ][i].map((WAR, j) => ({
          year: 1993 + j,
          WAR,
          awards: [],
          bat: {},
          field: {},
          pitch: {},
          jerseyNumber: i + 2,
        }));
      });
      b.hofPending = players.map((p) => p.id);
      HallUI.command('pending');
      return b.hofPending;
    });
    assert.deepEqual(await page.locator('.hCandidate b').allTextContents(), ['Zed', 'Bob', 'Ana']);
    await page.click('#close');
    await page.click('[data-c="hof-manual"]');
    assert.deepEqual(
      await page
        .locator('#hPlayer option')
        .allTextContents()
        .then((a) => a.map((x) => x.split(' · ')[0])),
      ['10.0 WAR', '8.0 WAR', '3.0 WAR', '＋ 自創球員'],
    );
    await page.click('#close');
    await page.evaluate(() => HallUI.command('pending'));
    await page.locator('.hRet').first().check();
    await page.click('[data-c="hof-decide"]');
    await saved();
    await page.selectOption('#hSort', 'low');
    assert.equal(await page.locator('#hGrid strong').last().textContent(), 'Zed');
    await page.locator('#hGrid .hCard').last().click();
    assert(await page.evaluate(() => $('dlg').scrollWidth <= $('dlg').clientWidth + 1));
    await page.click('.hRemove');
    assert.match(await page.innerText('#body'), /背號 #3/);
    await page.click('#body [data-c="hof-open-0"]');
    assert.equal(await page.evaluate(() => w.teams[w.me].teamHallOfFame.length), 3);
    await page.click('.hRemove');
    await page.click('.hRemove');
    await saved();
    await page.reload();
    await ready();
    await page.click('[data-c="z-nav-hall"]');
    assert.deepEqual(await page.locator('#hGrid strong').allTextContents(), ['Bob', 'Ana']);
    assert.deepEqual(await page.evaluate(() => w.teams[w.me].retiredNumbers), []);
    await page.click('[data-c="hof-manual"]');
    assert.equal(await page.inputValue('#hPlayer'), String(ids[1]));
    console.log('PASS both WAR lists, selection, mobile layout, cancel, removal, reload and re-nomination');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => server.close());
