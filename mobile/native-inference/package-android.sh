#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 7 ]]; then
  echo "Usage: $0 BASELINE_APK MODEL_GGUF ENGINE_SO PLUGIN_DEX LLAMA_SOURCE OUTPUT_APK DOTPROD_SO" >&2
  exit 2
fi
: "${ANDROID_BUILD_TOOLS:?Point at Android build-tools 36.0.0 or newer}"
: "${TIANMING_KEYSTORE:?Point at the test signing keystore}"
: "${TIANMING_KEYSTORE_PASS:?Set the test keystore password}"
export TIANMING_KEYSTORE_PASS

repo=$(cd "$(dirname "$0")/../.." && pwd)
baseline=$(realpath "$1")
model=$(realpath "$2")
engine=$(realpath "$3")
dex=$(realpath "$4")
llama=$(realpath "$5")
output=$(realpath -m "$6")
dot=$(realpath "$7")
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
cd "$scratch"

printf '%s  %s\n' 47e1ca188abdb2915d57ce900f8f6dba9f5b69c5ea6b61d2091c5991aaec34f7 "$baseline" | sha256sum -c
printf '%s  %s\n' 27caeb0e4b999d92ce0a9fdbdd1a7ba5112908d9de125645883732274be2ea77 "$model" | sha256sum -c
mkdir -p assets/public/vendor/models lib/arm64-v8a
cp "$baseline" app.apk
cp "$dot" lib/arm64-v8a/libtianming_dot.so
cp "$dex" classes6.dex
cp "$engine" lib/arm64-v8a/libtianming_local.so
cp "$llama/LICENSE" assets/public/vendor/models/llama.cpp-LICENSE.txt
cp "${APACHE_LICENSE_FILE:-/usr/share/common-licenses/Apache-2.0}" assets/public/vendor/models/Qwen3-LICENSE.txt
ln -s "$model" assets/public/vendor/models/Qwen3.5-4B-Q4_K_S.gguf
source "$repo/mobile/native-inference/web-files.sh"
replace=(assets/capacitor.plugins.json)
add=(assets/capacitor.plugins.json classes6.dex assets/public/vendor/models/llama.cpp-LICENSE.txt assets/public/vendor/models/Qwen3-LICENSE.txt)
for name in "${web_files[@]}"; do
  cp "$repo/web/$name" "assets/public/$name"
  [[ "$name" == tm-campaign.js || "$name" == tm-relief.js || "$name" == tm-frontier.js || "$name" == tm-court-records.js || "$name" == tm-local-offices.js || "$name" == tm-event-memorials.js || "$name" == tm-local-inference.js || "$name" == tm-network-policy.js ]] || replace+=("assets/public/$name")
  add+=("assets/public/$name")
done
python3 - "$baseline" <<'PYTHON'
import json
from pathlib import Path
from zipfile import ZipFile
import sys
with ZipFile(sys.argv[1]) as archive:
    assert "classes5.dex" in archive.namelist() and "classes6.dex" not in archive.namelist()
    plugins = json.loads(archive.read("assets/capacitor.plugins.json"))
plugins.append({"pkg": "tianming-local-inference", "classpath": "com.tianming.history.LocalInferencePlugin"})
Path("assets/capacitor.plugins.json").write_text(json.dumps(plugins, indent=2))
PYTHON

"$ANDROID_BUILD_TOOLS/aapt" remove app.apk "${replace[@]}"
"$ANDROID_BUILD_TOOLS/aapt" add app.apk "${add[@]}"
zip -q -0 app.apk lib/arm64-v8a/libtianming_local.so lib/arm64-v8a/libtianming_dot.so assets/public/vendor/models/Qwen3.5-4B-Q4_K_S.gguf
"$ANDROID_BUILD_TOOLS/zipalign" -f -P 16 32 app.apk aligned.apk
"$ANDROID_BUILD_TOOLS/apksigner" sign --alignment-preserved true --ks "$TIANMING_KEYSTORE" --ks-pass env:TIANMING_KEYSTORE_PASS --v4-signing-enabled false --out "$output" aligned.apk
"$ANDROID_BUILD_TOOLS/apksigner" verify "$output"
"$ANDROID_BUILD_TOOLS/zipalign" -c -P 16 4 "$output"
python3 "$repo/mobile/scripts/audit-apk-assets.py" verify "$output" "$repo/mobile/apk-assets-1.3.5.3.json"
test "$(stat -c %s "$output")" -lt 4294967296

python3 - "$output" <<'PYTHON'
import sys, zipfile, struct
with zipfile.ZipFile(sys.argv[1]) as z:
    info = z.getinfo('assets/public/vendor/models/Qwen3.5-4B-Q4_K_S.gguf')
    assert info.compress_type == 0 and info.file_size == 2590430368
    z.fp.seek(info.header_offset + 26)
    offset = info.header_offset + 30 + sum(struct.unpack('<HH', z.fp.read(4)))
    z.fp.seek(offset)
    assert offset % 32 == 0 and z.fp.read(4) == b'GGUF'
    print('Embedded Qwen3.5 offset', offset)
PYTHON
