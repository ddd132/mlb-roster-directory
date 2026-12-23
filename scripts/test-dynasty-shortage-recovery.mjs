import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as Season from '../docs/dynasty/season.js';

const source = f => fs.readFileSync(new URL('../docs/dynasty/' + f + '.js', import.meta.url), 'utf8');
const O = vm.runInNewContext(
 source('exchange') + '\n' + source('negotiations') + '\n' +
 source('office').replace('return {M,E,N,contract', 'return {registerForGame,priority,M,E,N,contract') + '\nOffice',
 {
  Season,
  DynastyMarket: {}, TeamHall: {}, Farm: {}, Amateur: { ranks: { rank: () => 0 } },
  Dynasty: {}, management: () => ({ report: (w, p) => ({ overall: p.grade }) })
 }
);
const D = { environment: () => [.22, .08, .03, .18], rates: () => [.22, .08, .03, .18] };

function makeWorld(opts = {}) {
 const { teams = ['OAK', 'TBA'], me = 'OAK', year = 2012, day = 65 } = opts;
 const w = { ps: [], me, day, year, seed: 77, teams: {}, log: [], phase: 'season' };
 for (const t of teams) {
  w.teams[t] = { name: t, dead: [], fees: 0, budget: t === 'TBA' ? 0 : 2e8, dev: 0, board: { team: {} } };
  const positions = ['C', '1B', '2B', 'SS', '3B', 'LF', 'CF', 'RF', 'DH', '1B', '2B', 'LF', 'RF', '1B',
   'SP', 'SP', 'SP', 'SP', 'SP', 'RP', 'RP', 'RP', 'RP', 'RP', 'RP'];
  positions.forEach((pos, i) => {
   const id = w.ps.length + 1;
   const isP = i >= 14;
   const v = [50, 50, 50, 50, pos === 'RP' ? 35 : 55, 50, 56];
   w.ps.push({
    id, name: t + '-' + pos + '-' + id, t, pos, r: isP ? 'P' : 'B',
    grade: 50, level: 6, s: 'A', age: 25, sv: 0, opts: 3, times: 0, pay: 5e5, years: 1,
    career: { units: [{ mu: v, v }] }
   });
  });
 }
 for (const t of Season.teams) w.teams[t] ??= { name: t, dead: [], fees: 0, budget: 1e8, dev: 0, board: { team: {} } };
 Season.init(w);
 return w;
}

const play = (w, pairs = [['OAK', 'TBA']]) =>
 Season.playDay(w, {}, D, 187, null, pairs, (...args) => O.registerForGame(w, () => {}, ...args));

// 1. AI team (TBA) with negative budget, ALL catchers injured, and no FA catchers -> game-only emergency catcher
{
 const w = makeWorld();
 const tbaC = w.ps.find(p => p.t === 'TBA' && p.pos === 'C');
 w.season.usage[tbaC.id] = { until: w.day + 15 };
 const before = JSON.stringify(w.ps);
 play(w);
 assert.equal(w.season.results.length, 1);
 const tbaField = Object.values(w.season.byTeam.TBA.stats).flatMap(s => Object.keys(s.field));
 assert(tbaField.includes('C'), 'TBA should field an emergency catcher');
 assert.equal(JSON.stringify(w.ps), before, 'Saved roster must not mutate for game-only emergency catcher');
 console.log('PASS 1: AI team with zero healthy catchers and no budget uses game-only emergency catcher');
}

// 2. AI team (TBA) with budget = 0 (c.free < 0) still signs a league-minimum FA catcher when available
{
 const w = makeWorld();
 const tbaC = w.ps.find(p => p.t === 'TBA' && p.pos === 'C');
 w.season.usage[tbaC.id] = { until: w.day + 15 };
 const faId = w.ps.length + 1;
 const v = [50, 50, 50, 50, 50, 50, 55];
 w.ps.push({
  id: faId, name: 'FA-Catcher', t: 'FA', pos: 'C', r: 'B',
  grade: 42, level: 6, s: 'F', age: 29, sv: 0, opts: 0, times: 0, pay: 0, years: 0,
  career: { units: [{ mu: v, v }] }
 });
 play(w);
 assert.equal(w.season.results.length, 1);
 const fa = w.ps.find(p => p.id === faId);
 assert.equal(fa.t, 'TBA', 'Budget-tight AI team should sign league-minimum FA catcher');
 assert.equal(fa.s, 'A');
 console.log('PASS 2: Budget-tight AI team signs league-minimum FA catcher when available');
}

// 3. User team (OAK) with zero organizational catchers -> game-only emergency catcher, no calendar freeze
{
 const w = makeWorld();
 const oakC = w.ps.find(p => p.t === 'OAK' && p.pos === 'C');
 w.season.usage[oakC.id] = { until: w.day + 10 };
 const before = JSON.stringify(w.ps);
 play(w);
 assert.equal(w.season.results.length, 1);
 const oakField = Object.values(w.season.byTeam.OAK.stats).flatMap(s => Object.keys(s.field));
 assert(oakField.includes('C'), 'User team should field an emergency catcher');
 assert.equal(JSON.stringify(w.ps), before, 'User roster must stay unchanged');
 console.log('PASS 3: User team with zero healthy catchers finishes regular-season game without freezing');
}

