#!/usr/bin/env python3
"""Prepare an explicitly selected simulation export for the public records page."""

import argparse
import csv
import gzip
import hashlib
import io
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from zipfile import BadZipFile, ZipFile


SEASON_SHEETS = (
    "球隊例行賽戰績", "季後賽系列賽", "球隊投打守成績",
    "球員打擊成績", "球員投球成績", "球員守備成績",
)
RANKED_SHEETS = ("排位排行榜", "兩隊交手戰績")
ID_COLUMNS = {"陣容 ID", "第一隊 ID", "第二隊 ID", "球員 ID"}
FORMULA_ESCAPE = re.compile(r"^'(?:\s*[=+@-]|[\t\r\n])")
PAGES_SIZE_LIMIT = 1_000_000_000


def as_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def read_csv(archive, name):
    with archive.open(name + ".csv") as data:
        rows = csv.reader(io.TextIOWrapper(data, encoding="utf-8-sig", newline=""))
        headers = next(rows)
        # Undo spreadsheet formula escaping for text rendered on the site.
        return headers, [[cell[1:] if FORMULA_ESCAPE.match(cell) else cell for cell in row] for row in rows]


def sheets(archive, names):
    available = set(archive.namelist())
    result = []
    for name in names:
        if name + ".csv" not in available:
            continue
        headers, rows = read_csv(archive, name)
        columns = [i for i, header in enumerate(headers) if header not in ID_COLUMNS]
        result.append({"title": name, "headers": [headers[i] for i in columns],
                       "rows": [[row[i] for i in columns] for row in rows]})
    return result


def player_name(players, player_id):
    return players.get(str(player_id), {}).get("name", "—")


def game_report(game, players, clubs):
    box = game["box"]
    teams = []
    club_ids = game.get("league", {}).get("ids", [])
    for side, team in enumerate(game["teams"]):
        name = clubs.get(str(club_ids[side]), team["name"]) if side < len(club_ids) else team["name"]
        batting = [
            [player_name(players, player_id)] + [box[str(player_id)]["bat"].get(key, 0)
                for key in ("PA", "AB", "H", "HR", "RBI", "BB", "SO", "SB")]
            for player_id in team["hitters"]
        ]
        pitching = []
        for arm in team["pitching"]:
            line = box[str(arm["id"])]["pitch"]
            innings, remainder = divmod(line["O"], 3)
            decisions = "／".join(key for key in ("W", "L", "HLD", "SV", "BS") if line.get(key))
            pitching.append([player_name(players, arm["id"]), f"{innings}.{remainder}"]
                            + [line.get(key, 0) for key in ("H", "R", "ER", "BB", "SO", "P")]
                            + [decisions or "—"])
        lineup = [[row["position"], player_name(players, row["id"])] for row in team["starting"]]
        teams.append({"name": name, "lineup": lineup, "bat": batting, "pitch": pitching})
    plays = []
    for event in game["events"]:
        before = event.get("before")
        if not before or not event.get("outcome"):
            continue
        if event.get("type") == "change":
            actor = player_name(players, event.get("from")) + " → " + player_name(players, event.get("to"))
        else:
            actor = player_name(players, event.get("batter", event.get("runner", event.get("player"))))
        half = str(before["inning"]) + (" 局下" if before["side"] == game["home"] else " 局上")
        runners = "、".join(player_name(players, runner["id"]) for runner in event.get("scored", []))
        score = "–".join(map(str, event.get("after", before)["score"]))
        plays.append([half, actor, event["outcome"], player_name(players, event.get("pitcher")), runners, score])
    return {"score": game["score"], "lines": game["lines"], "teams": teams, "plays": plays}


def published_roster(card, record):
    ids = card["ids"]
    if len(ids) != 40 or len(set(ids)) != 40 or any(not isinstance(player, int) or player <= 0 for player in ids):
        raise ValueError(f'陣容「{card["name"]}」需要 40 位不同球員。')
    raw = card["config"]

    def lineup(rows):
        return [{"position": row["position"], "id": row.get("id")} for row in rows]

    config = {"lineup": lineup(raw["lineup"]), "rotation": raw["rotation"], "bench": raw["bench"], "closer": raw.get("closer")}
    if raw.get("platoon"):
        config["platoon"] = {hand: lineup(raw["platoon"][hand]) for hand in ("left", "right") if hand in raw["platoon"]}
    for key in ("manualDH", "openingRoster", "pitcherCallups", "priority", "strategy"):
        if key in raw:
            config[key] = raw[key]
    ident = "public-" + hashlib.sha256(card["id"].encode("utf-8")).hexdigest()[:24]
    result = {"format": 1, "id": ident, "name": card["name"], "year": card["year"], "createdAt": card.get("createdAt"),
              "ids": ids, "config": config, "wins": record["w"], "losses": record["l"]}
    opening = card.get("opening")
    if opening and len(set(opening)) == len(opening) == 26 and set(opening) <= set(ids):
        result["opening"] = opening
    return result


