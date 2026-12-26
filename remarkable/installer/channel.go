package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

const releases = "https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/"
const maxFile = 64 << 20

var build = "0"
var publicKey string // Injected at build time. Empty for offline trial kits.
type envelope struct{ Payload, Signature []byte }
type index struct {
	Build int
	OS    string
	Files map[string]string
}

func digest(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }
func verify(raw []byte, key string) (idx index, err error) {
	var e envelope
	k, _ := hex.DecodeString(key)
	if len(k) != ed25519.PublicKeySize || json.Unmarshal(raw, &e) != nil || !ed25519.Verify(k, e.Payload, e.Signature) {
		return idx, errors.New("invalid release signature")
	}
	if json.Unmarshal(e.Payload, &idx) != nil || idx.Build < 1 || idx.OS != "6.0.112" {
		return idx, errors.New("no compatible update for this OS")
	}
	return idx, nil
}
func fetch(url string, limit int64) ([]byte, error) {
	client := http.Client{Timeout: 90 * time.Second, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if req.URL.Scheme != "https" || len(via) > 5 {
			return errors.New("invalid redirect")
		}
		return nil
	}}
	resp, err := client.Get(url)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("download failed (%s)", resp.Status)
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if int64(len(b)) > limit {
		return nil, errors.New("download too large")
	}
	return b, err
}
func latest() (index, error) {
	b, err := fetch(releases+"remarkable-channel/stable.json", 65536)
	if err != nil {
		return index{}, err
	}
	return verify(b, publicKey)
}
func (idx index) download(name string) ([]byte, error) {
	b, err := fetch(fmt.Sprintf("%sremarkable-v1.0.%d/%s", releases, idx.Build, name), maxFile)
	if err != nil {
		return nil, err
	}
	if digest(b) != idx.Files[name] {
		return nil, errors.New("release checksum mismatch")
	}
	return b, nil
}
