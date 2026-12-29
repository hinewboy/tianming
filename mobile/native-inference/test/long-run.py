"""Run alternating browser sessions, resuming only verified offline saves."""
import json, os, subprocess, sys, shutil
from pathlib import Path
web,old,base=map(Path,sys.argv[1:])
script=Path(__file__).with_name('replay.cjs')
def write(path,data):
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(data,indent=2))
    tmp.replace(path)

def step(kind):
    root=base/kind
    root.mkdir(parents=True,exist_ok=True)
    report=root/'empty.progress.json'
    state=json.loads(report.read_text()) if report.exists() else {'turns':[],'checkpoints':[]}
    n=len(state['turns'])
    if n>=100:return
    batch=min(5,100-n)
    work=root/f'run-{n}'
    work.mkdir(exist_ok=True)
    mode='campaign-mock' if kind=='fresh' and not n else 'reload'
    env=dict(os.environ,START_ONLINE='1',INTERRUPT_OFFLINE='1',REQUIRE_ZERO_EGRESS='1',
             CAMPAIGN_TURNS=str(batch),CAMPAIGN_CHECKPOINT='1')
    if n:
        env['CAMPAIGN_RESUME']=json.dumps(state['checkpoints'][-1])
    if mode=='reload':
        shutil.copyfile(root/f'run-{n-5}'/'checkpoint.gz' if n else old,work/'empty.save.json.gz')
    log=root/'run.log'
    with log.open('w') as f:
        subprocess.run(['node',script,web,'-','-','-','-',work,'empty',mode,'sc-tianqi7-1627'],
                       env=env,stdout=f,stderr=f,check=True)
    data=json.loads((work/f'empty.{mode}.json').read_text())
    assert data['completed'] and not data['errors'] and not data['external'] and not any(data['network'].values())
    assert len(data['turns'])==batch and data['checkpoint']['turn']==n+batch+(1 if kind=='fresh' else 2)
    state['turns']+=data['turns']
    state['checkpoints'].append(data['checkpoint'])
    state['completed']=len(state['turns'])==100
    write(report,state)
    print(kind,n+batch,flush=True)

failed=set()
for _ in range(20):
    for kind in ('fresh','legacy-retry'):
        if kind in failed:continue
        try:step(kind)
        except Exception as exc:
            failed.add(kind)
            with (base/kind/'run.log').open('a') as f:print(type(exc).__name__,file=f)
if failed:sys.exit(1)
