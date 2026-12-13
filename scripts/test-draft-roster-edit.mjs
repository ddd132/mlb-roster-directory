import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { exportRosterCard, importRosterCard, rosterCard, rosterHistory } from "../docs/draft/arena.js";
import { draftRound, newSave, pickRound } from "../docs/draft/draft.js";
import { createLeague } from "../docs/draft/expansion.js";
import { withFielding } from "../docs/draft/fielding.js";
import { leagueOptions } from "../docs/draft/league-schedule.js";
import { makePool } from "../docs/draft/model.js";
import { withRatings } from "../docs/draft/rating.js";
import { editedSeason, rosterRules } from "../docs/draft/roster-edit.js";

const data = name => readFileSync(new URL("../docs/data/" + name, import.meta.url));
const packed = name => JSON.parse(gunzipSync(data("draft-" + name + ".json.gz")));
const models = { ...packed("forecast"), minor: packed("expansion") };
const pool = withFielding(withRatings(makePool(JSON.parse(data("rosters.json")), packed("stats"), models.minor), models),
  packed("fielding"), models);
pool.key = "edit-test";
let save = { ...newSave(pool, "原陣容", "SWAP", 2026), expansion: leagueOptions() };
while (save.phase === "draft") {
  const round = draftRound(save, pool);
  save = pickRound(save, pool, round.number, round.recommendations.slice(0, round.limits.max).map(row => row.id));
}
const config = save.configs[0];
config.strategy = "bullpen";
config.platoon = { left: structuredClone(config.lineup), right: structuredClone(config.lineup) };
config.pitcherCallups = [config.closer];
const card = rosterCard(save);
const before = structuredClone({ save, card });
const rules = rosterRules(card, pool, save);
const { ids } = card;
const single = save.rounds.find(row => row.player.length === 1);
const doubles = save.rounds.filter(row => row.player.length === 2);
const free = row => pool.teams.find(team => team.id === row.team).players.find(id => !ids.includes(id));
const replace = (out, id) => ids.map(old => old === out ? id : old);
const edit = list => editedSeason(card, pool, save, list, "新版");
assert(rules.candidates(ids, single.player[0]).every(id => rules.clubs.get(id) === single.team));
assert(!rules.candidates(ids, doubles[0].player[0]).includes(free(doubles[1])));
assert.throws(() => edit(replace(single.player[0], free(doubles[0]))));
assert.throws(() => edit(replace(ids[0], ids[1])));
assert.throws(() => edit(replace(ids[0], -123)));
assert.throws(() => edit(ids));
assert.throws(() => edit(ids.slice(1)));
const next = edit(replace(doubles[0].player[0], free(single)));
assert.equal(next.phase, "lineup");
assert.notEqual(next.id, save.id);
assert.deepEqual(next.played, []);
assert.equal(next.configs[0].strategy, "bullpen");
assert.equal(next.rosters[0].filter(id => ids.includes(id)).length, 39);
assert.equal(rosterHistory([save, next], [card, rosterCard(next)]).groups.length, 2);
assert.equal(createLeague(next, pool).teams[0].opening.length, 26);
assert.deepEqual(importRosterCard(exportRosterCard(rosterCard(next)), pool).ids, next.rosters[0]);
for (const out of ids) {
  const candidates = rules.candidates(ids, out);
  for (const role of ["hitting", "pitching"]) {
    const id = candidates.find(id => pool.players[id].roles.includes(role));
    assert(id);
    const swapped = edit(replace(out, id));
    assert(!JSON.stringify(swapped.configs[0]).includes(String(out)));
  }
}
assert.deepEqual({ save, card }, before);
console.log("PASS 30-club quotas, invalid swaps, all 40 slots × 2 roles, original preserved, league opening, card round trip");

const nextCard = rosterCard(next);
const again = rosterRules(nextCard, pool, next);
const old = nextCard.ids[1];
const revised = editedSeason(nextCard, pool, next, nextCard.ids.map(id =>
  id === old ? again.candidates(nextCard.ids, old)[0] : id), "第三版");
assert(again.valid(revised.rosters[0]));
const active = createLeague(save, pool).teams[0];
const manual = structuredClone(card);
const pitchers = active.openingPitch.filter(id => ids.includes(id));
const hitters = ids.filter(id => !pitchers.includes(id) && pool.players[id].roles.includes("hitting")).slice(0, 26 - pitchers.length);
assert.equal(pitchers.length + hitters.length, 26);
manual.config.openingRoster = { pitchers, hitters };
const change = hitters[0];
const choices = rules.candidates(ids, change);
const bat = choices.find(id => pool.players[id].roles.includes("hitting"));
const arm = choices.find(id => !pool.players[id].roles.includes("hitting"));
const updated = editedSeason(manual, pool, save, replace(change, bat), "保留開季名單");
assert(updated.configs[0].openingRoster.hitters.includes(bat));
assert.deepEqual(updated.configs[0].openingRoster.pitchers, pitchers);
assert.equal(editedSeason(manual, pool, save, replace(change, arm), "自動開季名單").configs[0].openingRoster, undefined);
const arena = editedSeason(card, pool, { ...save, arena: { rival: nextCard } }, replace(change, bat), "擂台新版");
assert.deepEqual(arena.arena.rival, nextCard);
assert.equal(Object.keys(createLeague(arena, pool).teams).length, 32);
console.log("PASS repeated edit, manual opening roster, automatic fallback and 32-team arena");
