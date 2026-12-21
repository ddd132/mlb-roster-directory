"""python3 scripts/build-dynasty-positions.py Appearances.csv
Source: https://raw.githubusercontent.com/vincentarelbundock/Rdatasets/master/csv/Lahman/Appearances.csv
Use the same Lahman IDs and Chadwick crosswalk as scripts/build-history.py.
"""
import csv
import gzip
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

docs = Path(__file__).resolve().parents[1] / 'docs'
archive = json.load(gzip.open(docs / 'history-archive.json.gz'))
ids = {row[0]: row[2] for row in archive['players'] if row[2]}
positions = archive['positions'][2:10]
years = defaultdict(lambda: defaultdict(Counter))
with open(sys.argv[1], encoding='utf-8-sig', newline='') as source:
    for row in csv.DictReader(source):
        pid, year = ids.get(row['playerID']), int(row['yearID'])
        if not pid or year > archive['through'] or row['lgID'] not in ('AL', 'NL'):
            continue
        for pos in positions:
            n = int(row['G_' + pos.lower()] or 0)
            if n:
                years[pid][year][pos] += n

result = {}
for pid, seasons in sorted(years.items()):
    if max(seasons) < 1995:
        continue
    totals = sum(seasons.values(), Counter())
    # Include substantial secondary positions even when they were never the annual leader.
    common = [p for p, n in totals.most_common() if n >= 50 or any(s[p] >= 20 for s in seasons.values())]
    if common:
        result[pid] = common
assert result[405395][:3] == ['1B', 'LF', '3B'] and result[120691] == ['C']
target = docs / 'dynasty/data/positions.js'
with target.open('w') as out:
    out.write("""// Generated with scripts/build-dynasty-positions.py from 2025 Lahman Appearances.
// Lahman Baseball Database © SABR https://sabr.org/lahman-database/
// Position groups by MLBAM ID, shared under https://creativecommons.org/licenses/by-sa/3.0/
// ID crosswalk: Chadwick Bureau Register (ODC-By) https://github.com/chadwickbureau/register
export const history = {
""")
    for pid, common in result.items():
        out.write(f'  {pid}: {json.dumps(common)},\n')
    out.write('};\n')
print(len(result), 'players,', sum(len(v)>1 for v in result.values()), 'multi-position')
