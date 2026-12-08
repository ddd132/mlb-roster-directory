#!/usr/bin/env python3
"""Freeze the historical inputs used by the roster consumption model."""

import csv
import gzip
import io
import json
import math
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

DOCS = Path(__file__).resolve().parents[1] / "docs"
YEARS = (2024, 2025, 2026)
FG = "https://www.fangraphs.com/api/leaders/major-league/data"
SAVANT = "https://baseballsavant.mlb.com/leaderboard/"
MLB = "https://statsapi.mlb.com/api/v1/"
STATS_FIELDS = ("plateAppearances", "battersFaced", "atBats", "intentionalWalks", "baseOnBalls", "hitByPitch",
                "hitBatsmen", "hits", "doubles", "triples", "homeRuns", "sacFlies")
METRICS = {
    "bat": ("PA", "Age", "wRC+", "wOBA", "wBsR", "BsR", "WSB", "wSB", "UBR", "wGDP", "O-Swing%", "BB%", "K%"),
    "pit": ("IP", "TBF", "Age", "G", "GS", "FIP", "FIP-", "xFIP", "xFIP-", "SIERA", "K-BB%", "sp_stuff",
            "sp_location", "HardHit%", "GB%", "vFA", "vSI", "pfxvFA", "pfxvSI"),
}
IL = re.compile(r"\b(10|15|60)[- ]day injured list\b", re.I)


def request(url, **params):
    req = Request(f"{url}?{urlencode(params)}", headers={
        "User-Agent": "MLB Roster Directory Forecast", "Accept-Encoding": "gzip",
        "Accept": "application/json, text/csv",
    })
    with urlopen(req, timeout=42) as reply:
        data = reply.read()
        return gzip.decompress(data) if data.startswith(b"\x1f\x8b") else data


def num(raw):
    try:
        value = float(raw)
        return round(value, 5) if math.isfinite(value) else None
    except (ValueError, TypeError):
        return None


def fangraphs(year, role, *, extra_metrics=()):
    params = dict(pos="all", stats=role, lg="all", qual=0, season=year, season1=year,
                  ind=0, month=0, team=0, rost=0, type=1, pageitems=2000, pagenum=1)
    payload = json.loads(request(FG, **params))
    rows = payload["data"]
    if len(rows) != payload["totalCount"] or not rows:
        raise ValueError(f"Incomplete FanGraphs input for {role} {year}")
    out = {}
    sample = "PA" if role == "bat" else "IP"
    for row in rows:
        player = row["xMLBAMID"]
        if not player or row["Season"] != year or (row.get(sample) or 0) <= 0:
            continue
        if (out.get(player, {}).get(sample) or 0) >= row[sample]:
            continue
        out[player] = {key: value for key in (*METRICS[role], *extra_metrics) if (value := num(row.get(key))) is not None}
    return out


def csv_rows(board, year, **params):
    return list(csv.DictReader(io.StringIO(request(SAVANT + board, year=year, csv="true", **params).decode("utf-8-sig"))))


def contact(year):
    rows = csv_rows("custom", year, type="batter", min=1,
                    selections="xwoba,barrel_batted_rate,oz_swing_percent,bb_percent,k_percent")
    keys = ("xwoba", "barrel_batted_rate", "oz_swing_percent", "bb_percent", "k_percent")
    return {int(row["player_id"]): {key: value for key in keys if (value := num(row.get(key))) is not None}
            for row in rows}


def fielding(year):
    payload = json.loads(request(MLB + "stats", stats="season", group="fielding", season=year, sportIds=1,
                                 playerPool="all", gameType="R", limit=5000))
    fielders = {}
    for block in payload["stats"]:
        for row in block.get("splits", []):
            stat = row.get("stat", {})
            innings = str(stat.get("innings", ""))
            pos = row.get("position", {}).get("abbreviation", "")
            if not re.fullmatch(r"\d+\.[012]", innings) or pos not in ("C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"):
                continue
            whole, part = map(int, innings.split("."))
            outs = whole * 3 + part
            key = str(row["player"]["id"])
            item = fielders.setdefault(key, {})
            item[pos] = max(item.get(pos, 0), outs)
    return fielders


def defense(year):
    rows = csv_rows("outs_above_average", year, type="Fielder", team="", range="year", min=0, pos="")
    return {int(row["player_id"]): [row["primary_pos_formatted"], num(row["fielding_runs_prevented"]), num(row["outs_above_average"])]
            for row in rows if row.get("primary_pos_formatted")}


def catcher(year):
    out = {}
    for kind, endpoint, id_key, key in (
        ("framing", "catcher-framing", "id", "rv_tot"),
        ("blocking", "catcher-blocking", "player_id", "catcher_blocking_runs"),
        ("throwing", "catcher-throwing", "player_id", "catcher_stealing_runs"),
    ):
        dates = {"seasonStart": year, "seasonEnd": year} if kind == "framing" else {"season_start": year, "season_end": year}
        rows = csv_rows(endpoint, year, team="", min=0, **dates)
        for row in rows:
            player = int(row[id_key])
            value = num(row.get(key))
            if value is not None:
                # These leaderboards default to a single overall row per catcher.
                out.setdefault(player, {})[kind] = value
    return out


