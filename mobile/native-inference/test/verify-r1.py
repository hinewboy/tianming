"""Verify shipped R1 web overlay, embedded model and native binaries."""
from pathlib import Path
import hashlib
import re
import sys
import zipfile

repo = Path(__file__).resolve().parents[3]
with zipfile.ZipFile(sys.argv[1]) as archive:
    assert len(set(archive.namelist())) == len(archive.namelist())
    files = re.findall(r'[a-z0-9-]+\.(?:html|js)\b',
                       (repo/'mobile/native-inference/web-files.sh').read_text())
    assert 'index.html' in files and 'tm-local-inference.js' in files
    for file in files:
        assert archive.read('assets/public/'+file) == (repo/'web'/file).read_bytes(), file
    assert b'LocalInferencePlugin' in archive.read('classes6.dex')
    for suffix in ['local', 'dot']:
        data = archive.read('lib/arm64-v8a/libtianming_'+suffix+'.so')
        assert data[:4] == b'\x7fELF' and int.from_bytes(data[18:20],'little') == 183
        for method in ['generate','setCancelled','loadModel','previewBytes']:
            assert ('Java_com_tianming_history_LocalInferencePlugin_'+method).encode() in data
    digest = hashlib.sha256()
    with archive.open('assets/public/vendor/models/Qwen3.5-4B-Q4_K_S.gguf') as weights:
        for block in iter(lambda: weights.read(2**20), b''):
            digest.update(block)
    assert digest.hexdigest() == '27caeb0e4b999d92ce0a9fdbdd1a7ba5112908d9de125645883732274be2ea77'
    print('R1 verified',len(files),'web overlays, ARM64 JNI exports, plugin and GGUF hash')
