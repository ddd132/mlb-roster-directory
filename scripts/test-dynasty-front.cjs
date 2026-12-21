'use strict';
const assert = require('node:assert/strict');
const dir = '../docs/dynasty/',
  O = require(dir + 'office'),
  H = require(dir + 'hall'),
  museum = require(dir + 'museum'),
  A = require(dir + 'amateur');
global.Season = require(dir + 'season.js');
const d = require(dir + 'data/league.json');
d.players = d.counts.flatMap((_, i) =>
  require(dir + 'data/players-' + i + '.json').map((row) =>
    Array.isArray(row) ? Object.fromEntries(d.columns.map((k, i) => [k, row[i]])) : row,
  ),
);
d.classes = require(dir + 'data/class-1995.json');
d.intake = require(dir + 'data/intake-1995.json');
const commit = (w, op, x = {}) => O.commit(w, d, { op, ...x });
const w0 = O.start(d);
delete w0.exchange;
let w = O.migrate(w0);
assert.deepEqual(w.exchange.trades, []);
assert.equal(w0.exchange, undefined);
w = commit(w, 'trim');
const p = O.club(w)
    .filter((p) => O.live(p))
    .sort((a, b) => b.grade - a.grade)[0],
  id = p.id;
const first = O.E.traits(w, p);
const locked = commit(w, 'listing', { mode: 'lock', id });
assert.throws(() => O.E.shop(locked, O.by(locked, id)), /非賣品/);
assert.equal(p.listing, undefined);
w = commit(w, 'listing', { mode: 'block', id });
w = commit(w, 'clock', { days: 7 });
assert.deepEqual(O.E.traits(w, O.by(w, id)), first);
assert.ok(
  w.exchange.trades.some((x) => x.a !== w.me && x.b !== w.me),
  'AI trade',
);
assert.ok(w.exchange.offers.length, 'incoming offer');
const offer = w.exchange.offers[0];
assert.ok(O.deal(w, offer.give, offer.get).yes);
assert.equal(commit(w, 'decline', { key: offer.key }).exchange.offers.length, w.exchange.offers.length - 1);
const traded = commit(w, 'trade', offer);
assert.equal(O.by(traded, offer.give[0]).t, offer.team);
assert(!traded.exchange.offers.some((o) => o.key === offer.key));
assert.throws(() => commit(traded, 'trade', offer));
const quotes = O.E.shop(w, O.by(w, id));
assert.ok(quotes.length);
const z = quotes.find((o) => O.deal(w, o.give, o.get, { retain: 25 }).yes);
assert(z);
const a = commit(w, 'trade', { ...z, retain: 25 });
const trade = a.exchange.trades.at(-1);
assert.equal(trade.cash, Math.round(p.pay / 4));
assert.equal(a.teams[w.me].dead[0] + a.teams[z.team].dead[0], 0);
const m = museum(a, H);
m.add(a.season);
assert.equal(m.result(trade, w.me).own.war, 0);
assert.equal(m.result(trade, w.me).other.war, 0);
const again = commit(a, 'clock', { days: 7 });
const after = museum(again, H);
after.add(again.season);
const result = after.result(again.exchange.trades.at(-1), w.me);
assert.ok(result.other.years > 0);
const departed = O.by(again, id);
departed.t = 'FA';
departed.s = 'F';
O.E.track(again);
assert.equal(again.exchange.trades.at(-1).right[0].end, w.year);
assert.ok(Number.isFinite(result.other.war));
console.log(
  'PASS legacy, traits, AI trades, lock, shop',
  quotes.length,
  'offers, revalidation, retained salary and stint WAR',
  result.other.war,
);
const sample = O.by(w, id);
sample.s = 'R';
sample.level = 6;
sample.grade = 62;
sample.age = 25;
const outOfFavor = structuredClone(w);
outOfFavor.day = 90;
delete outOfFavor.season.byTeam[w.me].stats[id];
assert.ok(O.E.mood(outOfFavor, O.by(outOfFavor, id)).value < O.E.mood(w, sample).value);
assert.notEqual(O.E.coach(outOfFavor, O.by(outOfFavor, id)), O.E.coach(w, sample));
w = commit(O.migrate(w0), 'trim');
const fa = w.ps
  .filter((q) => q.s === 'F' && q.opts > 0 && q.sv < 860 && q.grade >= 46)
  .sort((x, y) => y.grade - x.grade)[0];
