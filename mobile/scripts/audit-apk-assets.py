#!/usr/bin/env python3
"""Record a supplied APK's runtime assets or verify a new APK against that record."""

import argparse
import hashlib
import json
import re
import shutil
import sys
from tempfile import TemporaryDirectory
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

WEB_ROOT = "assets/public/"
LOCKED_ROOTS = ("assets/", "vendor/models/")
LOCKED_EXTENSIONS = {
    ".aac", ".avif", ".bin", ".flac", ".gguf", ".gif", ".glb", ".gltf",
    ".ico", ".jpeg", ".jpg", ".m4a", ".mesh", ".mp3", ".mp4", ".ogg",
    ".onnx", ".otf", ".png", ".svg", ".ttf", ".wav", ".webm", ".webp",
    ".woff", ".woff2",
}


def digest(stream):
    return hashlib.file_digest(stream, "sha256").hexdigest()


def locked(name):
    if name.startswith(WEB_ROOT):
        relative = name[len(WEB_ROOT):]
        return relative.startswith(LOCKED_ROOTS) or PurePosixPath(relative).suffix.lower() in LOCKED_EXTENSIONS
    return bool(re.fullmatch(r"res/(?:drawable|mipmap)[^/]*/(?:splash|ic_launcher)[^/]*\.(?:png|webp)", name))


def scan(path, existing=None):
    assets = {}
    with ZipFile(path, metadata_encoding="utf-8") as apk:
        entries = apk.infolist()
        if len({i.filename for i in entries}) != len(entries):
            raise ValueError("APK contains duplicate ZIP paths")
        for info in entries:
            name = info.filename
            if info.is_dir() or not (name.startswith(WEB_ROOT) or locked(name)):
                continue
            if existing is not None and name not in existing:
                continue
            record = {"bytes": info.file_size}
            if locked(name):
                with apk.open(info) as stream:
                    record["sha256"] = digest(stream)
            assets[name] = record
    if "assets/public/index.html" not in assets:
        raise ValueError("APK is missing the Capacitor Web entry point")
    return assets



def stage_web(apk_path, baseline, destination, overlay=None):
    """Assemble a fresh Web tree using the verified APK and built overrides."""
    if destination.exists() or destination.is_symlink():
        raise FileExistsError(f"Destination already exists: {destination}")
    with apk_path.open("rb") as stream:
        if digest(stream) != baseline["baseline_sha256"]:
            raise ValueError("Asset recovery requires the exact baseline APK")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destination.parent, prefix=".apk-web-") as temp:
        tree = Path(temp) / "web"
        tree.mkdir()
        with ZipFile(apk_path, metadata_encoding="utf-8") as apk:
            for name in baseline["assets"]:
                if not name.startswith(WEB_ROOT):
                    continue
                relative = PurePosixPath(name.removeprefix(WEB_ROOT))
                if relative.is_absolute() or ".." in relative.parts or not relative.parts:
                    raise ValueError(f"Unsafe archive path: {name}")
                target = tree.joinpath(*relative.parts)
                target.parent.mkdir(parents=True, exist_ok=True)
                with apk.open(name) as source, target.open("xb") as output:
                    shutil.copyfileobj(source, output)
        if overlay is not None:
            if not overlay.is_dir():
                raise NotADirectoryError(overlay)
            for source in sorted(overlay.rglob("*")):
                if source.is_symlink():
                    raise ValueError(f"Symlinks are not supported in the overlay: {source}")
                if source.is_dir():
                    continue
                relative = source.relative_to(overlay)
                name = WEB_ROOT + relative.as_posix()
                record = baseline["assets"].get(name, {})
                if "sha256" in record:
                    with source.open("rb") as stream:
                        if digest(stream) != record["sha256"]:
                            raise ValueError(f"Overlay would change a baseline asset: {name}")
                    continue
                target = tree / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, target)
        tree.rename(destination)
    print(f"Staged {sum(1 for name in baseline['assets'] if name.startswith(WEB_ROOT))} baseline Web files in {destination}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("snapshot", "verify", "stage-web"))
    parser.add_argument("apk", type=Path)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--destination", type=Path)
    parser.add_argument("--overlay", type=Path)
    args = parser.parse_args()
    if args.mode == "stage-web" and args.destination is None:
        parser.error("stage-web requires --destination")
    if args.mode != "stage-web" and (args.destination is not None or args.overlay is not None):
        parser.error("--destination and --overlay apply only to stage-web")
    size = args.apk.stat().st_size
    if args.mode == "snapshot":
        with args.apk.open("rb") as stream:
            sha = digest(stream)
        payload = {"format": 1, "baseline_bytes": size, "baseline_sha256": sha, "assets": scan(args.apk)}
        with args.manifest.open("x", encoding="utf-8") as stream:
            json.dump(payload, stream, ensure_ascii=False, sort_keys=True, indent=2)
            stream.write("\n")
        print(f"Recorded {len(payload['assets'])} assets, {size} APK bytes")
        return 0

    baseline = json.loads(args.manifest.read_text(encoding="utf-8"))
    if baseline.get("format") != 1:
        raise ValueError("Unknown asset manifest format")
    if args.mode == "stage-web":
        stage_web(args.apk, baseline, args.destination, args.overlay)
        return 0
    expected = baseline["assets"]
    actual = scan(args.apk, existing=expected)
    missing = sorted(expected.keys() - actual.keys())
    changed = sorted(name for name in expected.keys() & actual.keys()
                     if "sha256" in expected[name] and expected[name] != actual[name])
    if size < baseline["baseline_bytes"]:
        print(f"APK shrank from {baseline['baseline_bytes']} to {size} bytes", file=sys.stderr)
    for category, paths in (("missing", missing), ("changed binary asset", changed)):
        for name in paths:
            print(f"{category}: {name}", file=sys.stderr)
    if missing or changed or size < baseline["baseline_bytes"]:
        return 1
    print(f"PASS: {len(expected)} baseline asset paths, {size} APK bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
