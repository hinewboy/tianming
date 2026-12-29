"""Archive one stalled browser attempt. Never retry a game integrity failure."""
import gzip
import json
import shutil
from pathlib import Path

def retryable(root):
    state=json.loads((root/'empty.progress.json').read_text())
    n=len(state['turns'])
    folder=root/f'run-{n}'
    path=next(folder.glob('empty.*.json'),None)
    if not path or not (root/'run.log').exists():
        return None
    report=json.loads(path.read_text())
    log=(root/'run.log').read_text()
    first=log.splitlines()[0] if log else ''
    if not first.startswith(('Error: Turn returned idle without committing after ',
                             'page.waitForTimeout: Target page, context or browser has been closed',
                             'page.evaluate: Target page, context or browser has been closed')):
        return None
    if ('endTurn error:' in log or report.get('errors') or report.get('external')
        or report.get('nativeAttempts') or report.get('sockets') or any(report.get('network',{}).values())):
        return None
    waiting=report.get('waiting',{})
    if report.get('storage',{}).get('error'):return None
    if waiting.get('commit') or waiting.get('busy'):
        return None
    marker=folder/'verified.json'
    saved=json.loads(marker.read_text()) if marker.exists() else {'turns':[]}
    if saved['turns']!=report.get('turns') or len(saved['turns'])>5:
        return None
    count=n+len(saved['turns'])
    if count>=100 or (root/f'interruption-{count}').exists():
        return None
    if marker.exists():
        cp=saved['checkpoint']
        if saved['file']!=f"turn-{cp['turn']}.gz":return None
        source=folder/saved['file']
    else:
        cp=state['checkpoints'][-1]
        source=folder/'empty.save.json.gz'
    if cp['turn']!=count+(1 if root.name=='fresh' else 2):return None
    with gzip.open(source) as f:
        while f.read(1024*1024):pass
    return folder,path,count

def archive(root,attempt):
    folder,path,count=attempt
    dest=root/f'interruption-{count}'
    dest.mkdir(mode=0o700)
    for f in (path,root/'run.log',folder/'verified.json'):
        if f.exists():shutil.copyfile(f,dest/f.name)
    (root/'run.log').write_text('')
