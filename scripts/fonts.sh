#!/usr/bin/env bash
# Fills the font store at fonts/store/: each file fonts/files.txt names, from
# CTAN, plus fonts/index.json. What the store is and how to change it:
# fonts/README.md.
#
#     scripts/fonts.sh
#
# Files already present that are fonts are kept, so reruns only fetch what's
# new or broken. Needs bash, curl and od.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
store="$root/fonts/store"
mkdir -p "$store"

# Whether a file starts like a font (OpenType CFF, TrueType, or a collection).
# Some CTAN mirrors answer with an HTML bot check and status 200, which must
# never end up in the store.
is_font() {
  case "$(od -An -tx1 -N4 "$1" 2>/dev/null | tr -d ' \n')" in
    4f54544f | 74727565 | 74746366 | 00010000) return 0 ;;
    *) return 1 ;;
  esac
}

# mirrors.ctan.org sends each request to some mirror: retry bad answers and
# failed connections, since the next attempt usually lands on another mirror.
# Each attempt has a time limit: a mirror that stalls mid-download once held
# CI for over half an hour.
fetch() {
  local path="$1" target="$2" attempt
  for attempt in 1 2 3 4 5 6; do
    if curl -fsSL --max-time 30 -o "$target.part" "https://mirrors.ctan.org/fonts/$path" && is_font "$target.part"; then
      mv "$target.part" "$target"
      return 0
    fi
    sleep "$attempt"
  done
  rm -f "$target.part"
  echo "fonts: $path: no font after 6 attempts" >&2
  return 1
}
export -f is_font fetch

missing=()
while read -r path; do
  [[ -z "$path" || "$path" == \#* ]] && continue
  target="$store/${path##*/}"
  is_font "$target" || missing+=("$path" "$target")
done <"$root/fonts/files.txt"

# A few downloads at a time, each to whichever mirror it's sent to.
if ((${#missing[@]})); then
  printf '%s\0' "${missing[@]}" | xargs -0 -n 2 -P 8 bash -c 'fetch "$1" "$2"' _
fi
cp "$root/fonts/index.json" "$store/index.json"
echo "fonts: $(grep -cv '^\(#\|$\)' "$root/fonts/files.txt") files, $((${#missing[@]} / 2)) fetched → $store"
