// Run with Playwright and Chromium (or WEBKIT=1 for WebKit). Optionally supply a large JSON fixture
// using DYNASTY_FIXTURE and a browser executable using CHROMIUM_PATH.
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
    const rows = () => page.evaluate(() => DynastyStore.list());
    const pick = async (rev) => {
      await page.click('[data-c="local-' + rev + '"]');
      await page.click('[data-c="localConfirm"]');
      await saved();
    };
    await page.goto(url);
    await ready();
    assert.equal((await rows()).length, 0);
    await page.evaluate(async () => {
      const world = O.start(d, 'OAK');
      delete world.teams.OAK.teamHallOfFame;
      delete world.teams.OAK.retiredNumbers;
      const previous = { team: 'OAK', rev: 'old', date: '1995-04-25', record: '0 勝 0 敗', at: 1 };
      const db = await new Promise((r) => {
        const q = indexedDB.open('mlb-dynasty-progress');
        q.onsuccess = () => r(q.result);
      });
      await new Promise((r) => {
        const tx = db.transaction(['careers', 'snapshots'], 'readwrite');
        tx.objectStore('careers').add({ ...previous, rev: 'missing', at: 2, previous }, 'missing');
        tx.objectStore('snapshots').add({ rev: 'old', json: JSON.stringify(world) }, 'old');
        tx.oncomplete = r;
      });
      db.close();
    });
    await page.reload();
    await page.waitForSelector('#recoverList');
    assert.equal(await page.isVisible('#saveNow'), false);
    assert.equal(await page.evaluate(() => w), null);
    assert.equal((await rows()).length, 1);
    await page.click('#recoverList');
    await page.click('[data-c="local-missing"]');
    await page.waitForSelector('#body h3');
    assert.match(await page.innerText('#body'), /找不到完整/);
    await pick('old');
    await ready();
    assert.deepEqual(await page.evaluate(() => [w.me, w.year, w.teams.OAK.teamHallOfFame]), ['OAK', 1995, []]);
    const [restored, broken] = await rows();
    assert.equal(broken.rev, 'missing');
    assert.equal(broken.previous.rev, 'old');
    console.log('PASS missing snapshot blocks default game, explicit backup restore retains both originals');
    await page.click('[data-c="day"]');
    await page.click('[data-c="yes"]');
    await saved();
    const [advanced] = await rows();
    assert.equal(advanced.previous.rev, restored.rev);
    assert.equal(await page.evaluate(() => w.day), 1);
    await page.reload();
    await ready();
    assert.deepEqual(await page.evaluate(() => [w.me, w.day]), ['OAK', 1]);
    await page.click('#saveNow');
    await saved();
    const [manual] = await rows();
    assert.equal(manual.previous.rev, restored.rev);
    assert.equal((await rows()).length, 2);
    console.log('PASS real +1 day, autosave, reload and manual save retain previous revision');
    await page.click('#new');
    await page.selectOption('#team', 'LAN');
    await page.click('[data-c="restart"]');
    await saved();
    await page.click('#restore');
    await pick(manual.rev);
    assert.deepEqual((await rows()).map((m) => m.rev).slice(0, 1), [manual.rev]);
    await page.reload();
    await ready();
    assert.deepEqual(await page.evaluate(() => [w.me, w.day]), ['OAK', 1]);
    console.log('PASS switching saves and reopening keep the same ID, date and club');
    const initial = await rows();
    await page.evaluate(async () => {
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        if (this.name === 'careers') throw new DOMException('no space', 'QuotaExceededError');
        return add.apply(this, args);
      };
      try {
        await Progress.save();
      } finally {
        IDBObjectStore.prototype.add = add;
      }
    });
    assert.match(await page.innerText('#progressText'), /空間不足/);
    assert.deepEqual(await rows(), initial);
    assert.equal(
      await page.evaluate(async () => (await DynastyStore.load((await DynastyStore.list())[0])).day),
      1,
    );
    await page.evaluate(async () => {
      const open = indexedDB.open,
        timer = window.setTimeout;
      indexedDB.open = () => ({});
      window.setTimeout = (fn, ms) => timer(fn, ms === 15000 ? 15 : ms);
      try {
        await Progress.save(false, true);
      } finally {
        indexedDB.open = open;
        window.setTimeout = timer;
      }
    });
    assert.match(await page.innerText('#progressText'), /逾時/);
    assert.equal(await page.isEnabled('#saveNow'), true);
    assert.deepEqual(await rows(), initial);
    await page.click('#saveNow');
    await saved();
    const current = await rows();
    assert.equal(current[0].previous.rev, manual.rev);
    assert.equal(
      await page.evaluate(async (m) => {
        try {
          await DynastyStore.write(w, m, false, { rev: 'stale' });
          return false;
        } catch (e) {
          return e.message.includes('分頁');
        }
      }, manual),
      true,
    );
    assert.deepEqual(await rows(), current);
    console.log('PASS quota rollback, stalled database timeout, retry and stale-tab conflict');
    await page.evaluate(async () => {
      const m = (await DynastyStore.list())[0];
      const db = await new Promise((r) => {
        const q = indexedDB.open('mlb-dynasty-progress');
        q.onsuccess = () => r(q.result);
      });
      await new Promise((r) => {
        const tx = db.transaction('snapshots', 'readwrite');
        tx.objectStore('snapshots').delete([m.rev, 0]);
        tx.oncomplete = r;
      });
      db.close();
    });
    await page.reload();
    await page.waitForSelector('#recoverList');
    assert.deepEqual(await rows(), current);
    await page.click('#recoverList');
    await page.locator('details summary').first().click();
    await pick(manual.rev);
    assert.deepEqual(await page.evaluate(() => [w.me, w.day]), ['OAK', 1]);
    console.log('PASS incomplete parts rejected without overwriting, compressed backup restored');
    await page.evaluate(async () => {
      const get = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (key) {
        return get.call(this, this.name === 'snapshots' ? 'unavailable' : key);
      };
      try {
        if ((await DynastyStore.load({ rev: 'old' })).me !== 'OAK') throw Error('cursor retry failed');
      } finally {
        IDBObjectStore.prototype.get = get;
      }
    });
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
    const downloadPath = await download.path();
    const count = (await rows()).length;
    await page.click('#restore');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-c="importSave"]')]);
    await chooser.setFiles(downloadPath);
    await page.click('[data-c="yes"]');
    await saved();
    assert.equal((await rows()).length, count + 1);
    assert.deepEqual(await page.evaluate(() => [w.me, w.day]), ['OAK', 1]);
    console.log('PASS cursor recovery, export and import as a separate career');
    if (process.env.DYNASTY_FIXTURE) {
      await page.route('**/fixture.json', (r) =>
        r.fulfill({ path: process.env.DYNASTY_FIXTURE, contentType: 'application/json' }),
      );
      const legacy = await page.evaluate(async () => {
        const json = await (await fetch('/fixture.json')).text(),
          a = JSON.parse(json);
        const db = await new Promise((r) => {
          const q = indexedDB.open('mlb-dynasty-progress');
          q.onsuccess = () => r(q.result);
        });
        const m = { team: a.me, rev: 'big', date: O.date(a.year, a.day), record: 'fixture', at: Date.now() };
        await new Promise((r, j) => {
          const tx = db.transaction(['careers', 'snapshots'], 'readwrite');
          tx.objectStore('careers').add(m, m.rev);
          tx.objectStore('snapshots').add({ rev: 'big', json }, 'big');
          tx.oncomplete = r;
          tx.onabort = () => j(tx.error);
        });
        db.close();
        return [a.me, a.year, a.day, a.ps.length, Object.keys(a.archive).length, json.length];
      });
      const facts = () => page.evaluate(() => [w.me, w.year, w.day, w.ps.length, Object.keys(w.archive).length]);
      await page.reload();
      await ready();
      assert.deepEqual(await facts(), legacy.slice(0, 5));
      const stats = await page.evaluate(async () => {
        const before = performance.now();
        await Progress.save(false, true);
        if (Progress.dirty) throw Error($('progressText').textContent);
        const ms = Math.round(performance.now() - before);
        const m = (await DynastyStore.list())[0],
          value = await DynastyStore.load(m);
        const equal =
          Object.keys(w).length === Object.keys(value).length &&
          Object.keys(w).every((k) => JSON.stringify(w[k]) === JSON.stringify(value[k]));
        const db = await new Promise((r) => {
          const q = indexedDB.open('mlb-dynasty-progress');
          q.onsuccess = () => r(q.result);
        });
        const parts = await new Promise((r) => {
          const q = db
            .transaction('snapshots')
            .objectStore('snapshots')
            .getAll(IDBKeyRange.bound([m.rev, 0], [m.rev, Infinity]));
          q.onsuccess = () => r(q.result);
        });
        db.close();
        return {
          ms,
          equal,
          bytes: parts.reduce((n, p) => n + p.length, 0),
          max: Math.max(...parts.map((p) => p.length)),
        };
      });
      assert(stats.equal && stats.max <= 524288);
      await page.reload();
      await ready();
      assert.deepEqual(await facts(), legacy.slice(0, 5));
      console.log('PASS large legacy save, all fields round trip and resume', legacy, stats);
    }
    // Use a clean browser context. Never exercise deletion against a user's profile.
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    const manager = await context.newPage();
    manager.on('pageerror', (e) => errors.push(e.message));
    manager.setDefaultTimeout(10000);
    const click = (action) => manager.click('[data-c="' + action + '"]');
    const list = () => manager.evaluate(() => DynastyStore.list());
    const opened = () => manager.waitForFunction(() => !$('dlg').open && !Progress.pending && !!w);
    const showList = async () => {
      await manager.click('#localList');
      await manager.waitForSelector('[data-c="newSave"]');
      assert(await manager.evaluate(() => $('dlg').scrollWidth <= $('dlg').clientWidth));
    };
    const keys = () => manager.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('mlb-dynasty-progress');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const result = await new Promise((resolve, reject) => {
        const req = db.transaction('snapshots').objectStore('snapshots').getAllKeys();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return result;
    });
    await manager.goto(url);
    await showList();
    await click('newSave');
    await manager.selectOption('#team', 'OAK');
    await manager.fill('#saveName', '  重建 <A>  ');
    await click('restart');
    await opened();
    const [first] = await list();
    assert.equal(first.name, '重建 <A>');
    assert.equal(first.team, 'OAK');
    await manager.click('#saveNow');
    await opened();
    const [old] = await list();
    assert.equal(old.previous.rev, first.rev);
    assert.equal(old.name, first.name);
    await manager.click('#new');
    await manager.evaluate(() => {
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        if (this.name !== 'careers') return add.apply(this, args);
        IDBObjectStore.prototype.add = add;
        throw new DOMException('test', 'QuotaExceededError');
      };
    });
    await click('restart');
    await manager.waitForFunction(() => $('error').textContent.includes('空間不足'));
    assert.deepEqual(await list(), [old]);
    assert.equal(await manager.evaluate(() => w.me), 'OAK');
    await click('restart');
    await opened();
    const [second, kept] = await list();
    assert.equal(second.team, 'OAK');
    assert.equal(second.name, '');
    assert.deepEqual(kept, old);
    console.log('PASS optional name survives save, quota failure preserves active game, independent same-team careers');

    await showList();
    assert.equal(await manager.locator('.deleteSave').count(), 2);
    const before = await keys();
    await click('deleteSave-' + old.rev);
    assert.match(await manager.innerText('#body'), /重建 <A>.*OAK/s);
    assert.match(await manager.innerText('#body'), /上一個進度/);
    await click('saveList');
    assert.deepEqual(await keys(), before);
    await click('deleteSave-' + old.rev);
    await manager.evaluate(() => {
      const del = IDBObjectStore.prototype.delete;
      IDBObjectStore.prototype.delete = function (...args) {
        if (this.name !== 'careers') return del.apply(this, args);
        IDBObjectStore.prototype.delete = del;
        throw Error('rollback');
      };
    });
    await click('deleteConfirm');
    await manager.waitForFunction(() => $('subject').textContent === '無法刪除存檔');
    assert.deepEqual(await keys(), before);
    assert.deepEqual(await list(), [second, old]);
    await click('saveList');
    await click('deleteSave-' + old.rev);
    await click('deleteConfirm');
    await manager.waitForSelector('.saveNotice');
    assert.deepEqual(await list(), [second]);
    assert.deepEqual(await keys(), before.filter((k) => (Array.isArray(k) ? k[0] : k) === second.rev));
    await manager.reload();
    await manager.waitForSelector('#saveNow');
    assert.deepEqual(await list(), [second]);
    console.log('PASS cancel / interrupted deletion rollback / remove only target + backup + chunks / reload');

    const other = await context.newPage();
    await other.goto(url);
    await other.waitForSelector('#saveNow');
    await showList();
    await click('deleteSave-' + second.rev);
    await other.evaluate(() => Progress.save(false, true));
    const [latest] = await list();
    assert.notEqual(latest.rev, second.rev);
    await click('deleteConfirm');
    await manager.waitForFunction(() => $('subject').textContent === '無法刪除存檔');
    assert.deepEqual(await list(), [latest]);
    await manager.reload();
    await showList();
    await click('deleteSave-' + latest.rev);
    assert.match(await manager.innerText('#body'), /正在使用/);
    await click('deleteConfirm');
    await manager.waitForSelector('.saveNotice');
    await manager.click('#close');
    await manager.waitForSelector('#recoverNew');
    assert.equal(await manager.evaluate(() => w), null);
    await other.evaluate(() => Progress.save(false, true));
    assert.equal(await other.evaluate(() => Progress.dirty), true);
    await other.close();
    assert.deepEqual(await keys(), []);
    assert.deepEqual(await list(), []);
    await manager.click('#recoverNew');
    await manager.selectOption('#team', 'LAN');
    await click('restart');
    await opened();
    assert.deepEqual((await list()).map((m) => m.team), ['LAN']);
    console.log('PASS stale delete rejected, last save removed, no resurrection from other tab, new start');
    await context.close();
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
