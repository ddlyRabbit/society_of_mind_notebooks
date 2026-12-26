#!/bin/sh
# Deliberately not an installer. Run only an already-transferred, validated
# development candidate. No boot scripts, no firmware, no stock-note paths.
set -eu
[ "$#" -eq 2 ] && [ "$1" = "--temporary-session" ] || { echo "Usage: $0 --temporary-session <confirmed-model>"; exit 2; }
cd "$(dirname "$0")"
target="$2"
case "$target" in rm1) touch='rotate=180';; rm2) touch='rotate=180:invertx';; ferrari|chiappa|tatsu) touch='';; *) exit 2;; esac
grep -q "\"target\": \"$target\"" manifest.json || { echo 'Wrong model candidate'; exit 2; }
grep -q '6\.0\.112' /etc/os-release || { echo 'OS not verified for this candidate'; exit 2; }
expected=$(sed -n 's/.*"sha256": "\([a-f0-9]*\)".*/\1/p' manifest.json)
[ "${#expected}" -eq 64 ] || exit 2
printf '%s  %s\n' "$expected" som-notebooks | sha256sum -c -
# Preserve the stock service's previous state on every normal exit/signal.
# Hard power failure or SIGKILL requires the owner to restart xochitl normally.
was_active=0
if systemctl is-active --quiet xochitl; then was_active=1; fi
restore() { if [ "$was_active" -eq 1 ]; then systemctl start xochitl; fi; }
trap restore 0
trap 'exit 130' INT HUP TERM
if [ "$was_active" -eq 1 ]; then systemctl stop xochitl; fi
export QT_QUICK_BACKEND=epaper
export QT_QPA_EVDEV_TOUCHSCREEN_PARAMETERS="$touch"
./som-notebooks -platform epaper
