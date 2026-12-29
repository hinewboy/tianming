"""Host JNI selection test, no phone timings or cloud requests."""
import base64, json, subprocess, sys, time
from pathlib import Path

cp, apk, manifest = sys.argv[1:]
info = json.loads(Path(manifest).read_text())
assert Path(apk).stat().st_size == info["bytes"]
prompt = ("<|im_start|>system\n只答1<|im_end|>\n<|im_start|>user\n一<|im_end|>\n"
          "<|im_start|>assistant\n<think>\n\n</think>\n\n")
encoded = base64.b64encode(prompt.encode()).decode()
start = time.monotonic()
with subprocess.Popen(["java", "-cp", cp, "com.tianming.history.LocalInferencePlugin",
                       str(Path(cp).resolve() / "libtianming_local.so"), apk, str(info["offset"])],
                      stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as worker:
    for context in [2048,768,1024,3072,4096]:
        worker.stdin.write(f"2 1 20000 {encoded} {context} 0\n")
        worker.stdin.flush()
        line = worker.stdout.readline().strip()
        assert line.startswith("result:"), line
        answer = base64.b64decode(line[7:]).decode().strip()
        assert answer in ("0","1","2"), repr(answer)
        print(json.dumps(dict(context=context, answer=answer, hostElapsedMs=round(
            (time.monotonic()-start)*1000), includesStartup=context==2048)),flush=True)
        start = time.monotonic()
    worker.stdin.close()
    assert worker.wait(timeout=30)==0
