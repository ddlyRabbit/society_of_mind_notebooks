//go:build tablet

package main

import (
	"bytes"
	"crypto/ed25519"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
)

type testTransport map[string][]byte

func (tr testTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	data, ok := tr[r.URL.String()]
	code := 200
	if !ok {
		code = 404
	}
	return &http.Response{StatusCode: code, Body: io.NopCloser(bytes.NewReader(data))}, nil
}
func TestUpdateOfflineCorruptValidAndReplay(t *testing.T) {
	cwd, _ := os.Getwd()
	defer os.Chdir(cwd)
	if err := os.Chdir(t.TempDir()); err != nil {
		t.Fatal(err)
	}
	oldTransport, oldKey := http.DefaultTransport, publicKey
	defer func() { http.DefaultTransport = oldTransport; publicKey = oldKey }()
	pub, priv, _ := ed25519.GenerateKey(nil)
	publicKey = hex.EncodeToString(pub)
	data := []byte("#!/bin/sh\nexit 0\n")
	raw, _ := json.Marshal(index{5, "6.0.112", map[string]string{"rm2": digest(data)}})
	manifest, _ := json.Marshal(envelope{raw, ed25519.Sign(priv, raw)})
	tr := testTransport{}
	http.DefaultTransport = tr
	var s state
	s.stage("rm2", 4, []byte("older"))
	if !strings.Contains(s.update(), "Wi-Fi") || s.Current.Build != 4 {
		t.Fatal("offline")
	}
	tr[releases+"remarkable-channel/stable.json"] = manifest
	url := releases + "remarkable-v1.0.5/rm2"
	tr[url] = []byte("damaged")
	if !strings.Contains(s.update(), "failed") || s.Current.Build != 4 {
		t.Fatal("corrupt")
	}
	tr[url] = data
	if s.update() != "Updated to 1.0.5" || s.Current.Build != 5 || s.Previous.Build != 4 {
		t.Fatal("update")
	}
	if s.update() != "Up to date" {
		t.Fatal("replay")
	}
	if e := s.Current.run("rm2", ""); e != nil {
		t.Fatal(e)
	}
}