def splits(year, role):
    payload = json.loads(request(MLB + "stats", stats="statSplits", group=role, season=year, sportIds=1,
                                 playerPool="all", gameType="R", sitCodes="vl,vr", limit=5000))
    rows = {}
    for block in payload["stats"]:
        for row in block.get("splits", []):
            side = row.get("split", {}).get("code")
            if side in ("vl", "vr"):
                rows.setdefault(row["player"]["id"], {}).setdefault(side, []).append(row)
    result = {}
    for id_, groups in rows.items():
        split = result.setdefault(id_, {})
        for side, rows in groups.items():
            total = next((r for r in rows if not r.get("team", {}).get("id")), None)
            components = [total] if total else rows
            if not components:
                continue
            split[side] = {field: sum(r["stat"].get(field, 0) for r in components) for field in STATS_FIELDS}
    return result


def minor_workload(sport):
    payload = json.loads(request(MLB + "stats", stats="season", group="pitching", season=YEARS[-1], sportIds=sport,
                                 playerPool="all", gameType="R", limit=5000))
    rows = {}
    for block in payload["stats"]:
        for row in block.get("splits", []):
            key = row["player"]["id"]
            stat = row.get("stat", {})
            outs = stat.get("outs") or 0
            rows[key] = max(rows.get(key, 0), outs)
    return rows


def injury(year):
    lo, hi = date(year, 3, 25), date(year, 10, 2)
    result = json.loads(request(
        MLB + "transactions", sportId=1, startDate=f"{year}-02-15", endDate=f"{year}-10-02",
        fields="transactions,id,person,id,date,effectiveDate,description",
    ))
    active = {}
    histories = {}
    for row in sorted(result["transactions"], key=lambda r: (r["date"], r["id"])):
        player = row.get("person", {}).get("id")
        desc = row.get("description", "")
        codes = IL.findall(desc)
        if not player or not codes:
            continue
        when = date.fromisoformat(row.get("effectiveDate") or row["date"])
        if "activated" in desc.lower() or "reinstated" in desc.lower():
            if player in active:
                started, kind = active.pop(player)
                histories.setdefault(player, []).append([started, when, kind])
        elif re.search(r"\b(?:placed|transferred)\b", desc, re.I):
            kind = int(codes[-1])
            started, original = active.get(player, (when, kind))
            active[player] = (min(started, when), max(kind, original))
    for player, (started, kind) in active.items():
        histories.setdefault(player, []).append([started, max(hi, started + timedelta(days=1)), kind])
    report = {}
    for player, entries in histories.items():
        affected = [(max(lo, start), min(hi, end), kind) for start, end, kind in entries if start < hi and end > lo]
        if affected:
            report[player] = {
                "days": sum(max(0, (end - start).days) for start, end, _ in affected),
                "stints": len(affected), "long": sum(kind == 60 for _, _, kind in affected),
            }
    return report


def thresholds():
    with gzip.open(DOCS / "standings-archive.json.gz", "rt") as source:
        hist = json.load(source)["standings"]
    newest = json.loads(request(MLB + "standings", season=2026, leagueId="103,104", standingsTypes="regularSeason"))
    division = {200: "W", 201: "E", 202: "C", 203: "W", 204: "E", 205: "C"}
    hist["2026"] = [
        [r["team"]["id"], "", "AL" if block["league"]["id"] == 103 else "NL", division[block["division"]["id"]],
         int(r["divisionRank"]), r["wins"], r["losses"]]
        for block in newest["records"] for r in block["teamRecords"]
    ]
    out = []
    for year in range(2022, 2027):
        for league in ("AL", "NL"):
            teams = [row for row in hist[str(year)] if row[2] == league and row[5] + row[6] >= 158]
            if len(teams) != 15:
                continue
            wild = sorted((row[5] for row in teams if row[4] != 1), reverse=True)[2]
            for group in ("E", "C", "W"):
                winner = next(row for row in teams if row[3] == group and row[4] == 1)
                out.append({"year": year, "league": league, "division": group, "title": winner[5], "wild": wild})
    if len(out) < 24:
        raise ValueError("Insufficient postseason reference seasons")
    return out


def main():
    sources = {"bat": lambda y: fangraphs(y, "bat"), "pit": lambda y: fangraphs(y, "pit"), "contact": contact,
               "defense": defense, "field": fielding, "catcher": catcher, "il": injury}
    result = {"version": 1, "capturedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "years": {}}
    with ThreadPoolExecutor(max_workers=6) as pool:
        jobs = {(year, name): pool.submit(load, year) for year in YEARS for name, load in sources.items()}
        split_jobs = {(year, role): pool.submit(splits, year, role) for year in YEARS for role in ("hitting", "pitching")}
        minor_jobs = [pool.submit(minor_workload, sport) for sport in (11, 12, 13, 14, 15, 16)]
        benchmarks = pool.submit(thresholds)
        for (year, name), job in jobs.items():
            rows = job.result()
            if not rows:
                raise ValueError(f"No {name} data for {year}")
            result["years"].setdefault(year, {})[name] = rows
            print(year, name, len(rows), flush=True)
        for (year, role), job in split_jobs.items():
            rows = job.result()
            result["years"][year].setdefault("splits", {})[role] = rows
            print(year, role, "splits", len(rows), flush=True)
        result["minorOuts"] = {}
        for job in minor_jobs:
            for player, outs in job.result().items():
                result["minorOuts"][player] = result["minorOuts"].get(player, 0) + outs
        result["thresholds"] = benchmarks.result()
    output = DOCS / "data/draft-forecast.json.gz"
    output.write_bytes(gzip.compress(json.dumps(result, separators=(",", ":"), allow_nan=False).encode(), mtime=0))
    print(f"{output.name}: {output.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
