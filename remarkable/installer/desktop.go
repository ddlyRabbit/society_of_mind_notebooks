//go:build !tablet

package main

import (
	"archive/tar"
	"embed"
	"errors"
	"fmt"
	"io"
	"strings"
)

//go:embed kit/*
var kit embed.FS

const identify = `set -eu
umask 077
m=$(cat /sys/devices/soc0/machine)
. /etc/os-release
printf '%s|%s\n' "$m" "$VERSION_ID"
`
const probe = identify + `IFS= read -r ok
[ "$ok" = proceed ] || exit 1
d=/home/root/.som-app
`

// Read only real battery supplies. Unknown readings require explicit confirmation.
const batteryScript = `charge() {
  for supply in /sys/class/power_supply/*; do
    [ "$(cat "$supply/type" 2>/dev/null)" = Battery ] || continue
    pct=$(cat "$supply/capacity" 2>/dev/null) || continue
    case "$pct" in [0-9]|[1-9][0-9]|100) echo "$pct"; return;; esac
  done
  echo unknown
}
require_charge() {
  level=$(charge)
  if [ "$level" = unknown ]; then
    [ "$manual" = yes ] && return
  elif [ "$level" -ge 15 ]; then return
  fi
  echo "charge=$level" >&2
  exit 1
}
`

const inspect = identify + batteryScript + `charge
d=/home/root/.som-app
if [ -f "$d/setup-pending" ]; then
  echo pending
  if [ -s "$d/shortcut" ] && systemctl is-active --quiet som-shortcut.service; then echo armed; fi
  if [ -f /run/systemd/system/som-shortcut.service ]; then echo temporary; fi
fi
`

// Only the two-finger launcher sets this service description. A USB launch
// must never count as a successful shortcut test.
const verifyShortcut = `test -s "$d/shortcut"
systemctl is-active --quiet som-shortcut.service
systemctl is-active --quiet som-notebooks.service
[ "$(systemctl show som-notebooks.service -p Description --value)" = "NotebooksShortcut" ]
sleep 1
systemctl is-active --quiet som-notebooks.service
if systemctl is-active --quiet xochitl.service; then exit 1; fi
rm -f "$d/setup-pending"
`

const shortcutUnit = `[Unit]
Description=Society of Mind Notebooks shortcut
After=xochitl.service
RequiresMountsFor=/home/root/.som-app
ConditionPathExists=/home/root/.som-app/shortcut

[Service]
Type=exec
ExecStart=/home/root/.som-app/launcher watch
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=read-only
PrivateTmp=yes
UMask=0077

[Install]
WantedBy=multi-user.target
`
const servicePaths = `unit=som-shortcut.service
persist=/etc/systemd/system/$unit
runtime=/run/systemd/system/$unit
`
const disableShortcut = servicePaths + `for path in "$persist" "$runtime"; do
  if [ -e "$path" ] || [ -L "$path" ]; then
    grep -qxF 'ExecStart=/home/root/.som-app/launcher watch' "$path" || exit 1
    systemctl stop "$unit"
    if [ "$path" = "$persist" ]; then systemctl disable "$unit"; fi
    rm -f "$path"
  fi
done
systemctl daemon-reload
rm -f "$d/shortcut"
`

const enableShortcut = servicePaths + `systemctl is-active --quiet xochitl.service || { echo 'Exit Notebooks first.' >&2; exit 1; }
for path in "$persist" "$runtime"; do
  if [ -e "$path" ] || [ -L "$path" ]; then
    grep -qxF 'ExecStart=/home/root/.som-app/launcher watch' "$path" || exit 1
  fi
done
"$d/launcher" bind
path=$persist
if ! tmp=$(mktemp "$persist.XXXXXX" 2>/dev/null); then
  path=$runtime
  tmp=$(mktemp "$runtime.XXXXXX")
  echo 'System partition read-only. Shortcut lasts until reboot. Enable the shortcut again after reboot.'
fi
trap 'rm -f "$tmp"' EXIT
cat > "$tmp" <<'UNIT'
` + shortcutUnit + `UNIT
chmod 644 "$tmp"
mv -f "$tmp" "$path"
systemctl daemon-reload
if [ "$path" = "$persist" ]; then systemctl enable "$unit"; fi
systemctl restart "$unit"
sleep 1
systemctl is-active --quiet "$unit" || { echo 'Shortcut unavailable. Choose Open Notebooks over USB.' >&2; exit 1; }
echo 'Open the blank Open Notebooks document. Hold two fingers for one second and release.'
`

const stop = `if systemctl is-active --quiet som-notebooks.service; then systemctl stop som-notebooks.service; fi
systemctl start xochitl.service
`
const start = `[ ! -f "$d/setup-pending" ] || exit 1
systemctl is-active --quiet xochitl.service || { echo 'Exit Notebooks or recover the stock app first' >&2; exit 1; }
systemd-run --unit=som-notebooks --collect --property=ExecStopPost='/bin/systemctl start xochitl.service' "$d/launcher" "$m"
`
const install = batteryScript + `IFS= read -r manual
require_charge
IFS= read -r app
IFS= read -r helper
systemctl is-active --quiet xochitl.service || exit 1
mkdir -p "$d"
cd "$d"
stage=$(mktemp -d ./stage.XXXXXX)
trap 'rm -rf "$stage"' EXIT
tar -xf - -C "$stage"
printf '%s  %s\n' "$app" "$stage/notebooks" "$helper" "$stage/launcher" | sha256sum -c -
require_charge
chmod 700 "$stage/launcher" "$stage/notebooks"
"$stage/launcher" prepare "$stage" "$m"
touch "$d/setup-pending"
mv -f "$stage/launcher" launcher
if systemctl is-active --quiet som-shortcut.service; then systemctl stop som-shortcut.service; fi
`

func modelFor(line string) (string, error) {
	switch strings.TrimSpace(line) {
	case "reMarkable 1.0|6.0.112", "reMarkable 1|6.0.112":
		return "rm1", nil
	case "reMarkable 2.0|6.0.112", "reMarkable 2|6.0.112":
		return "rm2", nil
	}
	return "", fmt.Errorf("unverified device or OS %q. Only reMarkable 1/2 on OS 6.0.112 are supported", strings.TrimSpace(line))
}
func payload(model string) (app, helper []byte, err error) {
	if publicKey == "" {
		app, err = kit.ReadFile("kit/" + model)
		if err == nil {
			helper, err = kit.ReadFile("kit/launcher")
		}
		return
	}
	idx, err := latest()
	if err != nil {
		return nil, nil, err
	}
	app, err = idx.download(model)
	if err == nil {
		helper, err = idx.download("launcher")
	}
	return
}
func send(w io.Writer, app, helper []byte) error {
	if len(app) == 0 || len(helper) == 0 {
		return errors.New("empty package")
	}
	if _, err := fmt.Fprintln(w, digest(app)+"\n"+digest(helper)); err != nil {
		return err
	}
	tw := tar.NewWriter(w)
	for name, b := range map[string][]byte{"notebooks": app, "launcher": helper} {
		if err := tw.WriteHeader(&tar.Header{Name: name, Size: int64(len(b)), Mode: 0700}); err != nil {
			return err
		}
		if _, err := tw.Write(b); err != nil {
			return err
		}
	}
	return tw.Close()
}
