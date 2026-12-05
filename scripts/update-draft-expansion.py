#!/usr/bin/env python3
"""Freeze affiliated Minor League performance and MLB ballpark factors."""

import gzip
import json
import re
import runpy
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


DATA = Path(__file__).resolve().parents[1] / "docs" / "data"
YEARS = (2024, 2025, 2026)
LEVELS = (11, 12, 13, 14)
STATS = "https://statsapi.mlb.com/api/v1/stats"
PARKS = "https://baseballsavant.mlb.com/leaderboard/statcast-park-factors"
POSITION_BOARDS = ("C", "1B", "2B", "3B", "SS", "OF", "LHP", "RHP")
KEYS = ("plateAppearances", "atBats", "hits", "doubles", "triples", "homeRuns", "baseOnBalls", "intentionalWalks",
        "strikeOuts", "hitByPitch", "hitBatsmen", "sacFlies", "sacBunts", "stolenBases", "caughtStealing",
        "battersFaced", "outs", "gamesStarted", "gamesPitched", "groundOuts", "airOuts", "earnedRuns")


def request(url, **params):
    req = Request(f"{url}?{urlencode(params)}", headers={"User-Agent": "MLB Roster Directory"})
    with urlopen(req, timeout=45) as reply:
        return reply.read()


def level_stats(year, level, role):
    payload = json.loads(request(STATS, stats="season", group=role, season=year, sportIds=level,
                                 playerPool="all", gameType="R", limit=5000, hydrate="person"))
    block = payload["stats"][0]
    rows = block["splits"]
    if len(rows) != block["totalSplits"] or not rows or len({row["player"]["id"] for row in rows}) != len(rows):
        raise ValueError(f"Missing or duplicate Minor League rows: {year} {level} {role}")
    return rows


def park_factors(teams):
    venues = {}
    for span in (3, 1):
        page = request(PARKS, type="year", year=YEARS[-1], stat="index_runs", rolling=span).decode()
        rows = json.loads(re.search(r"var data = (\[.*?\]);", page).group(1))
        for row in sorted(rows, key=lambda item: -int(item["n_pa"])):
            if not row.get("main_team_id") or row.get("index_runs") is None:
                continue
            team = int(row["main_team_id"])
            if team in teams and team not in venues:
                venues[team] = {"name": row["venue_name"], "runs": int(row["index_runs"]),
                                "hr": int(row["index_hr"]), "hits": int(row["index_hits"]),
                                "period": row["year_range"]}
    if len(venues) != 30:
        raise ValueError(f"Missing ballparks for {sorted(teams - set(venues))}")
    return venues


def callup_prospects(board, positional, minor_rosters):
    prospects = {}
    for team_board in board["byTeam"].values():
        for row in team_board["players"]:
            prospects[row["id"]] = {**row, "teamRank": row["rank"]}
    for row in board["top100"]["players"]:
        player = prospects.setdefault(row["id"], dict(row))
        player["overall"] = row["rank"]
    for position, rankings in positional.items():
        for row in rankings["players"]:
            player = prospects.setdefault(row["id"], dict(row))
            player.setdefault("positionRanks", {})[position] = row["rank"]
    field_positions = {"C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"}
    for affiliate in reversed(minor_rosters):
        for card in affiliate["players"]:
            player = prospects.get(card["id"])
            if player is None or affiliate["orgId"] != player["orgId"]:
                continue
            if card["position"] in field_positions:
                player.setdefault("listedPosition", card["position"])
            player.setdefault("affiliate", affiliate["name"])
    for player in prospects.values():
        del player["rank"]
    return prospects



def main():
    rosters = json.loads((DATA / "rosters.json").read_text())["teams"]
    triples = json.loads((DATA / "minor-league-rosters.json").read_text())
    affiliates = [row for row in triples["affiliates"] if row["level"] == 11]
    ids = {player["id"] for row in rosters + affiliates for player in row["players"]}
    rankings = json.loads((DATA / "pipeline-rankings.json").read_text())
    official_rankings = runpy.run_path(str(Path(__file__).with_name("update-minor-leagues.py")))["pipeline_rankings"]
    org_ids = {row["id"] for row in rosters}
    with ThreadPoolExecutor(max_workers=8) as executor:
        boards = {pos: executor.submit(official_rankings, None, org_ids, YEARS[-1], pos.lower()) for pos in POSITION_BOARDS}
        latest_top = executor.submit(official_rankings, None, org_ids, YEARS[-1])
        rankings["top100"] = latest_top.result()
        positional = {pos: job.result() for pos, job in boards.items()}
    callups = callup_prospects(rankings, positional, triples["affiliates"])
    ids.update(callups)
    print("MLB Pipeline call-up candidates:", len(callups), flush=True)
    people = {}
    result = {"version": 1, "capturedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "aaaDate": triples["rosterDate"], "affiliates": affiliates, "people": people,
              "prospects": {row["id"]: row["rank"] for row in rankings["top100"]["players"]},
              "callups": list(callups.values()), "years": {}}
    with ThreadPoolExecutor(max_workers=8) as executor:
        jobs = {(year, level, role): executor.submit(level_stats, year, level, role)
                for year in reversed(YEARS) for level in LEVELS for role in ("hitting", "pitching")}
        park_job = executor.submit(park_factors, {row["id"] for row in rosters})
        for (year, level, role), job in jobs.items():
            rows = job.result()
            season = result["years"].setdefault(year, {"hitting": {}, "pitching": {}, "context": {}})
            stats = [row["stat"] for row in rows]
            context = season["context"].setdefault(level, {})
            context[role] = {key: sum(row.get(key, 0) for row in stats) for key in KEYS}
            for row in rows:
                card, stat = row["player"], row["stat"]
                pid = card["id"]
                if pid not in ids:
                    continue
                people.setdefault(pid, {"age": card.get("currentAge"), "bats": card.get("batSide", {}).get("code"),
                                        "throws": card.get("pitchHand", {}).get("code")})
                sample = {key: stat[key] for key in KEYS if stat.get(key)}
                season[role].setdefault(pid, []).append({"level": level, "stat": sample})
            print(year, level, role, len(rows), flush=True)
        result["parks"] = park_job.result()
    output = DATA / "draft-expansion.json.gz"
    output.write_bytes(gzip.compress(json.dumps(result, ensure_ascii=False, separators=(",", ":"),
                                                  allow_nan=False).encode(), mtime=0))
    print(output.name, output.stat().st_size)


if __name__ == "__main__":
    main()
