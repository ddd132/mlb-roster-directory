#!/usr/bin/env python3
"""Freeze display-only MLB regular-season leader stats and FanGraphs WAR for draft candidates."""

import gzip
import json
import runpy
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
mlb = runpy.run_path(str(ROOT / "update-draft-data.py"))
fan = runpy.run_path(str(ROOT / "update-draft-forecast.py"))
COMMON = ("runs", "hits", "homeRuns", "baseOnBalls", "intentionalWalks", "strikeOuts")
FIELDS = {
    "hitting": (*COMMON, "gamesPlayed", "plateAppearances", "atBats", "doubles", "triples", "rbi", "hitByPitch",
                "stolenBases", "caughtStealing", "sacFlies", "sacBunts", "groundIntoDoublePlay"),
    "pitching": (*COMMON, "gamesPitched", "gamesStarted", "outs", "wins", "losses", "holds", "saves", "blownSaves",
                 "battersFaced", "numberOfPitches", "earnedRuns", "hitBatsmen"),
}
START_POSITIONS = ("C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH")


def main():
    years = fan["YEARS"]
    with ThreadPoolExecutor(max_workers=6) as executor:
        majors = {(year, role): executor.submit(mlb["records"], (year, role, "season"), fields=fields)
                  for year in years for role, fields in FIELDS.items()}
        positions = {year: executor.submit(mlb["records"], (year, "fielding", "season"), fielding_positions=START_POSITIONS)
                     for year in years}
        war = {(year, role): executor.submit(fan["fangraphs"], year, kind, extra_metrics=("WAR",))
               for year in years for role, kind in (("hitting", "bat"), ("pitching", "pit"))}
        output = {}
        for year in years:
            fielders = positions[year].result()
            if not any("DH" in slots for slots in fielders.values()):
                raise ValueError(f"Missing MLB designated-hitter starts for {year}")
            bats = majors[year, "hitting"].result()
            # MLB hitting lines omit GS. Each starting batter has one fielding position or DH.
            for id_, line in bats.items():
                slots = fielders.get(id_, {}).values()
                started = sum(slot.get("gamesStarted", 0) for slot in slots)
                if started <= line.get("gamesPlayed", 0):
                    line["gamesStarted"] = started
            output[year] = {role: majors[year, role].result() for role in FIELDS}
            for role, players in output[year].items():
                ratings = war[year, role].result()
                for id_, line in players.items():
                    value = ratings.get(id_, {}).get("WAR")
                    if value is not None:
                        line["WAR"] = value
    payload = {"version": 1, "capturedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "years": output}
    target = fan["DOCS"] / "data/draft-player-stats.json.gz"
    target.write_bytes(gzip.compress(json.dumps(payload, separators=(",", ":"), allow_nan=False).encode(), mtime=0))
    print(f"{target.name}: {target.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
