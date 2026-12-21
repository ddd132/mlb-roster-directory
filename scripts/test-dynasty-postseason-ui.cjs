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
    await click('z-nav-arms');
    await page.waitForSelector('#returnMode');
    await shot('arms');
    const primary = async (key) => page.locator('#primary' + key).inputValue();
    const cl = await primary('CL'),
      su = await primary('SU');
    assert(+cl && +su && cl !== su);
    assert.equal(await page.locator('#primaryCL option[value="' + su + '"]').count(), 0);
    assert.equal(
      (await page.locator('[data-rank]').count()) + 2,
      await page.evaluate(() => O.club(w).filter((p) => p.r === 'P' && O.forty(p)).length),
    );
    const other = await page
      .locator('#primaryCL option')
      .evaluateAll((rows) => rows.find((r) => +r.value && !r.selected).value);
    await page.selectOption('#primaryCL', other);
    assert.equal(await primary('SU'), su);
    const first = await page.locator('[data-rank]').first().getAttribute('data-rank');
    await page.locator('[data-rank]').first().selectOption('2');
    assert.equal(await page.locator('[data-rank]').nth(1).getAttribute('data-rank'), first);
    await move('gm-save');
    assert(await page.evaluate(() => w.teams[w.me].arms.order.length > 10));
    await page.reload();
    await ready();
    await click('z-nav-arms');
    assert.equal(await primary('CL'), other);
    assert.equal(await primary('SU'), su);
    assert.equal(await page.locator('[data-rank]').nth(1).getAttribute('data-rank'), first);
    await move('gm-reset');
    await click('z-nav-october');
    await page.waitForSelector('#poYear');
    await page.evaluate(() => {
      // A test standings fixture with one real regular-season date left to simulate.
      w.day = 159;
      w.recruit.draftDone = w.recruit.intlDone = true;
      for (const [i, t] of Season.teams.entries()) {
        const r = w.season.byTeam[t];
        r.w = t === w.me ? 100 : 55 + i;
        r.l = 143 - r.w;
      }
      render();
    });
    await move('end');
    assert.equal(await page.evaluate(() => w.phase), 'postseason');
    await shot('opening');
    const id = await page.locator('#poStarter option').last().getAttribute('value');
    assert(+id);
    await page.selectOption('#poStarter', id);
    await move('po-day');
    assert(
      await page.evaluate((id) => {
        const g = w.season.post.results.find((g) => g.pair.includes(w.me));
        return g.box[g.pair.indexOf(w.me)].some((line) => line[0] === +id && line[1] === 1 && line[3] === 1);
      }, id),
    );
    await page.reload();
    await ready();
    await page.waitForSelector('#poStarter');
    assert.equal(await page.evaluate(() => w.season.post.results.length), 4);
    await shot('first');
    await click('gm-roster');
    await page.waitForSelector('#count33');
    await move('gm-confirm');
    await click('gm-start');
    await page.waitForSelector('#call33');
    await saved();
    await shot('live');
    await click('gm-pa');
    await page.waitForFunction(() => w.season.post.live.i === 1);
    await saved();
    await page.reload();
    await ready();
    await page.waitForSelector('#call33');
    await move('gm-finish');
    assert.equal(await page.evaluate(() => w.season.post.results.length), 8);
    await page.locator('.poGames button').first().click();
    assert((await page.locator('#dlg table').count()) === 5);
    await page.click('#close');
    await click('po-tab-stats');
    await click('s-view-pitch');
    await click('s-sort-SO');
    assert((await page.locator('.grid6 tbody tr').count()) > 0);
    await shot('pitch');
    await click('po-tab-seeds');
    assert.equal(await page.locator('.poTeam').count(), 8);
    await click('po-tab-division');
    await move('po-round');
    assert.equal(await page.evaluate(() => w.season.post.rounds.at(-1).key), 'CS');
    await move('po-all');
    const champion = await page.evaluate(() => w.season.series.winner);
    assert(champion);
    await shot('final');
    await page.setViewportSize({ width: 1250, height: 900 });
    await shot('desktop');
    await move('po-offseason');
    assert.equal(await page.evaluate(() => w.phase), 'winter');
    assert.equal(await page.evaluate(() => w.season.series.winner), champion);
    await click('z-nav-october');
    assert.equal(await page.locator('.poCard').count(), 7);
    await click('po-tab-records');
    assert(await page.locator('#orgview').getByText('全聯盟生涯紀錄').count());
    await page.evaluate(() => {
      w = O.start(d, 'LAN');
      w.year = w.season.year = w.recruit.year = 2000;
      w.day = 187;
      w.phase = 'winter';
      w = O.migrate(w, true, d.model);
      view = 'roster';
      render();
    });
    await click('tabJ');
    await page.locator('#q').fill('鈴木一朗');
    await page.waitForSelector('tr[data-id="400085"]');
    await page.locator('tr[data-id="400085"]').click();
    await page.waitForSelector('#amount');
    await page.click('#close');
    await page.evaluate(() => {
      w = O.start(d, 'OAK');
      view = 'roster';
      tab = 'A';
      render();
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.locator('#guide [data-c="z-nav-field"]').click();
    const slot = k => page.locator('[data-field="' + k + '"]');
    assert.equal(await page.locator('[data-field]').count(), 9);
    for (const k of ['C', 'CF', 'SS', '3B', '2B'])
      assert.equal(await slot(k).locator('option[value="118743"]').count(), 0);
    await slot('1B').selectOption('118743');
    await slot('RF').selectOption('118743');
    assert.equal(await slot('1B').inputValue(), '');
    const nine = {C:115725,'1B':110119,'2B':114654,'3B':111515,SS:111234,LF:118743,CF:114545,RF:115749,DH:122722};
    for (const [k,id] of Object.entries(nine)) await slot(k).selectOption(String(id));
    assert.match(await page.locator('#fieldCount').innerText(), /9 \/ 9/);
    await shot('opening-nine');
    await move('gm-fieldSave');
    await page.reload();
    await ready();
    await click('z-nav-field');
    for (const [k,id] of Object.entries(nine)) assert.equal(await slot(k).inputValue(),String(id));
    await move('day');
    const starters = await page.evaluate(() => {
      const g = w.season.results.find(g => g.pair.includes(w.me));
      return Object.fromEntries(g.starters[g.pair.indexOf(w.me)].map(([id,pos])=>[pos,id]));
    });
    assert.deepEqual(starters,nine);
    await click('z-nav-stand');
    await click('s-view-schedule');
    await page.locator('[data-c^="s-box-"]').first().click();
    assert.match(await page.locator('#body').innerText(),/先發打線與守位/);
    assert.match(await page.locator('#body').innerText(),/Mark McGwire/);
    await page.click('#close');
    await page.setViewportSize({width:1280,height:900});
    await click('z-nav-field');
    await shot('starters-desktop');
    await move('gm-fieldReset');
    assert.equal(await slot('LF').inputValue(),'');
    console.log('PASS opening nine, mobile selections, reload, simulation worker, box score, desktop reset');
    await page.setViewportSize({width:375,height:812});
    await page.evaluate(()=>{
      w=O.start(d,'OAK');
      for (const [old,id,name] of [[110119,115732,'Todd Helton'],[118743,405395,'Albert Pujols']]) {
        const q=O.by(w,old);
        q.id=q.career.pid=id;q.name=name;q.pos='1B';
      }
      w=O.commit(w,d,{op:'fieldPlan',positions:{115732:'1B',405395:'LF',111234:'SS'}});
      w.season.usage[115732]={ilType:10,until:2};
      O.health(w);
      render();
    });
    assert.equal(await slot('1B').inputValue(),'115732');
    await click('gm-fieldNow');
    const board=page.locator('#matchups37');
    assert.equal(await board.locator('strong').count(),9);
    assert.match(await board.innerText(),/傷停補位/);
    await shot('auto-coverage');
    const replace=k=>page.locator('[data-current="'+k+'"]');
    await replace('1B').selectOption('405395');
    await replace('LF').selectOption('122218');
    await move('gm-currentSave');
    await shot('current-coverage');
    assert.equal(await page.evaluate(()=>w.teams.OAK.fieldPlan[405395]),'LF');
    await page.reload();await ready();
    await click('z-nav-field');await click('gm-fieldNow');
    assert.equal(await replace('1B').inputValue(),'405395');
    await move('day');
    const lastLine=()=>page.evaluate(()=>{
      const g=w.season.results.filter(g=>g.pair.includes(w.me)).at(-1);
      return Object.fromEntries(g.starters[g.pair.indexOf(w.me)].map(([id,k])=>[k,id]));
    });
    assert.equal((await lastLine())['1B'],405395);
    assert.equal((await lastLine()).LF,122218);
    await move('day');
    assert.equal(await replace('1B').inputValue(),'');
    assert.equal(await page.evaluate(()=>O.by(w,115732).s),'A');
    await move('day');
    assert.equal((await lastLine())['1B'],115732);
    assert.equal((await lastLine()).LF,405395);
    await move('gm-fieldCoach');
    assert(await page.evaluate(()=>w.teams.OAK.fieldChanges.auto));
    await move('gm-fieldRestore');
    assert.equal(await page.evaluate(()=>Season.fieldState(w).positions[115732]),'1B');
    await page.setViewportSize({width:1280,height:900});
    await shot('healthy-return');
    console.log('PASS current lineup, two linked overrides, worker recovery, coach toggle, restore');
    assert.deepEqual(errors, []);
    console.log(
      'PASS mobile & desktop: clock worker, starting pitcher, reload, box scores, stats, rounds, champion, offseason',
    );
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
