#!/usr/bin/env bash
# Run after any change in web/. Rebuilds the list of files the web version keeps for offline use.
# The two large downloaded runtimes must not be in the list, so they step aside for a moment.
set -euo pipefail
cd "$(dirname "$0")/.."; aside="$(mktemp -d)"
trap 'for d in "$aside"/*; do [ -e "$d" ] && mv "$d" web/vendor/; done; rmdir "$aside"' EXIT
for d in meeting-qwen meeting-asr; do [ ! -e "web/vendor/$d" ] || mv "web/vendor/$d" "$aside/"; done
node scripts/pwa-shell-assets.mjs
