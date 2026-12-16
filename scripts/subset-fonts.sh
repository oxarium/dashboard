#!/bin/sh
# Rebuilds the self-hosted fonts in static/fonts: Latin subset, only the weights the UI uses.
# Needs fonttools with brotli (python3 -m pip install 'fonttools[woff]').
# Sources (all OFL-1.1): @fontsource-variable/outfit (the UI), and the `geist` package by Vercel
# for Geist Serif (titles and standing numbers) and Geist Mono (ids and code).
set -eu

OUTFIT_VERSION=5.3.1
GEIST_VERSION=1.10.0
OUT="$(cd "$(dirname "$0")/.." && pwd)/static/fonts"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cd "$WORK"

npm pack --silent "@fontsource-variable/outfit@$OUTFIT_VERSION" "geist@$GEIST_VERSION" >/dev/null
mkdir sans geist
tar xzf "fontsource-variable-outfit-$OUTFIT_VERSION.tgz" -C sans
tar xzf "geist-$GEIST_VERSION.tgz" -C geist
G=geist/package/dist/fonts

# Basic Latin + Latin-1, punctuation, arrows and the keyboard symbols used in the UI.
UI="U+0020-007E,U+00A0-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2190-2193,U+2212,U+2215,U+2318,U+21E7,U+2325,U+25B8,U+FEFF,U+FFFD"
CODE="U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-201D,U+2026,U+2190-2193"

pyftsubset sans/package/files/outfit-latin-wght-normal.woff2 --unicodes="$UI" \
	--layout-features='kern,liga,calt,tnum,ccmp,locl,mark' \
	--flavor=woff2 --output-file=sans-sub.woff2
pyftsubset "$G/geist-serif/GeistSerif-Regular.woff2" --unicodes="$UI" \
	--layout-features='kern,liga,calt,tnum,lnum,ccmp,locl,mark' \
	--flavor=woff2 --output-file=serif-sub.woff2
pyftsubset "$G/geist-mono/GeistMono-Variable.woff2" --unicodes="$CODE" \
	--layout-features='kern,zero' --flavor=woff2 --output-file=mono-sub.woff2

# Limit the weight axis to the range the UI uses; the serif is a static regular.
fonttools varLib.instancer sans-sub.woff2 wght=400:600 -o sans-l.woff2 -q
cp serif-sub.woff2 serif-l.woff2
fonttools varLib.instancer mono-sub.woff2 wght=400:600 -o mono-l.woff2 -q
python3 - <<'EOF'
from fontTools.ttLib import TTFont
for src, dst in [('sans-l.woff2', 'outfit-wght-400-600-latin.woff2'), ('serif-l.woff2', 'geist-serif-400-latin.woff2'), ('mono-l.woff2', 'geist-mono-wght-400-600-latin.woff2')]:
    font = TTFont(src)
    font.flavor = 'woff2'
    font.save(dst)
EOF

rm -f "$OUT"/plus-jakarta-sans-*.woff2 "$OUT"/source-serif-4-*.woff2 "$OUT"/jetbrains-mono-*.woff2 \
	"$OUT/LICENSE-PlusJakartaSans.txt" "$OUT/LICENSE-SourceSerif4.txt" "$OUT/LICENSE-JetBrainsMono.txt"
cp outfit-wght-400-600-latin.woff2 geist-serif-400-latin.woff2 geist-mono-wght-400-600-latin.woff2 "$OUT/"
cp sans/package/LICENSE "$OUT/LICENSE-Outfit.txt"
cp geist/package/LICENSE.txt "$OUT/LICENSE-Geist.txt"
ls -l "$OUT"
