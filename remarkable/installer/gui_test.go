//go:build !tablet

package main

import (
	"bufio"
	"bytes"
	"crypto/ed25519"
	"errors"
	"fmt"
	"golang.org/x/crypto/ssh"
	"net"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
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
func mockTablet(t *testing.T) string {
	t.Helper()
	_, key, _ := ed25519.GenerateKey(nil)
	signer, _ := ssh.NewSignerFromKey(key)
	cfg := &ssh.ServerConfig{PasswordCallback: func(c ssh.ConnMetadata, p []byte) (*ssh.Permissions, error) {
		if c.User() == "root" && string(p) == "fixture" {
			return nil, nil
		}
		return nil, errors.New("denied")
	}}
	cfg.AddHostKey(signer)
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
					supported := body.Command == identify || body.Command == probe+start
					req.Reply(supported, nil)
					if !supported {
						return
					}
					fmt.Fprintln(stream, "reMarkable 2.0|6.0.112")
					if body.Command != identify {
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
	w.address = mockTablet(t)
	if _, err = w.perform(request{Action: "find"}); err == nil || !strings.Contains(err.Error(), "changed") {
		t.Fatal("changed key accepted", err)
	}
}
