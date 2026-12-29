"""Read-only audit of closed campaign batches. Never export save contents."""
import argparse
import filecmp
import gzip
import json
from pathlib import Path


def require(ok, message):
    if not ok:
        raise ValueError(message)


def audit(root, offset, final):
    state = json.loads((root / 'empty.progress.json').read_text())
    turns = state['turns']
    n = len(turns)
    require(0 < n <= 100 and bool(state.get('completed')) == (n == 100), 'completion flag')
    require(not final or n == 100, 'campaign unfinished')
    for i, row in enumerate(turns, offset + 1):
        require(row['turn'] == row['last'] == i, f'turn sequence at {i}')
    start = 0
    prior = None
    for cp in state['checkpoints']:
        end = cp['turn'] - offset
        require(start < end <= min(n, start + 5), f'batch boundary at {start}')
        folder = root / f'run-{start}'
        if prior:
            require(filecmp.cmp(prior, folder / 'empty.save.json.gz', shallow=False),
                    f'reload input differs at {start}')
        source = folder / 'checkpoint.gz'
        if not source.exists():
            marker = json.loads((folder / 'verified.json').read_text())
            require(marker['checkpoint'] == cp and marker['turns'] == turns[start:end],
                    f'recovery mismatch at {start}')
            source = folder / f"turn-{cp['turn']}.gz"
        with gzip.open(source) as stream:
            while stream.read(1024 * 1024):
                pass
        prior = source
        start = end
    require(start == n, 'missing checkpoint')
    return dict(settlements=n, batches=len(state['checkpoints']), completed=n == 100)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('root', type=Path)
    parser.add_argument('--final', action='store_true')
    args = parser.parse_args()
    for name, offset in [('fresh', 1), ('legacy-retry', 2)]:
        print(name, audit(args.root / name, offset, args.final))
