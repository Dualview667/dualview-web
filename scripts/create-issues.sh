#!/usr/bin/env bash
# Creates the GitHub issues described in docs/wave-issues.md.
# Issues whose title already exists (open or closed) are skipped, so it is safe to run again.
#
#   scripts/create-issues.sh [--repo owner/name] [--dry-run]
set -euo pipefail

repo="Dualview667/dualview-web"
dry_run=0
while [ $# -gt 0 ]; do
  case "$1" in
    --repo) repo="${2:?--repo needs owner/name}"; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    -h | --help) sed -n '2,5p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

source_file="$(cd "$(dirname "$0")/.." && pwd)/docs/wave-issues.md"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Split the backlog into one title, label and body file per "## " section.
awk -v dir="$work" '
  { sub(/\r$/, "") }
  /^## / { n++; base = sprintf("%s/%03d", dir, n); print substr($0, 4) > (base ".title"); next }
  n == 0 { next }
  /^- Complexity: / { split($0, part, " "); print "complexity:" tolower(part[3]) > (base ".labels"); next }
  /^- Type: / { split($0, part, " "); print "type:" tolower(part[3]) > (base ".labels"); next }
  /^### / { started = n }
  started == n { print > (base ".body") }
' "$source_file"

color_for() {
  case "$1" in
    complexity:trivial) echo c2e0c6 ;;
    complexity:medium) echo fbca04 ;;
    complexity:high) echo d93f0b ;;
    *) echo 1d76db ;;
  esac
}

existing="$work/existing"
: > "$existing"
if [ "$dry_run" -eq 0 ]; then
  command -v gh > /dev/null || { echo "the GitHub CLI (gh) is required" >&2; exit 1; }
  gh issue list --repo "$repo" --state all --limit 1000 --json title --jq '.[].title' > "$existing"
  cat "$work"/*.labels | sort -u | while read -r label; do
    gh label create "$label" --repo "$repo" --color "$(color_for "$label")" --force > /dev/null
  done
fi

created=0
skipped=0
for title_file in "$work"/*.title; do
  base="${title_file%.title}"
  title="$(cat "$title_file")"
  labels="$(paste -sd, "$base.labels")"
  if grep -Fxq -- "$title" "$existing"; then
    echo "skip (exists): $title"
    skipped=$((skipped + 1))
  elif [ "$dry_run" -eq 1 ]; then
    echo "would create in $repo: $title [$labels] ($(wc -l < "$base.body" | tr -d ' ') body lines)"
    created=$((created + 1))
  else
    gh issue create --repo "$repo" --title "$title" --label "$labels" --body-file "$base.body"
    created=$((created + 1))
  fi
done
echo "done: $created new, $skipped skipped"
