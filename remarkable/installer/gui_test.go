//go:build !tablet

package main

import (
	"bufio"
	"bytes"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"errors"
	"fmt"
	"net"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/knownhosts"
)

func TestLocalOnly(t *testing.T) {
	w := &wizard{host: "127.0.0.1:39999", token: "test"}
	for _, tc := range []struct {
		host, origin, key string
		code              int
	}{
		{w.host, "https://example.org", "test", 403},
		{"example.org", "http://" + w.host, "test", 403},
		{w.host, "http://" + w.host, "", 403},
		{w.host, "http://" + w.host, "test", 200},
	} {
		r := httptest.NewRequest("POST", "http://"+tc.host+"/action", strings.NewReader(`{"Action":"info"}`))
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("X-Setup", tc.key)
		out := httptest.NewRecorder()
		w.ServeHTTP(out, r)
		if out.Code != tc.code {
			t.Fatal(tc, out.Code)
		}
	}
	if _, err := w.perform(request{Action: "remove"}); err == nil {
		t.Fatal("missing confirmation accepted")
	}
	var buf bytes.Buffer
	writer := progressWriter{Writer: &buf, total: 100000, value: &w.percent}
	writer.Write(make([]byte, 75000))
	if w.percent.Load() != 75 {
		t.Fatal("wrong progress")
	}
	writer.Write(make([]byte, 25200))
	if w.percent.Load() != 100 {
		t.Fatal("progress overflow")
	}
}

// Serve just the expected commands on a loopback fixture. Never execute shell code.
func mockTablet(t *testing.T, keys ...ssh.Signer) string {
	t.Helper()
	if len(keys) == 0 {
		keys = append(keys, hostKey(t, "ed25519"))
	}
	cfg := &ssh.ServerConfig{PasswordCallback: func(c ssh.ConnMetadata, p []byte) (*ssh.Permissions, error) {
		if c.User() == "root" && string(p) == "fixture" {
			return nil, nil
		}
		return nil, errors.New("denied")
	}}
	for _, key := range keys {
		cfg.AddHostKey(key)
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { l.Close() })
	go func() {
		for {
			client, err := l.Accept()
			if err != nil {
				return
			}
			go func() {
				defer client.Close()
				conn, channels, msgs, err := ssh.NewServerConn(client, cfg)
				if err != nil {
					return
				}
				defer conn.Close()
				go ssh.DiscardRequests(msgs)
				for ch := range channels {
					stream, requests, e := ch.Accept()
					if e != nil {
						return
					}
					req := <-requests
					if req == nil {
						return
					}
					var body struct{ Command string }
					ssh.Unmarshal(req.Payload, &body)
					supported := body.Command == inspect || body.Command == probe+start
					req.Reply(supported, nil)
					if !supported {
						return
					}
					fmt.Fprintln(stream, "reMarkable 2.0|6.0.112")
					if body.Command != inspect {
						line, _ := bufio.NewReader(stream).ReadString('\n')
						if line != "proceed\n" {
							return
						}
					}
					stream.SendRequest("exit-status", false, ssh.Marshal(struct{ Status uint32 }{0}))
					stream.Close()
				}
			}()
		}
	}()
	return l.Addr().String()
}
func TestGuidedConnection(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	w := wizard{address: mockTablet(t), pinFile: filepath.Join(t.TempDir(), "pin")}
	defer w.disconnect()
	r, err := w.perform(request{Action: "find"})
	if err != nil || r.Fingerprint == "" {
		t.Fatal(r, err)
	}
	login := request{Action: "login", Password: "fixture", Trust: "other"}
	if _, err = w.perform(login); err == nil {
		t.Fatal("wrong identity accepted")
	}
	login.Trust = r.Fingerprint
	r, err = w.perform(login)
	if err != nil || r.Model != "rm2" {
		t.Fatal(r, err)
	}
	if _, err = w.perform(request{Action: "open", Confirm: "open"}); err != nil {
		t.Fatal(err)
	}
	first := w.address
	w.address = mockTablet(t)
	other, err := w.perform(request{Action: "find"})
	if err != nil || !other.Changed || other.Fingerprint == "" {
		t.Fatal("changed key not reported", other, err)
	}
	login.Trust = other.Fingerprint
	if _, err = w.perform(login); err == nil || w.client != nil {
		t.Fatal("changed key accepted without a word")
	}
	login.Confirm = "trust"
	if _, err = w.perform(login); err != nil {
		t.Fatal(err)
	}
	// Both tablets are known now, and take turns without another question.
	for _, address := range []string{first, w.address} {
		w.address = address
		if r, err = w.perform(request{Action: "find"}); err != nil || r.Changed {
			t.Fatal("known tablet questioned", r, err)
		}
		if _, err = w.perform(request{Action: "login", Password: "fixture", Trust: r.Fingerprint}); err != nil {
			t.Fatal(err)
		}
	}
}

