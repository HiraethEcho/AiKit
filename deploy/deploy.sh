#!/usr/bin/env bash
# Legacy Bash entry: interactive resource picker or shared Python subcommand.
set -eu
core="$(dirname "$(realpath "${BASH_SOURCE[0]}")")/deploy.py"
case "${1-}" in
  list|doctor|scan|agents|gen|gen-lua|tui|--help|-h) exec python3 -B "$core" "$@" ;;
  deploy) shift ;;
esac
opts=(tui --picker fzf)
for arg in "$@"; do
  case "$arg" in
    --yolo|--dry-run|--global) opts+=("$arg") ;;
    -*) echo "Unknown option: $arg" >&2; exit 2 ;;
    *) opts+=(--project "$arg") ;;
  esac
done
exec python3 -B "$core" "${opts[@]}"