// 4. Missing infielder (SS) with only non-DH/non-? bench bats (all 1B/2B/LF/RF) -> out-of-position emergency defense
{
 const w = makeWorld();
 const oakSS = w.ps.find(p => p.t === 'OAK' && p.pos === 'SS');
 w.season.usage[oakSS.id] = { until: w.day + 12 };
 // Remove DH so only native non-SS bench bats remain
 const oakDH = w.ps.find(p => p.t === 'OAK' && p.pos === 'DH');
 oakDH.pos = '1B';
 const before = JSON.stringify(w.ps);
 play(w);
 assert.equal(w.season.results.length, 1);
 const oakField = Object.values(w.season.byTeam.OAK.stats).flatMap(s => Object.keys(s.field));
 assert(oakField.includes('SS'), 'Spare bench fielder should cover SS with game-only penalty');
 assert.equal(JSON.stringify(w.ps), before);
 console.log('PASS 4: Missing infielder covered by out-of-position bench bat in regular season');
}

// 5. User team (!plan) with all SP injured -> automatic Bullpen Day / Opener in regular season
{
 const w = makeWorld();
 for (const p of w.ps.filter(p => p.t === 'OAK' && p.pos === 'SP')) {
  w.season.usage[p.id] = { until: w.day + 20 };
 }
 const before = JSON.stringify(w.ps);
 play(w);
 assert.equal(w.season.results.length, 1);
 const oakPitchers = w.ps.filter(p => p.t === 'OAK' && p.pos === 'RP' && w.season.byTeam.OAK.stats[p.id]?.pitch.GS > 0);
 assert.equal(oakPitchers.length, 1, 'An active reliever should open the game on a bullpen day');
 assert.equal(JSON.stringify(w.ps), before, 'Reliever saved role must stay RP');
 console.log('PASS 5: User team with all SP injured runs automatic Bullpen Day without freezing');
}

// 6. All pitchers fatigued / short rest -> emergencyStarter fallback completes game without freezing
{
 const w = makeWorld();
 for (const p of w.ps.filter(p => p.t === 'OAK' && p.r === 'P')) {
  if (p.pos === 'SP') {
   w.season.usage[p.id] = { seasonStarts: 12, outs: 180, lastStart: w.day - 1 };
  } else {
   w.season.usage[p.id] = { outs: 60, reliefOuts: 60, pitches: [[w.day - 1, 35], [w.day - 2, 20]] };
  }
 }
 const before = JSON.stringify(w.ps);
 play(w);
 assert.equal(w.season.results.length, 1);
 assert.equal(JSON.stringify(w.ps), before);
 console.log('PASS 6: Fully fatigued pitching staff falls back to emergency starter without freezing');
}

// 7. Zero healthy pitchers on active roster and no R/M/FA arms -> spare bench bats pitch game-only
{
 const w = makeWorld();
 for (const p of w.ps.filter(p => p.t === 'OAK' && p.r === 'P')) {
  w.season.usage[p.id] = { until: w.day + 25 };
 }
 const before = JSON.stringify(w.ps);
 play(w);
 assert.equal(w.season.results.length, 1);
 const emergencyPitchers = w.ps.filter(p => p.t === 'OAK' && p.r === 'B' && w.season.byTeam.OAK.stats[p.id]?.pitch.G > 0);
 assert(emergencyPitchers.length >= 1, 'Spare bench bat should cover pitching when zero healthy arms remain');
 assert.equal(JSON.stringify(w.ps), before, 'Bench bat saved role must remain B');
 console.log('PASS 7: Zero healthy pitchers falls back to spare bench bats without mutating roster');
}

// 8. Budget-tight AI team with all SP injured signs a league-minimum FA SP (ignoring FA RP)
{
 const w = makeWorld();
 for (const p of w.ps.filter(p => p.t === 'TBA' && p.pos === 'SP')) {
  w.season.usage[p.id] = { until: w.day + 20 };
 }
 const vRP = [50, 50, 50, 50, 35, 50, 55];
 const vSP = [50, 50, 50, 50, 58, 50, 55];
 const faRpId = w.ps.length + 1;
 const faSpId = w.ps.length + 2;
 w.ps.push(
  { id: faRpId, name: 'FA-Reliever', t: 'FA', pos: 'RP', r: 'P', grade: 40, level: 6, s: 'F', age: 29, sv: 0, opts: 0, times: 0, pay: 0, years: 0, career: { units: [{ mu: vRP, v: vRP }] } },
  { id: faSpId, name: 'FA-Starter', t: 'FA', pos: 'SP', r: 'P', grade: 42, level: 6, s: 'F', age: 29, sv: 0, opts: 0, times: 0, pay: 0, years: 0, career: { units: [{ mu: vSP, v: vSP }] } }
 );
 play(w);
 assert.equal(w.season.results.length, 1);
 assert.equal(w.ps.find(p => p.id === faSpId).t, 'TBA', 'AI should sign the FA starter');
 assert.equal(w.ps.find(p => p.id === faRpId).t, 'FA', 'AI should not sign an FA reliever when looking for a starter');
 console.log('PASS 8: Budget-tight AI signs league-minimum FA starter and skips mismatched FA reliever');
}
