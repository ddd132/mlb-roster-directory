import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = new URL('../docs/dynasty/', import.meta.url).pathname;
const O = require(root + 'office.js');
const league = require(root + 'data/league.json');
global.Season = require(root + 'season.js');

const d = {
 ...league,
 players: league.counts.flatMap((_, i) => require(root + 'data/players-' + i + '.json'))
  .map(r => Array.isArray(r) ? Object.fromEntries(league.columns.map((k, i) => [k, r[i]])) : r)
};

const base = O.start(d);
const commit = (w, op, x = {}) => O.commit(w, d, { op, ...x });

// Helper to give a player deterministic scouting grade via their latent vector
function setSkill(p, val) {
 p.grade = val;
 for (const u of p.career.units) {
  u.mu = u.mu.map((x, i) => i < 4 ? val : x);
  u.v = u.v.map((x, i) => i < 4 ? val : x);
 }
}

// 1. Handpicked player (personal: draft / intl / tradedPick) with sv>=45 or AA beats low-grade non-handpicked AAA filler
{
 const w = structuredClone(base);
 const club = O.club(w);
 // Put every existing R/M batter on recall wait except our two test candidates
 for (const p of club) if (['R', 'M'].includes(p.s) && p.r === 'B') p.recall = 99;
 const candidates = club.filter(p => p.s === 'M' && p.r === 'B');
 const handpicked = candidates[0];
 const filler = candidates[1];
 handpicked.recall = 0; handpicked.pos = 'OF'; handpicked.level = 5; handpicked.age = 27; handpicked.sv = 120;
 handpicked.tradedPick = { team: w.me, year: w.year, day: 0, from: 'NYA' };
 setSkill(handpicked, 56);

 filler.recall = 0; filler.pos = 'OF'; filler.level = 6; filler.age = 21; filler.sv = 0;
 delete filler.entry; delete filler.tradedPick; delete filler.focusTeam;
 setSkill(filler, 38);

 // Injure an active batter so health() triggers mid-season fillMine()
 const hurt = club.find(p => p.s === 'A' && p.r === 'B' && p.pos !== 'C');
 w.season.usage[hurt.id] = { until: 30, ilType: 15 };
 O.health(w);

 assert.equal(handpicked.s, 'A', 'Handpicked player should be promoted over low-grade AAA filler');
 assert.equal(filler.s, 'M', 'Low-grade non-handpicked filler must stay in M and not be added to 40-man');
 console.log('PASS 1: Handpicked player (even sv>=45/age 27/AA) beats low-grade non-handpicked AAA filler');
}

// 2. Focus player (重點培養) beats non-focus players of similar/higher level
{
 const w = structuredClone(base);
 const club = O.club(w);
 for (const p of club) if (['R', 'M'].includes(p.s) && p.r === 'B') p.recall = 99;
 const [focusBat, regularBat] = club.filter(p => p.s === 'M' && p.r === 'B');
 focusBat.recall = 0; focusBat.pos = '1B'; focusBat.level = 4; focusBat.focusTeam = w.me; setSkill(focusBat, 52);
 regularBat.recall = 0; regularBat.pos = '1B'; regularBat.level = 6; delete regularBat.focusTeam; setSkill(regularBat, 55);

 const hurt = club.find(p => p.s === 'A' && p.r === 'B' && p.pos !== 'C');
 w.season.usage[hurt.id] = { until: 20, ilType: 10 };
 O.health(w);

 assert.equal(focusBat.s, 'A', 'Focus player should be called up first');
 assert.equal(regularBat.s, 'M');
 console.log('PASS 2: Focus player (重點培養) gets top callup priority');
}

// 3. Advancing calendar does NOT auto-pad empty 40-man slots behind the GM's back
{
 const w = commit(base, 'trim');
 assert.equal(O.info(w).n, 25);
 assert.equal(O.info(w).n40, 38);
 const after = commit(w, 'clock', { days: 5 });
 assert.equal(O.info(after).n40, 38, 'Calendar advance must not auto-stuff empty 40-man slots');
 console.log('PASS 3: Calendar advance keeps open 40-man slots free instead of auto-stuffing M players');
}

// 4. Mid-season auto-fill skips low-grade non-handpicked M players when active roster >= 24
{
 const w = commit(base, 'trim'); // 25 active, 38 on 40-man
 const club = O.club(w);
 // Put all R players on recall wait, and make all M players low-grade non-handpicked
 for (const p of club) {
  if (p.s === 'R') p.recall = 99;
  if (p.s === 'M') {
   delete p.entry; delete p.tradedPick; delete p.focusTeam;
   setSkill(p, 35);
  }
 }
 // Injure 1 active player -> 24 active left (>= 24 legal minimum)
 const hurt = club.find(p => p.s === 'A' && p.r === 'B' && p.pos !== 'C');
 w.season.usage[hurt.id] = { until: 25, ilType: 15 };
 O.health(w);
 assert.equal(O.info(w).n, 24, 'Should leave slot open at 24 instead of promoting a 35-grade random M player onto 40-man');
 assert.equal(O.info(w).n40, 38, 'Should not burn a 40-man spot on a low-grade non-handpicked M player');
 console.log('PASS 4: Mid-season auto-fill refuses to drag low-grade non-handpicked M players onto 40-man when >= 24 active');
}

// 5. Auto-demotion (trim) protects handpicked players ahead of non-handpicked players
{
 const w = structuredClone(base); // 28 active, trim goes down to 25
 const club = O.club(w);
 const optionable = club.filter(p => p.s === 'A' && !O.canDown(w, p) && p.pos !== 'C' && p.r === 'B');
 assert(optionable.length >= 2, 'Need at least two optionable batters');
 // Give one optionable batter a low grade but mark as handpicked; another non-handpicked with slightly higher grade
 const picked = optionable[0];
 picked.entry = { team: w.me, kind: 'draft', year: w.year, manual: true };
 setSkill(picked, 42);
 for (const other of optionable.slice(1)) {
  delete other.entry; delete other.tradedPick; delete other.focusTeam;
  setSkill(other, 45);
 }
 const trimmed = commit(w, 'trim');
 assert.equal(O.by(trimmed, picked.id).s, 'A', 'Handpicked player should be protected from trim before non-handpicked players');
 console.log('PASS 5: trim() protects handpicked players ahead of non-handpicked players');
}
