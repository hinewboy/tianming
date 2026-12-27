#!/usr/bin/env bash
# Use a trusted APK and an empty output directory outside the source tree.
set -euo pipefail
if [[ $# != 4 ]]; then
  echo "Usage: $0 APK HOST_CLASSES HOST_LIB OUTPUT" >&2
  exit 2
fi
testdir=$(cd "$(dirname "$0")" && pwd)
apk=$(realpath "$1")
out=$(realpath -m "$4")
mkdir "$out"
python3 "$testdir/inventory.py" "$apk" "$out"
offset=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["modelOffset"])' "$out/inventory.json")
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
unzip -q "$apk" 'assets/public/*' -x '*.gguf' -d "$stage"
status=0
for profile in empty saved; do
  args=("$stage/assets/public" "$apk" "$offset" "$2" "$3" "$out" "$profile")
  timeout 360 node "$testdir/replay.cjs" "${args[@]}" || status=1
  if [[ -s "$out/$profile.save.json.gz" ]]; then
    timeout 180 node "$testdir/replay.cjs" "${args[@]}" reload || status=1
  else
    status=1
  fi
  if [[ "$profile" == saved ]]; then
    timeout 240 node "$testdir/replay.cjs" "${args[@]}" fault || status=1
  fi
done
node "$testdir/check-w01.cjs" "$out" || status=1
exit "$status"
