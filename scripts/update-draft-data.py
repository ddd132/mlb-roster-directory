#!/usr/bin/env python3
"""Build the draft game's versioned MLB regular-season input."""

import argparse
import csv
import gzip
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from io import StringIO
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

DOCS = Path(__file__).resolve().parents[1] / "docs"
API = "https://statsapi.mlb.com/api/v1/stats"
SAVANT = "https://baseballsavant.mlb.com/leaderboard/pitch-arsenal-stats"
FIELDS = (
    "plateAppearances", "battersFaced", "atBats", "strikeOuts", "baseOnBalls",
    "intentionalWalks", "hitByPitch", "hitBatsmen", "sacBunts", "sacFlies",
    "catchersInterference", "hits", "homeRuns", "doubles", "triples",
    "groundOuts", "airOuts", "stolenBases", "caughtStealing", "gamesPlayed",
    "gamesPitched", "gamesStarted", "outs", "obp", "slg", "ops", "saves",
)
FIELDING_POSITIONS = ("C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "OF")


def request(url, **params):
    req = Request(url + "?" + urlencode(params), headers={"User-Agent": "MLB Roster Directory / Draft Game"})
    with urlopen(req, timeout=35) as reply:
        return reply.read()


def aggregate(rows, fields):
    if len(rows) == 1:
        return {key: rows[0]["stat"][key] for key in fields if key in rows[0]["stat"]}
    total = next((row for row in rows if not row.get("team", {}).get("id")), None)
    if total:
        return aggregate([total], fields)
    return {
        key: sum(row["stat"][key] for row in rows)
        for key in fields if all(isinstance(row["stat"].get(key), int) for row in rows)
    }


def records(job, *, fields=FIELDS, fielding_positions=FIELDING_POSITIONS):
    season, group, kind = job
    params = dict(stats=kind, group=group, season=season, sportIds=1, playerPool="all", gameType="R", limit=5000)
    if kind == "statSplits":
        params["sitCodes"] = "vl,vr"
    blocks = json.loads(request(API, **params))["stats"]
    hits = {}
    for block in blocks:
        for row in block.get("splits", []):
            if row.get("season") != str(season) or not row.get("player", {}).get("id"):
                continue
            player = row["player"]["id"]
            position = row.get("position", {}).get("abbreviation")
            split = row.get("split", {}).get("code")
            if group == "fielding":
                if position in fielding_positions:
                    hits.setdefault((player, position), []).append(row)
            elif kind == "statSplits":
                if split in {"vl", "vr"}:
                    hits.setdefault((player, split), []).append(row)
            else:
                hits.setdefault(player, []).append(row)
    print(f"{season} {group} {kind}: {len(hits)} records", flush=True)
    if group == "fielding":
        out = {}
        for (player, position), rows in hits.items():
            out.setdefault(player, {})[position] = aggregate(rows, ("chances", "errors", "games", "gamesStarted"))
        return out
    if kind == "statSplits":
        out = {}
        for (player, split), rows in hits.items():
            out.setdefault(player, {})[split] = aggregate(rows, fields)
        return out
    if len(hits) < 300:
        raise ValueError(f"Unexpectedly short {season} {group} leaderboard")
    return {player: aggregate(rows, fields) for player, rows in hits.items()}


def pitch_mixes(season):
    try:
        content = request(SAVANT, type="pitcher", year=season, min=1, csv="true")
        out = {}
        for row in csv.DictReader(StringIO(content.decode("utf-8-sig"))):
            usage = float(row["pitch_usage"])
            if usage > 0:
                out.setdefault(int(row["player_id"]), {})[row["pitch_type"]] = usage
        print(f"{season} Statcast pitch usage: {len(out)} pitchers", flush=True)
        return out
    except (OSError, KeyError, ValueError) as error:
        print(f"Statcast pitch usage unavailable: {error}", flush=True)
        return {}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--season", type=int, default=2026)
    args = parser.parse_args()
    years = range(args.season, args.season - 3, -1)
    jobs = [(year, group, "season") for year in years for group in ("hitting", "pitching", "fielding")]
    jobs += [(args.season, group, "statSplits") for group in ("hitting", "pitching")]
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(records, jobs))
        mixes = pitch_mixes(args.season)

    with gzip.open(DOCS / "ability-fielding.json.gz", "rt") as source:
        oaa = json.load(source)
    with gzip.open(DOCS / "ability-savant.json.gz", "rt") as source:
        batted = json.load(source)
    archive = {
        "schema": 1, "season": args.season, "capturedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "models": {}, "mix": mixes,
    }
    for (year, group, kind), rows in zip(jobs, results):
        target = archive["models"].setdefault(year, {})
        target.setdefault(kind, {})[group] = rows
        if kind == "season":
            target["oaa"] = oaa.get(str(year), {})
    archive["batted"] = batted.get(str(args.season), {}).get("batter", {})
    current = json.loads((DOCS / "data/percentile-current.json").read_text())
    board = current.get("seasons", {}).get(str(args.season), {}).get("hitting", {})
    if "Sprint" in board.get("columns", []):
        column = 1 + 2 * board["columns"].index("Sprint")
        archive["speed"] = {id_: row[column] for id_, row in board["players"].items() if row[column] is not None}
    payload = json.dumps(archive, separators=(",", ":"), allow_nan=False).encode()
    destination = DOCS / "data/draft-stats.json.gz"
    destination.write_bytes(gzip.compress(payload, mtime=0))
    print(f"{destination.name}: {destination.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
