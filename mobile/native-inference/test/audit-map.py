"""Validate all R3 map replay results and export scoped, sortable CSVs."""
import argparse
import csv
import json
from collections import Counter
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('reports', type=Path)
parser.add_argument('registry', type=Path)
parser.add_argument('output', type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
tables = {
    'regions': [['剧本','地块ID','地名','地图上级','声明辖区','运行辖区','辖区名','反向地块','主官','路径','可命中','点开','粗边界','异常','方志可达','地图编号','层级']],
    'divisions': [['剧本','势力','辖区ID','辖区名','上级ID','地图编号','主官','声明上级','层级']],
    'offices': [['剧本','势力','官署ID','官署','上级','官职ID','官职','查找键','类型']],
    'circuits': [['剧本','地图上级','名称','成员地块']],
    'issues': [['优先级','剧本','表','行号','编号','问题','修复建议']]
}
summary = {}
for file in sorted(args.reports.glob('sc-*/empty.w10-mock.json')):
    report = json.loads(file.read_text())
    audit = report['audit']
    sid = audit['id']
    if not report['completed'] or report['errors'] or audit['band'] != 'prefecture' or sid in summary:
        raise ValueError(file)
    regions, divisions, offices = (audit[k] for k in ('regions','divisions','offices'))
    if not all((regions, divisions, offices)):
        raise ValueError(sid)
    registry=json.loads((args.registry/(sid+'.json')).read_text())
    offices.extend(registry['offices'])
    geometry={row[0]:row for row in registry['geometry']}
    membership={}
    for key,label,members in registry['circuits']:
        for rid in members:
            tables['circuits'].append([sid,key,label,rid])
            membership.setdefault(rid,[]).append(key)
    ids = Counter(r[0] for r in regions)
    for idx,circuit in enumerate(tables['circuits'][1:],2):
        if circuit[0]==sid and circuit[3] not in ids:
            tables['issues'].append(['P1',sid,'circuits',idx,circuit[3],'上级引用空地块','核对成员表'])
    names = Counter(r[1] for r in regions)
    admin = Counter(d[1] for d in divisions)
    keys = Counter((o[0],o[6]) for o in offices)
    labels = Counter((o[0],o[1] or (o[3],o[2]),o[5]) for o in offices if o[7]=='position')
    if set(geometry)!=set(ids) or len(registry['geometry'])!=len(regions):
        raise ValueError('Scenario and runtime region sets differ: '+sid)
    for table in ('regions','divisions','offices'):
        for row in audit[table]:
            tables[table].append([sid,*row])
            def issue(priority, code, fix):
                tables['issues'].append([priority,sid,table,len(tables[table]),row[6] if table=='offices' else row[0 if table=='regions' else 1],code,fix])
            if table=='regions':
                rid,name,parent,binding,live,_,reverse,office,path,hit,click,coarse,error,book,mid,level=row
                if not rid or ids[rid]>1:
                    issue('P0','地块编号缺失或冲突','补唯一地块编号并迁移引用')
                shape=geometry.get(rid)
                if not shape or not shape[2]:
                    issue('P0','边界缺失或无效','补足有限坐标与多边形顶点')
                if not parent or membership.get(rid)!=[parent] or shape and shape[1]!=parent:
                    issue('P1','地图上级错配','核对省道成员与地块上级')
                if not book:
                    issue('P0','方志不可达','检查方志入口及地块解析')
                if not path or not hit or not click:
                    issue('P1','点选未通过','检查图层、可命中面和点击路由')
                if not binding or not live or binding!=live or admin[live]!=1:
                    issue('P1','辖区绑定异常','按势力核对 adminBinding 与辖区唯一编号')
                if reverse and reverse!=rid or mid and mid!=rid:
                    issue('P1','地块反向错配','核对地块与辖区边界对应关系')
                elif not reverse:
                    issue('P2','缺反向地块','核实辖区范围后补 mapRegionId')
                if not office:
                    issue('P2','主官空缺字段','按辖区制度核实是否设官')
                if names[name]>1:
                    issue('P2','地名重复','按上级与编号区分')
                if coarse:
                    issue('P2','粗边界','对照剧本底图复核边界精度')
            elif table=='divisions':
                faction,did,name,parent,mid,title,declared,level=row
                if not did or admin[did]>1:
                    issue('P1','辖区编号异常','补稳定编号或使用势力限定')
                if declared and declared!=parent:
                    issue('P1','上级错配','核实辖区挂接')
                if level=='prefecture' and mid and mid not in ids:
                    issue('P1','悬空地块','改指实际府州地块')
            else:
                faction,dept,name,parent,pid,title,key,kind=row
                if not dept or kind=='position' and not pid:
                    issue('P2','缺原生编号','核对查找键后分配持久编号')
                if keys[faction,key]>1:
                    issue('P1','官署或官职键冲突','核实同署重名与员额后拆分编号')
                elif kind=='position' and labels[faction,dept or (parent,name),title]>1:
                    issue('P2','同署同名异号','任免按职位编号区分并显示席位')
    summary[sid] = dict(regions=len(regions),divisions=len(divisions),offices=len(offices),
                        hits=sum(bool(r[9]) for r in regions),clicks=sum(bool(r[10]) for r in regions),
                        books=sum(bool(r[13]) for r in regions))
if sum(s['regions'] for s in summary.values())!=1448 or len(summary)!=3:
    raise ValueError('Incomplete R3 map coverage')
issues=tables['issues']
issues[1:]=sorted(issues[1:])
for name,rows in tables.items():
    with (args.output/(name+'.csv')).open('w',encoding='utf-8-sig',newline='') as out:
        csv.writer(out,lineterminator='\n').writerows(rows)
summary['issues']=Counter(row[5] for row in issues[1:])
print(json.dumps(summary,ensure_ascii=False,indent=2))
if any(row[0]=='P0' for row in issues[1:]):
    raise SystemExit(1)
