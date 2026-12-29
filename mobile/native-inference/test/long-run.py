"""Run alternating browser sessions, resuming only verified offline saves."""
import json, os, subprocess, sys, shutil, time, gzip
from pathlib import Path
from replay_guard import retryable,archive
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
    started=time.monotonic()
    work=root/f'run-{n}'
    marker=work/'verified.json'
    if marker.exists():
        saved=json.loads(marker.read_text())
        turns=saved['turns']
        start=n+(1 if kind=='fresh' else 2)
        assert 0<len(turns)<=batch and [v['turn'] for v in turns]==list(range(start+1,start+len(turns)+1))
        assert saved['checkpoint']['turn']==turns[-1]['turn']
        assert saved['file']==f"turn-{turns[-1]['turn']}.gz"
        with gzip.open(work/saved['file']) as source:
            while source.read(1024*1024):pass
        # Keep the interrupted report. Do not declare final completion on an incomplete run.
        if n+len(turns)<100:
            state.update(previous=n,file=saved['file'])
            state['turns']+=turns
            state['checkpoints'].append(saved['checkpoint'])
            write(report,state)
            return
    work.mkdir(exist_ok=True)
    mode='campaign-mock' if kind=='fresh' and not n else 'reload'
    env=dict(os.environ,START_ONLINE='1',INTERRUPT_OFFLINE='1',REQUIRE_ZERO_EGRESS='1',
             CAMPAIGN_TURNS=str(batch),CAMPAIGN_CHECKPOINT='1')
    env['CAMPAIGN_LEAN']='1'
    if n<2 or n==5:env['CAMPAIGN_PROFILE']='1'
    if n:
        env['CAMPAIGN_RESUME']=json.dumps(state['checkpoints'][-1])
    if mode=='reload':
        prior=state.get('previous',n-5)
        shutil.copyfile(root/f'run-{prior}'/state.get('file','checkpoint.gz') if n else old,work/'empty.save.json.gz')
    log=root/'run.log'
    with log.open('w') as f:
        subprocess.run(['node',script,web,'-','-','-','-',work,'empty',mode,'sc-tianqi7-1627'],
                       env=env,stdout=f,stderr=f,check=True)
    data=json.loads((work/f'empty.{mode}.json').read_text())
    assert data['completed'] and not data['errors'] and not data['external'] and not any(data['network'].values())
    assert len(data['turns'])==batch and data['checkpoint']['turn']==n+batch+(1 if kind=='fresh' else 2)
    with gzip.open(work/'checkpoint.gz') as source:
        while source.read(1024*1024):pass
    data['turns'][-1]['batchMs']=round((time.monotonic()-started)*1000)
    state['previous']=n
    state['file']='checkpoint.gz'
    state['turns']+=data['turns']
    state['checkpoints'].append(data['checkpoint'])
    state['completed']=len(state['turns'])==100
    write(report,state)
    print(kind,n+batch,flush=True)

failed=set()
for _ in range(100):
    for kind in ('fresh','legacy-retry'):
        if kind in failed:continue
        try:step(kind)
        except Exception as exc:
            if isinstance(exc,subprocess.CalledProcessError):
                try:
                    attempt=retryable(base/kind)
                    if attempt:
                        archive(base/kind,attempt)
                        print(kind,'recorded interruption after',attempt[2],flush=True)
                        continue
                except (OSError,EOFError,ValueError,IndexError,KeyError,TypeError):
                    pass
            failed.add(kind)
            with (base/kind/'run.log').open('a') as f:print(type(exc).__name__,file=f)
if failed or not all(json.loads((base/k/'empty.progress.json').read_text()).get('completed')
                     for k in ('fresh','legacy-retry')):sys.exit(1)
