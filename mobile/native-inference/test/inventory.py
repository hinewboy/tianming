"""Build the W01 API candidate index and per-scenario region audit from the shipped APK."""
import argparse, collections, csv, hashlib, json, re, struct, zipfile
from pathlib import Path
parser = argparse.ArgumentParser()
parser.add_argument('apk', type=Path)
parser.add_argument('output', type=Path)
args = parser.parse_args()
args.output.mkdir(exist_ok=True, parents=True)
rules = {
    'model': r'localInference|LocalInference',
    'key': r'P\.ai\.key|P\.ai\?\.key|[\'"]tm_api[\'"]',
    'ai': r'\bcallAI[A-Za-z]*\s*\(',
    'http': r'\b(?:fetch|doFetch|_tmAIFetch|_aiFetchWithRetry)\s*\(|XMLHttpRequest|WebSocket',
    'native': r'CapacitorHttp|CapacitorUpdater|nativePromise\(',
    'endpoint':r'chat/completions|https?://api\.',
    'networkFlag':r'navigator\.onLine',
}
summary = {'files':0,'scenarios':{},'mismatch':[],'matches':dict.fromkeys(rules,0)}
repo=Path(__file__).resolve().parents[3]
with args.apk.open('rb') as f:
    digest=hashlib.sha256()
    for chunk in iter(lambda:f.read(2**20),b''): digest.update(chunk)
    summary['sha256']=digest.hexdigest()
with zipfile.ZipFile(args.apk) as z, (args.output/'routes.csv').open('w',encoding='utf-8-sig') as routes, (args.output/'regions.csv').open('w',encoding='utf-8-sig') as regions:
    write=csv.writer(routes,lineterminator='\n').writerow
    region=csv.writer(regions,lineterminator='\n').writerow
    write(['script',*rules])
    region(['scenario','index','id','name','level','parent','flags'])
    for name in sorted(z.namelist()):
        if name.endswith('.gguf'):
            info=z.getinfo(name)
            z.fp.seek(info.header_offset+26)
            offset=info.header_offset+30+sum(struct.unpack('<HH',z.fp.read(4)))
            z.fp.seek(offset)
            assert info.compress_type==0 and offset%32==0 and z.fp.read(4)==b'GGUF'
            summary['modelOffset']=offset
        if re.fullmatch(r'assets/public/[^/]+\.js',name):
            summary['files']+=1
            raw=z.read(name)
            path=repo/'web'/Path(name).name
            if path.exists():
                summary['compared']=summary.get('compared',0)+1
                if path.read_bytes()!=raw: summary['mismatch'].append(path.name)
            lines=raw.decode('utf8','replace').splitlines()
            found=[]
            for key,pattern in rules.items():
                rx=re.compile(pattern)
                hits=' '.join(str(i) for i,line in enumerate(lines,1) if rx.search(line))
                summary['matches'][key]+=bool(hits)
                found.append(hits)
            if any(found):write([path.name,*found])
        if not re.fullmatch(r'assets/public/bundled-scenarios/[^/]+\.json',name) or name.endswith('/manifest.json'):continue
        obj=json.loads(z.read(name))
        rows=(obj.get('map') or obj.get('mapData') or {}).get('regions',[])
        sid=obj.get('id',name)
        ids=collections.Counter(r.get('id') for r in rows)
        names=collections.Counter(r.get('name') for r in rows)
        counts=collections.Counter()
        for i,r in enumerate(rows):
            flags=[]
            if not r.get('id'): flags.append('emptyId')
            if ids[r.get('id')]>1: flags.append('duplicateId')
            if names[r.get('name')]>1: flags.append('sharedName')
            if not any(r.get(k) for k in ('geometry','path','d','points','coords','polygon')): flags.append('checkShape')
            if not r.get('adminBinding'):flags.append('checkBinding')
            if r.get('coarse'): flags.append('coarse')
            counts.update(flags)
            region([sid,i,r.get('id'),r.get('name'),r.get('level'),r.get('parentId'),' '.join(flags)])
        summary['scenarios'][sid]={'regions':len(rows),'flags':dict(counts)}
        del obj,rows
(args.output/'inventory.json').write_text(json.dumps(summary,indent=2,ensure_ascii=False)+'\n')
print(summary)
