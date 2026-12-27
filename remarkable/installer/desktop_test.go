//go:build !tablet

package main

import (
	"bytes"
	"crypto/ed25519"
	"encoding/hex"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestSignature(t *testing.T) {
	pub, key, _ := ed25519.GenerateKey(nil)
	k := hex.EncodeToString(pub)
	raw, _ := json.Marshal(index{12, "6.0.112", map[string]string{"rm2": "digest"}})
	e := envelope{raw, ed25519.Sign(key, raw)}
	b, _ := json.Marshal(e)
	if idx, err := verify(b, k); err != nil || idx.Build != 12 {
		t.Fatal(err)
	}
	e.Payload[4] ^= 1
	b, _ = json.Marshal(e)
	if _, err := verify(b, k); err == nil {
		t.Fatal("tampered manifest accepted")
	}
}
func TestProbe(t *testing.T) {
	for _, line := range []string{"reMarkable 2.0|6.0.1120", "Paper Pro|6.0.112", "reMarkable 1.0|6.0.111", ""} {
		if _, err := modelFor(line); err == nil {
			t.Fatal(line)
		}
	}
	for _, line := range []string{"reMarkable 2.0|6.0.112", "reMarkable 1.0|6.0.112"} {
		if _, err := modelFor(line); err != nil {
			t.Fatal(err)
		}
	}
}
func TestRemote(t *testing.T) {
	// Use an isolated directory and shell stubs. No SSH connection or real service manager.
	dir := t.TempDir()
	script := strings.NewReplacer("systemd-run", "fake_start", "$(cat /sys/devices/soc0/machine)", "'reMarkable 2.0'", ". /etc/os-release", "VERSION_ID=6.0.112", "/home/root/.som-app", dir+"/app").Replace(probe + install)
	script = "systemctl() { :; }\nfake_start() { echo started; }\n" + script
	var input bytes.Buffer
	input.WriteString("proceed\nyes\n")
	if err := send(&input, []byte("app"), []byte("#!/bin/sh\ncp \"$2/notebooks\" installed\n")); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		data string
		pass bool
	}{{"", false}, {input.String()[:40], false}, {strings.Replace(input.String(), digest([]byte("app")), strings.Repeat("a", 64), 1), false}, {input.String(), true}} {
		cmd := exec.Command("sh", "-c", script)
		cmd.Dir = dir
		cmd.Stdin = strings.NewReader(test.data)
		out, err := cmd.CombinedOutput()
		installed, _ := os.ReadFile(filepath.Join(dir, "app", "installed"))
		if (err == nil) != test.pass || strings.Contains(string(out), "started") || (string(installed) == "app") != test.pass {
			t.Fatalf("%v %s", err, out)
		}
	}
}

func TestShortcutService(t *testing.T) {
	for _, persist := range []bool{true, false} {
		dir := t.TempDir()
		if persist {
			if err := os.Mkdir(dir+"/etc", 0700); err != nil {
				t.Fatal(err)
			}
		}
		if err := os.WriteFile(dir+"/launcher", []byte("#!/bin/sh\n[ \"$1\" = bind ]"), 0700); err != nil {
			t.Fatal(err)
		}
		run := func(script string) {
			s := strings.NewReplacer("/etc/systemd/system", dir+"/etc", "/run/systemd/system", dir).Replace(script)
			cmd := exec.Command("sh", "-ec", "d="+dir+"\nsystemctl() { :; }\nsleep() { :; }\n"+s)
			if out, err := cmd.CombinedOutput(); err != nil {
				t.Fatal(string(out), err)
			}
		}
		run(enableShortcut)
		path := dir + "/som-shortcut.service"
		if persist {
			path = dir + "/etc/som-shortcut.service"
		}
		if b, err := os.ReadFile(path); err != nil || string(b) != shortcutUnit {
			t.Fatal("unit", err)
		}
		run(disableShortcut)
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatal("failed removal")
		}
	}
}

func TestBatteryGate(t *testing.T) {
	dir := t.TempDir()
	for _, tc := range []struct {
		level         string
		manual, allow bool
	}{
		{"14", true, false}, {"14", false, false}, {"15", false, true}, {"100", false, true},
		{"", false, false}, {"", true, true}, {"bad", false, false}, {"101", false, false}, {"0", true, false},
	} {
		if err := os.WriteFile(dir+"/type", []byte("Battery\n"), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(dir+"/capacity", []byte(tc.level+"\n"), 0600); err != nil {
			t.Fatal(err)
		}
		script := strings.ReplaceAll(batteryScript, "/sys/class/power_supply/*", dir)
		manual := "no"
		if tc.manual {
			manual = "yes"
		}
		err := exec.Command("sh", "-ec", script+"manual="+manual+"; require_charge").Run()
		if (err == nil) != tc.allow {
			t.Errorf("device %+v: %v", tc, err)
		}
		report, err := parseReport("reMarkable 2.0|6.0.112\n" + tc.level + "\npending\narmed\ntemporary\n")
		if err != nil || !report.Pending || !report.Armed || !report.Temporary || chargeOK(report.Battery, tc.manual) != tc.allow {
			t.Errorf("desktop %+v: %v", tc, err)
		}
	}
}
func TestShortcutRequired(t *testing.T) {
	dir := t.TempDir()
	for _, ok := range []bool{false, true} {
		for _, name := range []string{"shortcut", "setup-pending"} {
			if err := os.WriteFile(dir+"/"+name, []byte("fixture"), 0600); err != nil {
				t.Fatal(err)
			}
		}
		source := "USB"
		if ok {
			source = "NotebooksShortcut"
		}
		script := "d=" + dir + "\nsleep() { :; }\nsystemctl() { if [ \"$1\" = show ]; then echo " + source + "; else [ \"$3\" != xochitl.service ]; fi; }\n" + verifyShortcut
		err := exec.Command("sh", "-ec", script).Run()
		_, pending := os.Stat(dir + "/setup-pending")
		if (err == nil) != ok || os.IsNotExist(pending) != ok {
			t.Fatal(ok, err, pending)
		}
	}
}

func TestDropDuringTransferCompletes(t *testing.T) {
	dir := t.TempDir()
	var data bytes.Buffer
	data.WriteString("proceed\nyes\n")
	if err := send(&data, []byte("test-app"), []byte("#!/bin/sh\ntouch applied\n")); err != nil {
		t.Fatal(err)
	}
	script := strings.NewReplacer("$(cat /sys/devices/soc0/machine)", "'reMarkable 1.0'", ". /etc/os-release", "VERSION_ID=6.0.112", "/home/root/.som-app", dir+"/app", "/sys/class/power_supply/*", dir).Replace(probe + install)
	// The first reading permits staging. Simulate a drop while tar is receiving.
	script = "systemctl() { :; }\ntar() { command tar \"$@\"; echo 14 > " + dir + "/capacity; }\n" + script
	for name, value := range map[string]string{"type": "Battery", "capacity": "15"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
	}
	cmd := exec.Command("sh", "-c", script)
	cmd.Dir = dir
	cmd.Stdin = &data
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatal(string(out), err)
	}
	level, err := os.ReadFile(dir + "/capacity")
	if err != nil || strings.TrimSpace(string(level)) != "14" {
		t.Fatal("fixture did not drop below threshold", err)
	}
	for _, name := range []string{"applied", "launcher", "setup-pending"} {
		if _, err := os.Stat(filepath.Join(dir, "app", name)); err != nil {
			t.Fatal(name, err)
		}
	}
}
