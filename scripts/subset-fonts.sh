#!/bin/sh
# Rebuilds the self-hosted fonts in static/fonts: Latin subset, weights 400-600 only.
# Needs fonttools with brotli (python3 -m pip install 'fonttools[woff]').
# Sources: @fontsource-variable/plus-jakarta-sans and @fontsource-variable/jetbrains-mono (OFL-1.1).
set -eu

SANS_VERSION=5.3.1
MONO_VERSION=5.3.1
OUT="$(cd "$(dirname "$0")/.." && pwd)/static/fonts"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cd "$WORK"

npm pack --silent "@fontsource-variable/plus-jakarta-sans@$SANS_VERSION" "@fontsource-variable/jetbrains-mono@$MONO_VERSION" >/dev/null
mkdir sans mono
tar xzf "fontsource-variable-plus-jakarta-sans-$SANS_VERSION.tgz" -C sans
tar xzf "fontsource-variable-jetbrains-mono-$MONO_VERSION.tgz" -C mono

# Basic Latin + Latin-1, punctuation, arrows and the keyboard symbols used in the UI.
UI="U+0020-007E,U+00A0-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2190-2193,U+2212,U+2215,U+2318,U+21E7,U+2325,U+25B8,U+FEFF,U+FFFD"
CODE="U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-201D,U+2026,U+2190-2193"

pyftsubset sans/package/files/plus-jakarta-sans-latin-wght-normal.woff2 --unicodes="$UI" \
	--layout-features='kern,liga,calt,tnum,ccmp,locl,mark' \
	--flavor=woff2 --output-file=sans-sub.woff2
pyftsubset mono/package/files/jetbrains-mono-latin-wght-normal.woff2 --unicodes="$CODE" \
	--layout-features='kern,zero' --flavor=woff2 --output-file=mono-sub.woff2

# Limit the weight axis to the range the UI uses.
fonttools varLib.instancer sans-sub.woff2 wght=400:600 -o sans-l.woff2 -q
fonttools varLib.instancer mono-sub.woff2 wght=400:600 -o mono-l.woff2 -q
python3 - <<'EOF'
from fontTools.ttLib import TTFont
for src, dst in [('sans-l.woff2', 'plus-jakarta-sans-wght-400-600-latin.woff2'), ('mono-l.woff2', 'jetbrains-mono-wght-400-600-latin.woff2')]:
    font = TTFont(src)
    font.flavor = 'woff2'
    font.save(dst)
EOF

rm -f "$OUT/inter-wght-400-600-latin.woff2" "$OUT/LICENSE-Inter.txt"
cp plus-jakarta-sans-wght-400-600-latin.woff2 jetbrains-mono-wght-400-600-latin.woff2 "$OUT/"
cp sans/package/LICENSE "$OUT/LICENSE-PlusJakartaSans.txt"
cp mono/package/LICENSE "$OUT/LICENSE-JetBrainsMono.txt"
ls -l "$OUT"