w.teams[w.me].budget *= 3;
const bid = {
  id: fa.id,
  years: 3,
  kind: 'player',
  ntc: true,
  defer: true,
  pay: Math.max(200000, 2 * O.N.quote(w, fa, 3, 'player', true, true)),
};
const pending = commit(w, 'bid', bid);
assert.equal(O.by(pending, fa.id).t, 'FA');
assert.equal(commit(pending, 'retract', bid).exchange.bids.length, 0);
const reply = commit(O.migrate(pending), 'round');
assert.equal(reply.exchange.bids[0].round, 1);
const signed = commit(reply, 'round'),
  q = O.by(signed, fa.id);
assert.equal(q.t, w.me);
assert.equal(q.terms.ntc, true);
assert.equal(q.pay, bid.pay * 0.8);
assert.equal(signed.teams[w.me].dead[3], bid.pay * 0.6);
assert.throws(() => O.deal(signed, [q.id], z.get), /不可交易/);
const rivals = reply.exchange.bids[0].others;
assert(rivals.length);
const low = commit(reply, 'bid', { ...bid, pay: Math.ceil(0.81 * reply.exchange.bids[0].ask) });
const lost = commit(low, 'round');
assert.notEqual(O.by(lost, fa.id).t, w.me);
console.log('PASS mood, delayed bidding, rival win, withdrawal, NT clause and deferrals');
const winter = structuredClone(w);
winter.phase = 'winter';
winter.year = winter.season.year = winter.recruit.year = 2019;
const star = O.by(winter, fa.id);
Object.assign(star, { grade: 80, former: w.me, qoYear: 2019, sv: 1200 });
const rejected = commit(winter, 'qo', { id: fa.id });
assert.equal(O.by(rejected, fa.id).qo, 2019);
Object.assign(O.by(rejected, fa.id), { t: 'NYA', s: 'R' });
O.N.compensate(rejected);
assert.deepEqual(rejected.exchange.picks, [w.me]);
const draft = structuredClone(w);
draft.day = draft.recruit.draftDay;
draft.recruit.comp = [w.me];
const picked = commit(draft, 'amateur', { action: { market: 'draft', op: 'auto' } });
assert.equal(O.by(picked, picked.recruit.picks[28]).entry.team, w.me);
assert.equal(picked.recruit.picks.length, 561);
console.log('PASS qualifying offer, actual compensation selection and regular draft order');
const optionWorld = structuredClone(winter);
const opt = O.by(optionWorld, id);
Object.assign(opt, {
  sv: 1300,
  years: 2,
  terms: { kind: 'team', start: 2018, years: 3, pay: 800000, issuer: w.me, later: 0 },
});
O.N.options(optionWorld, opt);
assert(opt.optionDue);
assert.equal(O.by(commit(optionWorld, 'option', { id, keep: false }), id).t, 'FA');
assert.equal(O.by(commit(optionWorld, 'option', { id, keep: true }), id).t, w.me);
for (const kind of ['player', 'exit']) {
  const temp = structuredClone(optionWorld),
    p = O.by(temp, id);
  p.terms.kind = kind;
  p.terms.pay = 109000;
  p.grade = 80;
  O.N.options(temp, p);
  assert.equal(p.t, 'FA');
}
console.log('PASS team option, player option, opt-out');
const empty = structuredClone(a);
empty.year = 1996;
empty.archive[1995] = JSON.stringify(a.season);
Season.init(empty);
const old = museum(empty, H);
old.add(JSON.parse(empty.archive[1995]));
old.add(empty.season);
assert.equal(old.teams[w.me].w, a.season.byTeam[w.me].w);
assert.ok(old.lines.length > 0);
for (const row of old.totals.values()) assert.ok(Number.isFinite(row.war));
console.log('PASS archived season, live season, team and league totals');
