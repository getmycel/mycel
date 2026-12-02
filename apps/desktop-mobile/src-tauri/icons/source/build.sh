#!/usr/bin/env bash
# Regenerate every app icon from mycel.svg (run from anywhere):
# - Tauri's set (desktop, Windows Store, Android legacy) from mycel.svg;
# - iOS from a full-bleed copy (iOS rounds the corners itself and fills
#   transparency with white);
# - the Android adaptive foreground: page and threads only, inside the
#   66/108 safe zone, on the green background colour.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tauri=$(cd "$here/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# Everything after the background rect is the artwork.
defs=$(sed -n '/<defs>/,/<\/defs>/p' "$here/mycel.svg")
art=$(sed -n '/<rect .*url(#bg)/,/<\/svg>/p' "$here/mycel.svg" | sed '1d;$d')

cat > "$tmp/full-bleed.svg" <<SVG
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
$defs
<rect width="1024" height="1024" fill="url(#bg)"/>
<g transform="translate(512 512) scale(1.12) translate(-432 -531)">$art</g>
</svg>
SVG
cat > "$tmp/foreground.svg" <<SVG
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
$defs
<g transform="translate(512 512) scale(0.74) translate(-432 -531)">$art</g>
</svg>
SVG

cd "$tauri/../.."
cargo tauri icon "$here/mycel.svg"
cargo tauri icon "$tmp/full-bleed.svg" -o "$tmp/out" > /dev/null
rm -rf "$tauri/icons/ios" && cp -r "$tmp/out/ios" "$tauri/icons/ios"

res="$tauri/gen/android/app/src/main/res"
for d in mdpi:108 hdpi:162 xhdpi:216 xxhdpi:324 xxxhdpi:432; do
  rsvg-convert -w "${d#*:}" -h "${d#*:}" "$tmp/foreground.svg" -o "$res/mipmap-${d%%:*}/ic_launcher_foreground.png"
done
sed -i 's|<color name="ic_launcher_background">.*</color>|<color name="ic_launcher_background">#2a6656</color>|' \
  "$res/values/ic_launcher_background.xml"
echo "icons regenerated"