def season_record(archive, source):
    save, players, clubs = source["save"], source["players"], source["teams"]
    kind = "arena" if save.get("arena") else "season" if save.get("league") else "duel"
    title = save["name"]
    rosters = [(clubs.get("0", title), save["rosters"][0])]
    if kind == "arena":
        rival = save["arena"]["rival"]
        title += " 對 " + rival["name"]
        rosters.append((clubs.get("1", rival["name"]), rival["ids"]))
    elif kind == "duel":
        title += " 對 " + save["aiName"]
        rosters.append((clubs.get("1", save["aiName"]), save["rosters"][1]))
    tables = sheets(archive, SEASON_SHEETS)
    roster = {"title": "40 人名單", "headers": ["球隊", "球員", "主要守位"], "rows": []}
    for name, ids in rosters:
        roster["rows"].extend([name, player_name(players, player_id), players.get(str(player_id), {}).get("position", "—")]
                              for player_id in ids)
    tables.append(roster)
    headers, rows = read_csv(archive, "逐場戰績")
    path_column = headers.index("戰報檔案")
    own = save["league"]["records"]["0"]["regular"] if save.get("league") else save["records"][0]
    cards = [published_roster({
        "id": save.get("cardId") or save["id"], "name": save["name"], "year": save["year"], "createdAt": save["createdAt"],
        "ids": save["rosters"][0], "config": save["configs"][0],
        "opening": (save.get("league") or {}).get("openingReport", {}).get("opening"),
    }, own)]
    if kind == "arena":
        cards.append(published_roster(rival, save["league"]["records"]["1"]["regular"]))
    subtitle = f'{save["year"]} 年 · {len(save["played"])} 場例行賽 · {own["w"]} 勝 {own["l"]} 敗'
    if save["phase"] != "complete":
        subtitle += " · 球季進行中"
    post = (save.get("league") or {}).get("post") or {}
    champion = clubs.get(str(post.get("champion")))

    available = set(archive.namelist())
    reports, report_ids, matches = {}, {}, []
    for row in rows:
        path = row[path_column]
        report_id = report_ids.get(path)
        if report_id is None and path.startswith("逐場戰報/") and path.endswith(".json") and path in available:
            report_id = str(len(reports) + 1)
            reports[report_id] = game_report(json.loads(archive.read(path)), players, clubs)
            report_ids[path] = report_id
        matches.append([*row[:path_column], report_id])
    detail = {"tables": tables, "champion": champion, "matches": {"headers": headers[:path_column], "rows": matches}}
    return kind, title, subtitle, save["updatedAt"], save["id"], detail, reports, cards


def prepare_record(path):
    with ZipFile(path) as archive:
        entries = set(archive.namelist())
        if "球季原始資料.json" in entries:
            source = json.loads(archive.read("球季原始資料.json"))
            kind, title, subtitle, date, reference, detail, reports, cards = season_record(archive, source)
        elif "排位原始資料.json" in entries:
            source = json.loads(archive.read("排位原始資料.json"))
            kind, title = "ranked", "排位賽結果"
            subtitle = f'{source["count"]:,} 季 · {len(source["table"])} 支陣容'
            date, reference = source["date"], source["date"] + "|" + source["rosterKey"]
            detail, reports, cards = {"tables": sheets(archive, RANKED_SHEETS)}, {}, []
        else:
            raise ValueError("請使用遊戲下載的球季結果或排位結果 ZIP。")
    ident = hashlib.sha256((kind + "|" + reference).encode("utf-8")).hexdigest()[:24]
    datetime.fromisoformat(date.replace("Z", "+00:00"))
    summary = {"id": ident, "kind": kind, "title": title, "subtitle": subtitle, "date": date, "rosters": cards}
    return summary, {**summary, **detail}, reports


def add_record(path, site, publisher=None):
    summary, detail, reports = prepare_record(path)
    root = site / "data" / "public-records"
    catalog = root / "index.json"
    records = json.loads(catalog.read_text(encoding="utf-8")) if catalog.exists() else []
    ident = summary["id"]
    current = next((record for record in records if record["id"] == ident), None)
    byline = publisher or (current or {}).get("publisher")
    if byline:
        summary["publisher"] = detail["publisher"] = byline.strip()
    summary["publishedAt"] = current["publishedAt"] if current else datetime.now(timezone.utc).isoformat()
    records = [summary] + [record for record in records if record["id"] != ident]
    outputs = {
        root / (ident + ".json.gz"): gzip.compress(as_json(detail), mtime=0),
        root / (ident + "-games.json.gz"): gzip.compress(as_json(reports), mtime=0),
        catalog: as_json(records) + b"\n",
    }
    stored = sum(file.stat().st_size for file in site.rglob("*") if file.is_file() and file not in outputs)
    site_bytes = stored + sum(map(len, outputs.values()))
    if site_bytes > PAGES_SIZE_LIMIT:
        raise ValueError("加入這份戰績後，網站會超過 GitHub Pages 1 GB 容量上限。")
    root.mkdir(parents=True, exist_ok=True)
    for destination, data in outputs.items():
        temporary = destination.with_suffix(destination.suffix + ".tmp")
        temporary.write_bytes(data)
        temporary.replace(destination)
    return {**summary, "reports": len(reports), "bytes": sum(len(data) for file, data in outputs.items() if file != catalog),
            "siteBytes": site_bytes}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--site", type=Path, default=Path(__file__).resolve().parents[1] / "docs")
    parser.add_argument("--publisher")
    args = parser.parse_args()
    try:
        print(json.dumps(add_record(args.archive, args.site, args.publisher), ensure_ascii=False))
    except (BadZipFile, KeyError, ValueError, OSError, StopIteration) as error:
        parser.exit(1, f"無法整理公開戰績。{error}\n")