func hostKey(t *testing.T, kind string) ssh.Signer {
	t.Helper()
	var key any
	var err error
	switch kind {
	case "rsa":
		key, err = rsa.GenerateKey(rand.Reader, 2048)
	case "ecdsa":
		key, err = ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	default:
		_, key, err = ed25519.GenerateKey(nil)
	}
	if err != nil {
		t.Fatal(err)
	}
	signer, err := ssh.NewSignerFromKey(key)
	if err != nil {
		t.Fatal(err)
	}
	return signer
}

// The computer's own SSH records often hold only one of the keys a tablet offers.
func TestComputerRecords(t *testing.T) {
	rsaKey, edKey, ecKey := hostKey(t, "rsa"), hostKey(t, "ed25519"), hostKey(t, "ecdsa")
	for _, tc := range []struct {
		name    string
		saved   []ssh.Signer
		offers  []ssh.Signer
		changed bool
	}{
		{"nothing saved", nil, []ssh.Signer{rsaKey, edKey}, false},
		{"ed25519 saved, RSA offered too", []ssh.Signer{edKey}, []ssh.Signer{rsaKey, ecKey, edKey}, false},
		{"RSA saved, ed25519 offered too", []ssh.Signer{rsaKey}, []ssh.Signer{edKey, rsaKey}, false},
		{"ECDSA saved", []ssh.Signer{ecKey}, []ssh.Signer{edKey, ecKey}, false},
		{"all saved", []ssh.Signer{rsaKey, ecKey, edKey}, []ssh.Signer{rsaKey, ecKey, edKey}, false},
		{"another key of the same type", []ssh.Signer{edKey}, []ssh.Signer{rsaKey, hostKey(t, "ed25519")}, true},
		{"another RSA key", []ssh.Signer{rsaKey}, []ssh.Signer{hostKey(t, "rsa")}, true},
		{"no key of the saved type", []ssh.Signer{edKey}, []ssh.Signer{rsaKey}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			home := t.TempDir()
			t.Setenv("HOME", home)
			t.Setenv("USERPROFILE", home)
			w := wizard{address: mockTablet(t, tc.offers...), pinFile: filepath.Join(home, "pin")}
			defer w.disconnect()
			var records strings.Builder
			for _, key := range tc.saved {
				fmt.Fprintln(&records, knownhosts.Line([]string{w.address}, key.PublicKey()))
			}
			os.Mkdir(filepath.Join(home, ".ssh"), 0700)
			os.WriteFile(filepath.Join(home, ".ssh", "known_hosts"), []byte(records.String()), 0600)
			r, err := w.perform(request{Action: "find"})
			if err != nil || r.Changed != tc.changed || r.Fingerprint == "" {
				t.Fatal(r, err)
			}
			login := request{Action: "login", Password: "fixture", Trust: r.Fingerprint}
			if _, err = w.perform(login); (err != nil) != tc.changed {
				t.Fatal("sign-in", err)
			}
			if tc.changed {
				if _, err = os.Stat(w.pinFile); err == nil {
					t.Fatal("a refused tablet was remembered")
				}
				login.Confirm = "trust"
				if _, err = w.perform(login); err != nil {
					t.Fatal(err)
				}
			}
			// Known from now on, whatever else the tablet offers.
			if r, err = w.perform(request{Action: "find"}); err != nil || r.Changed {
				t.Fatal("not remembered", r, err)
			}
		})
	}
}

// The first test builds saved a fingerprint without its type.
func TestOldPin(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	key := hostKey(t, "ed25519")
	w := wizard{address: mockTablet(t, key), pinFile: filepath.Join(t.TempDir(), "pin")}
	os.WriteFile(w.pinFile, []byte(ssh.FingerprintSHA256(key.PublicKey())), 0600)
	if r, err := w.perform(request{Action: "find"}); err != nil || r.Changed {
		t.Fatal(r, err)
	}
	w.address = mockTablet(t)
	if r, err := w.perform(request{Action: "find"}); err != nil || !r.Changed {
		t.Fatal("another tablet passed", r, err)
	}
}
