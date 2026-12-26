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
	script := strings.NewReplacer("systemd-run", "fake_start", "$(cat /sys/devices/soc0/machine)", "'reMarkable 2.0'", ". /etc/os-release", "VERSION_ID=6.0.112", "/home/root/.som-app", dir+"/app").Replace(probe + install + start)
	script = "systemctl() { :; }\nfake_start() { echo started; }\n" + script
	var input bytes.Buffer
	input.WriteString("proceed\n")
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
		if (err == nil) != test.pass || strings.Contains(string(out), "started") != test.pass || (string(installed) == "app") != test.pass {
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
