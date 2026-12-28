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
if [[ ${W02_OVERLAY:-0} == 1 ]]; then
  source "$testdir/../web-files.sh"
  for file in "${web_files[@]}"; do
    cp "$testdir/../../../web/$file" "$stage/assets/public/$file"
  done
  export REQUIRE_ZERO_EGRESS=1
fi
status=0
for profile in empty saved; do
  if [[ ${REQUIRE_ZERO_EGRESS:-0} == 1 ]]; then
    export START_ONLINE=0
    if [[ $profile == saved ]]; then export START_ONLINE=1; fi
  fi
  args=("$stage/assets/public" "$apk" "$offset" "$2" "$3" "$out" "$profile")
  timeout 360 node "$testdir/replay.cjs" "${args[@]}" || status=1
  if [[ -s "$out/$profile.save.json.gz" ]]; then
    START_ONLINE=0 timeout 240 node "$testdir/replay.cjs" "${args[@]}" reload || status=1
  else
    status=1
  fi
  if [[ "$profile" == saved ]]; then
    timeout 240 node "$testdir/replay.cjs" "${args[@]}" fault || status=1
  fi
done
node "$testdir/check-w01.cjs" "$out" || status=1
exit "$status"
