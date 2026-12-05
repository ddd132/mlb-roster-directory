#!/usr/bin/env python3
"""Cache public MLB and FanGraphs fielding data used by the season simulator."""

import gzip
import html
import json
import re
import runpy
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

source = runpy.run_path(str(Path(__file__).with_name("update-draft-forecast.py")))
request = source["request"]
POSITIONS = ("C", "1B", "2B", "3B", "SS", "LF", "CF", "RF")
METRICS = ("OAA", "DRS", "rPM", "rARM", "rGDP")


def fangraphs(year, position):
    params = dict(pos=position.lower(), stats="fld", lg="all", qual=0, season=year, season1=year,
                  ind=0, month=0, team=0, rost=0, type=1, pageitems=2000, pagenum=1)
    payload = json.loads(request(source["FG"], **params))
    if len(payload["data"]) != payload["totalCount"] or not payload["data"]:
        raise ValueError(f"Incomplete FanGraphs fielding board for {year} {position}")
    output = {}
    for row in payload["data"]:
        player = row.get("xMLBAMID")
        outs = round((row.get("TInn") or 0) * 3)
        if player and outs > 0 and row.get("Season") == year and row.get("Pos") == position:
            if player not in output or outs > output[player][0]:
                output[player] = [outs, *[row.get(metric) for metric in METRICS]]
    return year, position, output


def minor_positions(year, sport):
    payload = json.loads(request(source["MLB"] + "stats", stats="season", group="fielding",
                                 season=year, sportIds=sport, playerPool="all", gameType="R", limit=5000))
    output = {}
    for block in payload["stats"]:
        splits = block.get("splits", [])
        if block.get("totalSplits", len(splits)) != len(splits):
            raise ValueError(f"Incomplete MLB fielding board for {year} sport {sport}")
        for row in splits:
            position = row.get("position", {}).get("abbreviation")
            innings = str(row["stat"].get("innings", ""))
            if position not in POSITIONS or not re.fullmatch(r"\d+\.[012]", innings):
                continue
            whole, part = map(int, innings.split("."))
            outs = whole * 3 + part
            if outs:
                positions = output.setdefault(row["player"]["id"], {})
                positions[position] = max(positions.get(position, 0), outs)
    return output


def park_factors(year):
    page = request("https://www.fangraphs.com/tools/guts", type="pf", season=year).decode("utf-8")
    roster = json.loads((source["DOCS"] / "data/rosters.json").read_text())
    teams = sorted(roster["teams"], key=lambda team: len(team["name"]), reverse=True)
    factors = {}
    for text in re.findall(r"<tr[^>]*>(.*?)</tr>", page, flags=re.S):
        row = dict(re.findall(r'<td[^>]* data-stat="([^"]+)"[^>]*>([^<]*)</td>', text))
        if row.get("Season") != str(year) or not row.get("FIP"):
            continue
        short_name = html.unescape(row["Team"])
        if short_name in ("A's", "Oakland", "Oakland Athletics"):
            short_name = "Athletics"
        team = next((team for team in teams if team["name"].endswith(short_name)), None)
        if team:
            factors[team["id"]] = {"batWAR": int(row["Basic (5yr)"]), "fip": int(row["FIP"])}
    if len(factors) != 30:
        raise ValueError(f"Incomplete FanGraphs park factors for {year}: {len(factors)} clubs")
    return factors


def main():
    fielding = {year: {} for year in source["YEARS"]}
    minors = {}
    with ThreadPoolExecutor(max_workers=8) as executor:
        majors = [executor.submit(fangraphs, year, position) for year in fielding for position in POSITIONS]
        parks = {year: executor.submit(park_factors, year) for year in (2025, 2026)}
        affiliates = [executor.submit(minor_positions, year, sport) for year in fielding for sport in (11, 12)]
        for future in majors:
            year, position, players = future.result()
            for player, metrics in players.items():
                fielding[year].setdefault(player, {})[position] = metrics
        for future in affiliates:
            for player, positions in future.result().items():
                tracked = minors.setdefault(player, {})
                for position, outs in positions.items():
                    tracked[position] = tracked.get(position, 0) + outs
    data = {"schema": 1, "capturedAt": datetime.now(timezone.utc).isoformat(), "years": fielding, "minors": minors,
            "parks": {year: future.result() for year, future in parks.items()}}
    target = source["DOCS"] / "data/draft-fielding.json.gz"
    target.write_bytes(gzip.compress(json.dumps(data, separators=(",", ":"), sort_keys=True).encode(), mtime=0))
    print("MLB fielding", {year: len(rows) for year, rows in fielding.items()}, "AA/AAA fielders", len(minors))


if __name__ == "__main__":
    main()
