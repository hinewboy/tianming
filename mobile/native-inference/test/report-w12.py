"""Export the complete visible denominator and enforce the player-side replay checks."""
import argparse
import csv
import json
from collections import Counter
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('reports', type=Path)
parser.add_argument('output', type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
records = []
summary = {}
for sid, expected in [('sc-tianqi7-1627', 307), ('sc-tang840-840', 575),
                      ('sc-jianyan1-1127-shaosong', 566)]:
    data = json.loads((args.reports / sid / 'empty.w12-mock.json').read_text())
    extra = args.reports / 'staffing' / sid / 'empty.w12-mock.json'
    if extra.exists():
        staffing = json.loads(extra.read_text())
        if ('staffing' in data or not staffing.get('completed') or staffing['errors'] or
                staffing['external'] or staffing['nativeAttempts'] or any(staffing['network'].values())):
            raise ValueError(f'Invalid isolated staffing replay for {sid}')
        data['staffing'] = staffing['staffing']
    rows = data['coverage']
    if len(rows) != expected or len({r['region'] for r in rows}) != expected:
        raise ValueError(f'Incomplete or duplicate map for {sid}')
    if (not data.get('completed') or data['errors'] or data['external'] or
            data['nativeAttempts'] or any(data['network'].values()) or
            data['staffing']['sid'] != sid or len(data['staffing']['checks']) != 21 or
            not all(data['staffing']['checks'].values())):
        raise ValueError(f'Failed replay for {sid}')
    for r in rows:
        if not r['owner'] or not r['id'] or r['status'] != ('通过' if r['owner'] == 'player' else '外辖'):
            raise ValueError(r)
        records.append([sid, r['region'], r['name'], r['id'], r['owner'], r['status']])
    counts = Counter(r['status'] for r in rows)
    summary[sid] = dict(isolated=extra.exists(), visible=expected, managed=counts['通过'], foreign=counts['外辖'],
                        checks=data['staffing']['checks'], touch=data['touch'],
                        network=data['network'], nativeAttempts=data['nativeAttempts'])
with (args.output / 'coverage.csv').open('w', encoding='utf-8-sig', newline='') as out:
    writer = csv.writer(out, lineterminator='\n')
    writer.writerow(['剧本', '地块编号', '地名', '辖区编号', '行政树', '任免回放'])
    writer.writerows(records)
(args.output / 'W12-results.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2)+'\n')
print('T06', sum(s['managed'] for s in summary.values()), '/', len(records))
if any(s['managed'] != s['visible'] for s in summary.values()):
    raise SystemExit('T06 incomplete: some visible territories are outside player jurisdiction')
