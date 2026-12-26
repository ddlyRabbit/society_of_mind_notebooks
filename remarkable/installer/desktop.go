//go:build !tablet

package main

import (
	"archive/tar"
	"bufio"
	"embed"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
)

//go:embed kit/*
var kit embed.FS

const target = "root@10.11.99.1"
const probe = `set -eu
umask 077
m=$(cat /sys/devices/soc0/machine)
. /etc/os-release
printf '%s|%s\n' "$m" "$VERSION_ID"
IFS= read -r ok
[ "$ok" = proceed ] || exit 1
d=/home/root/.som-app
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
  echo 'System partition read-only. Shortcut lasts until reboot. Use option 6 again after reboot.'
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
systemctl is-active --quiet "$unit" || { echo 'Shortcut unavailable. Use option 2.' >&2; exit 1; }
echo 'Open the blank Open Notebooks document. Hold two fingers for one second and release.'
`

const stop = `if systemctl is-active --quiet som-notebooks.service; then systemctl stop som-notebooks.service; fi
systemctl start xochitl.service
`
const start = `systemctl is-active --quiet xochitl.service || { echo 'Exit Notebooks or recover the stock app first' >&2; exit 1; }
systemd-run --unit=som-notebooks --collect --property=ExecStopPost='/bin/systemctl start xochitl.service' "$d/launcher" "$m"
`
const install = `IFS= read -r app
IFS= read -r helper
systemctl is-active --quiet xochitl.service || exit 1
mkdir -p "$d"
cd "$d"
stage=$(mktemp -d ./stage.XXXXXX)
trap 'rm -rf "$stage"' EXIT
tar -xf - -C "$stage"
printf '%s  %s\n' "$app" "$stage/notebooks" "$helper" "$stage/launcher" | sha256sum -c -
chmod 700 "$stage/launcher" "$stage/notebooks"
"$stage/launcher" prepare "$stage" "$m"
mv -f "$stage/launcher" launcher
if systemctl is-active --quiet som-shortcut.service; then systemctl restart som-shortcut.service; fi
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
func session(action string) error {
	scripts := map[string]string{"1": install + start, "2": start, "3": stop, "4": disableShortcut + stop + "rm -rf /home/root/.som-app\n", "5": ":", "6": enableShortcut, "7": disableShortcut}
	script, ok := scripts[action]
	if !ok {
		return errors.New("cancelled")
	}
	cmd := exec.Command("ssh", "-F", "none", "-T", "-o", "ConnectTimeout=10", "-o", "StrictHostKeyChecking=ask", "-o", "ForwardAgent=no", "-o", "ClearAllForwardings=yes", target, probe+script)
	cmd.Stderr = os.Stderr
	in, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err = cmd.Start(); err != nil {
		return fmt.Errorf("install OpenSSH Client first: %w", err)
	}
	defer func() {
		in.Close()
		if cmd.ProcessState == nil {
			cmd.Process.Kill()
			cmd.Wait()
		}
	}()
	r := bufio.NewReader(out)
	line, err := r.ReadString('\n')
	if err != nil {
		return errors.New("could not identify tablet. Check cable, permissions and SSH login")
	}
	model, err := modelFor(line)
	if err != nil {
		return err
	}
	fmt.Println("Detected", model, "on OS 6.0.112")
	if _, err = fmt.Fprintln(in, "proceed"); err != nil {
		return err
	}
	if action == "1" {
		fmt.Println("Preparing verified transfer. Keep USB connected…")
		app, helper, err := payload(model)
		if err != nil {
			return err
		}
		if err = send(in, app, helper); err != nil {
			return err
		}
	}
	in.Close()
	io.Copy(os.Stdout, r)
	return cmd.Wait()
}
func main() {
	if len(os.Args) == 2 && os.Args[1] == "--version" {
		fmt.Println("Notebooks USB", build)
		return
	}
	input := bufio.NewScanner(os.Stdin)
	fmt.Println("Society of Mind • Notebooks for reMarkable 1 and 2")
	if publicKey == "" {
		fmt.Println("OFFLINE TEST KIT • No automatic updates. Use a backed-up test tablet only.")
	}
	fmt.Println(`Save your work, back up notes, unlock the tablet and connect by USB data cable.
Allow the accessory and local network access if prompted. Leave Wi-Fi off on the tablet for setup.
Check Settings → Help → Copyright and licenses → GPLv3 compliance for the SSH password.
Verify the tablet host key before accepting. Enter the password only at the SSH prompt.
Nothing appears while typing. No new key, administrator password or Developer Mode needed.

1  Install or repair and open (temporarily replaces the stock screen)
2  Open installed Notebooks
3  Restart the built-in reMarkable interface (keeps your notes)
4  Remove program files and return to stock (keep notes and account data)
5  Check connection only
6  Enable on-tablet shortcut (starts a helper at boot when supported)
7  Disable shortcut and remove its helper service

For 6, first install with 1 and exit. Create, open and close a blank notebook
named Open Notebooks in reMarkable. The helper reads document titles during
setup. Open that notebook, hold two fingers for 1 second and release to switch.
Enter a number or press Return to cancel.`)
	input.Scan()
	choice := strings.TrimSpace(input.Text())
	if choice == "4" {
		fmt.Println("Type REMOVE to confirm.")
		input.Scan()
		if input.Text() != "REMOVE" {
			choice = ""
		}
	}
	if err := session(choice); err != nil {
		fmt.Println("Stopped.", err)
	} else {
		fmt.Println("Command accepted. Check the tablet screen before unplugging. Use Exit to return to reMarkable.")
	}
	fmt.Println("Press Return to close.")
	input.Scan()
}
