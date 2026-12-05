import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fetchLiveRoster, readLastRoster, rememberRoster } from "../docs/mlb.js";
import { validateSnapshot } from "../docs/draft/model.js";

const file = new URL("../docs/data/rosters.json", import.meta.url);
const snapshot = JSON.parse(readFileSync(file));
const stored = new Map();
globalThis.localStorage = { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) };

const teams = new Map(snapshot.teams.map(team => [team.id, [...team.players, ...(team.exemptPlayers ?? [])].map(player => ({
  person: { id: player.id, fullName: player.name }, position: { abbreviation: player.position },
  status: player.status, jerseyNumber: player.jersey, parentTeamId: team.id,
}))]));
const marlins = teams.get(146);
while (marlins.filter(row => row.status.code === "A").length < 41) {
  const id = 90_000_000 + marlins.length;
  marlins.push({ person: { id, fullName: "Roster Count Fixture " + id }, status: { code: "A", description: "Active" }, parentTeamId: 146 });
}
const outside = 90_000_100;
marlins.push({ person: { id: outside, fullName: "Roster Exception Fixture" },
  status: { code: "D60", description: "60-day injured list" }, parentTeamId: 146 });

const checked = new Set();
let failTeam = false;
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  assert.equal(url.origin, "https://statsapi.mlb.com");
  if (url.pathname === "/api/v1/people") return Response.json({ people: [] });
  assert.equal(options.cache, "no-store");
  assert.equal(url.searchParams.get("rosterType"), "40Man");
  assert.match(url.searchParams.get("date"), /^\d{4}-\d{2}-\d{2}$/);
  const teamId = Number(url.pathname.split("/").at(-2));
  assert.ok(teams.has(teamId));
  if (failTeam && teamId === 146) return Response.json({ teamId, rosterType: "40Man", roster: [] });
  checked.add(teamId);
  return Response.json({ teamId, rosterType: "40Man", roster: teams.get(teamId) });
};

const latest = validateSnapshot(await fetchLiveRoster(snapshot));
assert.equal(checked.size, 30);
const miami = latest.teams.find(team => team.id === 146);
assert.deepEqual(miami.players.map(player => player.id), marlins.filter(row => row.status.code !== "D60").map(row => row.person.id));
assert.ok(miami.players.length >= 41);
assert.equal(miami.exemptPlayers.at(-1).id, outside);
assert.equal(miami.apiRosterCount, marlins.length);
assert.equal(latest.teams.find(team => team.id === 135).players.find(player => player.id === 650633).name, "Michael King");
rememberRoster(latest);
const earlier = { ...snapshot, capturedAt: new Date(Date.parse(latest.capturedAt) - 60_000).toISOString() };
const cached = validateSnapshot(readLastRoster(earlier));
assert.equal(cached.playerCount, latest.playerCount);
assert.deepEqual(cached.teams.find(team => team.id === 146).exemptPlayers.map(player => player.id), miami.exemptPlayers.map(player => player.id));
failTeam = true;
await assert.rejects(() => fetchLiveRoster(snapshot), /Invalid MLB roster size/);

console.log("Verified 30 API clubs, roster overflow, optional bio fields, 60-day IL and King",
  latest.teams.find(team => team.id === 135).apiRosterCount);
