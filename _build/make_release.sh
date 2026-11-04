#!/bin/bash
# Builds "Mystara Character Sheet" (Windows, portable folder) from this project.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/release/Mystara Character Sheet"
EXE="Mystara Character Sheet.exe"
# The version comes from package.json ("version"); the app shows it, and it names nothing else.
VERSION="$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['version'])" "$ROOT/package.json")"
ZIP="$ROOT/release/Mystara.Character.Sheet.zip"
mkdir -p "$ROOT/release"
# Stop before touching anything if the app is open (Windows locks the running exe and its DLLs).
if [ -f "$OUT/$EXE" ] && ! python3 -c "import sys; open(sys.argv[1], 'r+b').close()" "$OUT/$EXE" 2>/dev/null; then
    echo "The app is open: close Mystara Character Sheet and build again."; exit 1
fi
if [ -d "$OUT" ]; then rm -rf "$OUT.old"; mv "$OUT" "$OUT.old"; fi
rm -rf "$OUT.tmp"; mkdir -p "$OUT.tmp"
cp -r "$ROOT/node_modules/electron/dist/." "$OUT.tmp/"
rm -f "$OUT.tmp/electron.exe" "$OUT.tmp/resources/default_app.asar"
python3 "$ROOT/_build/patch_exe.py" "$ROOT/node_modules/electron/dist/electron.exe" "$OUT.tmp/$EXE" "$ROOT/_build/icons.json"
APP="$OUT.tmp/resources/app"
mkdir -p "$APP/dist/data" "$APP/src"
cp "$ROOT"/dist/*.js "$APP/dist/"
cp "$ROOT"/dist/data/*.js "$APP/dist/data/"
cp "$ROOT/src/index.html" "$ROOT/src/style.css" "$APP/src/"
cp -r "$ROOT/src/js" "$APP/src/js"
# The bundled fonts (Cinzel, EB Garamond, Uncial Antiqua), so the sheet looks the same offline.
cp -r "$ROOT/src/fonts" "$APP/src/fonts"
# Maps every player gets (the Known World and its gazetteer); the app copies them into the
# player's maps folder on first start (main.ts, installBundledMaps).
if [ -d "$ROOT/maps" ]; then cp -r "$ROOT/maps" "$APP/maps"; fi
cp "$ROOT/_build/mystara.ico" "$ROOT/_build/mystara.png" "$APP/"
# Saved characters live in %APPDATA%\Mystara Character Sheet (set in main.ts).
cat > "$APP/package.json" <<JSON
{
  "name": "dnd-sheet-app",
  "version": "$VERSION",
  "description": "Mystara (BECMI) character sheet",
  "main": "dist/main.js"
}
JSON
mv "$OUT.tmp" "$OUT"
rm -rf "$OUT.old"
echo "Built: $OUT/$EXE (version $VERSION)"
# The zip for a GitHub release: the "Mystara Character Sheet" folder, ready to unzip and run.
# Written in place (no delete needed), so an older zip of the same name is simply replaced.
python3 - "$OUT" "$ZIP" <<'PY'
import os, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
base = os.path.dirname(src)
n = 0
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for root, dirs, files in os.walk(src):
        dirs.sort()
        for f in sorted(files):
            full = os.path.join(root, f)
            z.write(full, os.path.relpath(full, base))
            n += 1
print(f"Zipped {n} files: {dst} ({os.path.getsize(dst) / 1048576:.0f} MB)")
PY
