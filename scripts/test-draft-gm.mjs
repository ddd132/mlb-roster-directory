import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { draftRound, newSave, pickRound, validateLineup } from "../docs/draft/draft.js";
import { doubleThreshold, GM_QUOTAS } from "../docs/draft/gm.js";
import { withFielding } from "../docs/draft/fielding.js";
import { makePool } from "../docs/draft/model.js";
import { withRatings } from "../docs/draft/rating.js";

const read = path => readFileSync(new URL("../docs/data/" + path, import.meta.url));
const gzip = name => JSON.parse(gunzipSync(read(name + ".json.gz")));
const archive = gzip("draft-forecast");
archive.minor = gzip("draft-expansion");
const pool = withFielding(withRatings(makePool(JSON.parse(read("rosters.json")), gzip("draft-stats"), archive.minor), archive),
  gzip("draft-fielding"), archive);
assert.deepEqual([doubleThreshold(10, 8, 21), doubleThreshold(11, 8, 20), doubleThreshold(11, 9, 20),
  doubleThreshold(21, 5, 10), doubleThreshold(21, 6, 10)], [4.2, 3.5, 3, 2.8, 2.2]);

let forced = 0, reserve = 0, blocked = 0, rotations = 0, quotaMatches = 0;
const seeds = ["2026-TEST", ...Array.from({ length: 29 }, (_, index) => "GM-TEST-" + (index + 1))];
for (const seed of seeds) {
  let save = newSave(pool, "GM 測試", seed, 2026);
  while (save.phase === "draft") {
    const round = draftRound(save, pool);
    const own = round.recommendations.slice(0, round.limits.max).map(pick => pick.id);
    save = pickRound(save, pool, round.number, own);
    const { ai, gm: audit } = save.rounds.at(-1);
    assert.equal(round.first, (round.number - 1) % 2);
    assert.equal(ai[0].id, audit.candidates[0].id);
    if (round.first === 0) assert.ok(audit.candidates.every(pick => !own.includes(pick.id)));
    assert.equal(audit.candidates.length, 3);
    if (!audit.doubles) assert.equal(ai.length, 1);
    if (audit.doubles === audit.remaining) {
      assert.equal(ai.length, 2);
      forced++;
    } else if (ai.length === 2) {
      assert.ok(audit.doubles > audit.reserved);
      assert.ok(ai[1].score >= audit.threshold);
    }
    if (audit.reason.includes("保留")) reserve++;
    if (audit.candidates.some(pick => pick.blocked)) blocked++;
    for (const [index, pick] of ai.entries()) {
      assert.ok(!pick.blocked);
      const difference = (index ? audit.secondBpa : audit.firstBpa) - pick.bpaBase;
      assert.ok(difference < 1.5);
      if (round.number <= 24 && pick.role === "RP") assert.ok(pick.fip <= 3.10);
      const expected = pick.value * pick.m + Object.values(pick.synergy).reduce((n, value) => n + value, 0)
        - pick.risk.injury - pick.risk.cap;
      assert.equal(pick.score, expected);
    }
  }
  assert.equal(save.rounds.length, 30);
  assert.equal(save.rounds.filter(round => round.ai.length === 2).length, 10);
  assert.equal(new Set(save.rosters.flat()).size, 80);
  const totals = save.rounds.at(-1).gm.depth.totals;
  const meetsAll = Object.entries(GM_QUOTAS).every(([role, [min, max]]) => totals[role] >= min && totals[role] <= max);
  if (meetsAll) quotaMatches++;
  const config = save.configs[1];
  validateLineup(config, save.rosters[1], pool);
  const ordered = config.lineup.map(row => pool.players[row.id]?.bats);
  assert.ok(ordered.filter(hand => hand === "R").length <= 6 && ordered.filter(hand => hand === "L").length <= 6);
  const durable = save.rounds.flatMap(round => round.ai).filter(pick => pick.durable && config.rotation.includes(pick.id)).length;
  assert.ok(durable >= 2);
  rotations += durable;
  if (seed === "2026-TEST") {
    console.log("Reference roster:", totals);
  }
}
assert.ok(forced > 0 && reserve > 0 && blocked > 0);
console.log("Verified", seeds.length, "completed drafts,",
  forced, "forced doubles,", reserve, "quota reservations,", blocked, "scorecards with rejected candidates.");
console.log("Quota targets met in", quotaMatches, "drafts. Durable top-five starters:", rotations);
