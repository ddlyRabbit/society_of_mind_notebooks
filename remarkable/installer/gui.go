//go:build !tablet

package main

import (
	"bufio"
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/subtle"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/knownhosts"
)

//go:embed setup.html
var page []byte

const usb = "10.11.99.1:22"

type wizard struct {
	sync.Mutex
	percent                                           atomic.Int64
	address, host, token, pinFile, fingerprint, model string
	client                                            *ssh.Client
	changed                                           bool     // not the tablet this computer knows
	algorithms                                        []string // key types the tablet was asked for
	done                                              chan struct{}
	idle                                              *time.Timer
}
type request struct {
	Action, Password, Trust, Confirm string
	Manual                           bool
}
type reply struct {
	Battery *int `json:"battery,omitempty"`
	Pending bool `json:"pending,omitempty"`
	Armed   bool `json:"armed,omitempty"`

	Percent     int64  `json:"percent"`
	Error       string `json:"error,omitempty"`
	Fingerprint string `json:"fingerprint,omitempty"`
	Changed     bool   `json:"changed,omitempty"`
	Model       string `json:"model,omitempty"`
	Temporary   bool   `json:"temporary,omitempty"`
	Trial       bool   `json:"trial,omitempty"`
}

func (w *wizard) disconnect() {
	if w.client != nil {
		w.client.Close()
		w.client = nil
	}
	w.model = ""
	w.fingerprint = ""
	w.changed = false
	w.algorithms = nil
}

// pins reads the tablets confirmed on this computer: a fingerprint and its key type on each line.
// The first test builds saved one fingerprint without the type.
func (w *wizard) pins() (map[string]string, error) {
	raw, err := os.ReadFile(w.pinFile)
	if err != nil && !os.IsNotExist(err) {
		return nil, errors.New("Could not read the saved tablet identity.")
	}
	saved := map[string]string{}
	for _, line := range strings.Split(string(raw), "\n") {
		if part := strings.Fields(line); len(part) > 0 {
			saved[part[0]] = strings.Join(part[1:], "")
		}
	}
	return saved, nil
}

// pin remembers one more tablet. Those confirmed earlier stay, so two tablets can take turns.
func (w *wizard) pin(fingerprint, kind string) error {
	saved, err := w.pins()
	if err != nil {
		return err
	}
	saved[fingerprint] = kind
	var out strings.Builder
	for fp, kind := range saved {
		fmt.Fprintln(&out, strings.TrimSpace(fp+" "+kind))
	}
	if err = os.MkdirAll(filepath.Dir(w.pinFile), 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(w.pinFile), "tablet-host-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.WriteString(out.String())
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), w.pinFile)
}

// knownKeys lists the keys that the computer's own SSH records hold for the tablet's address.
func knownKeys(addr string, remote net.Addr) ([]ssh.PublicKey, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, err
	}
	path := filepath.Join(home, ".ssh", "known_hosts")
	if _, err = os.Stat(path); os.IsNotExist(err) {
		return nil, nil
	}
	check, err := knownhosts.New(path)
	if err != nil {
		return nil, errors.New("Could not verify the computer’s known SSH devices.")
	}
	// A key nobody has makes the package name the ones it expected.
	public, _, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	probe, err := ssh.NewPublicKey(public)
	if err != nil {
		return nil, err
	}
	var unknown *knownhosts.KeyError
	if err = check(addr, remote, probe); !errors.As(err, &unknown) {
		return nil, errors.New("Could not verify the computer’s known SSH devices.")
	}
	var keys []ssh.PublicKey
	for _, want := range unknown.Want {
		keys = append(keys, want.Key)
	}
	return keys, nil
}

// expected names the key types to ask the tablet for. A tablet offers several keys, and only one
// of the type that was saved can be compared. Without a record, any type will do.
func (w *wizard) expected(addr string, remote net.Addr) ([]string, error) {
	saved, err := w.pins()
	if err != nil {
		return nil, err
	}
	kinds := map[string]bool{}
	for _, kind := range saved {
		if kind != "" {
			kinds[kind] = true
		}
	}
	if len(saved) == 0 {
		keys, err := knownKeys(addr, remote)
		if err != nil {
			return nil, err
		}
		for _, key := range keys {
			kinds[key.Type()] = true
		}
	}
	var algorithms []string
	for _, kind := range []string{ssh.KeyAlgoED25519, ssh.KeyAlgoECDSA256, ssh.KeyAlgoECDSA384, ssh.KeyAlgoECDSA521} {
		if kinds[kind] {
			algorithms = append(algorithms, kind)
		}
	}
	if kinds[ssh.KeyAlgoRSA] {
		algorithms = append(algorithms, ssh.KeyAlgoRSASHA512, ssh.KeyAlgoRSASHA256, ssh.KeyAlgoRSA)
	}
	return algorithms, nil
}

// checkHost reports whether a key differs from what this computer knows about the tablet's address.
func (w *wizard) checkHost(addr string, remote net.Addr, key ssh.PublicKey) (changed bool, err error) {
	saved, err := w.pins()
	if err != nil {
		return false, err
	}
	if len(saved) > 0 {
		_, same := saved[ssh.FingerprintSHA256(key)]
		return !same, nil
	}
	keys, err := knownKeys(addr, remote)
	if err != nil || len(keys) == 0 {
		return false, err
	}
	for _, known := range keys {
		if bytes.Equal(known.Marshal(), key.Marshal()) {
			return false, nil
		}
	}
	return true, nil
}
func (w *wizard) connect(q request) (reply, error) {
	discover := q.Action == "find"
	if discover {
		w.disconnect()
	} else if w.fingerprint == "" || q.Trust != w.fingerprint || q.Password == "" || w.client != nil {
		return reply{}, errors.New("Check your tablet and enter its SSH password.")
	} else if w.changed && q.Confirm != "trust" {
		return reply{}, errors.New("This is not a tablet this computer knows. Nothing was sent to it.")
	}
	c, err := net.DialTimeout("tcp", w.address, 5*time.Second)
	if err != nil {
		return reply{}, errors.New("Tablet not found. Unlock it, try a data cable and allow local network access.")
	}
	c.SetDeadline(time.Now().Add(15 * time.Second))
	if discover {
		if w.algorithms, err = w.expected(w.address, c.RemoteAddr()); err != nil {
			c.Close()
			return reply{}, err
		}
	}
	var rejected error
	var kind string
	cfg := ssh.ClientConfig{User: "root", HostKeyAlgorithms: w.algorithms, HostKeyCallback: func(addr string, remote net.Addr, key ssh.PublicKey) error {
		fp := ssh.FingerprintSHA256(key)
		kind = key.Type()
		if discover {
			if w.changed, rejected = w.checkHost(addr, remote, key); rejected != nil {
				return rejected
			}
			w.fingerprint = fp
			return errors.New("identity only")
		}
		if fp != q.Trust {
			rejected = errors.New("Tablet changed during setup. Reconnect and check the fingerprint.")
			return rejected
		}
		return nil
	}}
	if !discover {
		cfg.Auth = []ssh.AuthMethod{ssh.Password(q.Password)}
	}
	conn, ch, req, err := ssh.NewClientConn(c, w.address, &cfg)
	if err != nil && discover && w.fingerprint == "" && rejected == nil && w.algorithms != nil {
		// It has no key of the saved type at all. Look at the one it has; that counts as changed.
		c.Close()
		if c, err = net.DialTimeout("tcp", w.address, 5*time.Second); err != nil {
			return reply{}, errors.New("Tablet not found. Unlock it, try a data cable and allow local network access.")
		}
		c.SetDeadline(time.Now().Add(15 * time.Second))
		w.algorithms, cfg.HostKeyAlgorithms = nil, nil
		conn, ch, req, err = ssh.NewClientConn(c, w.address, &cfg)
	}
	if err != nil {
		c.Close()
		if rejected != nil {
			return reply{}, rejected
		}
		if discover && w.fingerprint != "" {
			return reply{Fingerprint: w.fingerprint, Changed: w.changed}, nil
		}
		if discover {
			return reply{}, errors.New("No compatible SSH connection. Check the USB cable and tablet.")
		}
		return reply{}, errors.New("Could not sign in. Check the tablet password and USB connection.")
	}
	w.client = ssh.NewClient(conn, ch, req)
	s, err := w.client.NewSession()
	if err != nil {
		w.disconnect()
		return reply{}, errors.New("Reconnect your tablet.")
	}
	defer s.Close()
	out, err := s.Output(inspect)
	if err != nil {
		w.disconnect()
		return reply{}, errors.New("Could not identify this tablet. Reconnect to try again.")
	}
	report, err := parseReport(string(out))
	if err != nil {
		w.disconnect()
		return reply{}, err
	}
	err = w.pin(q.Trust, kind)
	if err != nil {
		w.disconnect()
		return reply{}, errors.New("Could not save the verified tablet fingerprint. Check your account permissions.")
	}
	c.SetDeadline(time.Time{})
	w.changed = false
	w.model = report.Model
	return report, nil
}

func parseReport(raw string) (reply, error) {
	lines := strings.Split(strings.TrimSpace(raw), "\n")
	model, err := modelFor(lines[0])
	if err != nil {
		return reply{}, err
	}
	report := reply{Model: model}
	if len(lines) > 1 {
		if n, e := strconv.Atoi(lines[1]); e == nil && n >= 0 && n <= 100 {
			report.Battery = &n
		}
		for _, flag := range lines[2:] {
			switch flag {
			case "pending":
				report.Pending = true
			case "armed":
				report.Armed = true
			case "temporary":
				report.Temporary = true
			}
		}
	}
	return report, nil
}

func chargeOK(level *int, manual bool) bool {
	if level == nil {
		return manual
	}
	return *level >= 15
}
func (w *wizard) status() (reply, error) {
	if w.client == nil {
		return reply{}, errors.New("Reconnect to your tablet.")
	}
	client := w.client
	timeout := time.AfterFunc(15*time.Second, func() { client.Close() })
	defer timeout.Stop()
	s, err := client.NewSession()
	if err != nil {
		return reply{}, errors.New("Reconnect to your tablet.")
	}
	defer s.Close()
	out, err := s.Output(inspect)
	if err != nil {
		return reply{}, errors.New("Could not check this tablet. Please reconnect.")
	}
	report, err := parseReport(string(out))
	if err != nil || report.Model != w.model {
		return reply{}, errors.New("The tablet or firmware changed. Reconnect.")
	}
	return report, nil
}

type progressWriter struct {
	io.Writer
	sent, total int
	value       *atomic.Int64
}

func (p *progressWriter) Write(b []byte) (int, error) {
	count := 0
	for len(b) > 0 {
		size := min(65536, len(b))
		n, err := p.Writer.Write(b[:size])
		count += n
		p.sent += n
		p.value.Store(int64(min(100, 100*p.sent/p.total)))
		if err != nil {
			return count, err
		}
		if n != size {
			return count, io.ErrShortWrite
		}
		b = b[n:]
	}
	return count, nil
}
func (w *wizard) perform(q request) (reply, error) {
	switch q.Action {
	case "info":
		return reply{Trial: publicKey == ""}, nil
	case "status":
		return w.status()
	case "find", "login":
		return w.connect(q)
	case "quit":
		w.disconnect()
		select {
		case <-w.done:
		default:
			close(w.done)
		}
		return reply{}, nil
	}
	scripts := map[string]string{"install": install, "verify": verifyShortcut, "open": start, "restore": stop, "enable": enableShortcut, "disable": disableShortcut, "remove": disableShortcut + stop + "rm -rf /home/root/.som-app\n"}
	script, ok := scripts[q.Action]
	if !ok || q.Confirm != q.Action {
		return reply{}, errors.New("Confirm the selected action first.")
	}
	if w.client == nil || w.model == "" {
		return reply{}, errors.New("Reconnect to the tablet first.")
	}
	var app, helper []byte
	var err error
	if q.Action == "install" {
		report, e := w.status()
		if e != nil {
			return reply{}, e
		}
		if !chargeOK(report.Battery, q.Manual) {
			return report, errors.New("Check the battery before installing. The tablet needs at least 15%.")
		}
		w.percent.Store(0)
		app, helper, err = payload(w.model)
		if err != nil {
			return reply{}, errors.New("Could not verify the installation files. Check your connection and package.")
		}
	}
	client := w.client
	limit := time.AfterFunc(2*time.Minute, func() { client.Close() })
	defer limit.Stop()
	s, err := client.NewSession()
	if err != nil {
		return reply{}, errors.New("Tablet disconnected. Connect again.")
	}
	defer s.Close()
	in, err := s.StdinPipe()
	if err != nil {
		return reply{}, err
	}
	out, err := s.StdoutPipe()
	if err != nil {
		return reply{}, err
	}
	var diag bytes.Buffer
	s.Stderr = &diag
	if err = s.Start(probe + script); err != nil {
		return reply{}, errors.New("Could not start the tablet session.")
	}
	r := bufio.NewReader(out)
	line, err := r.ReadString('\n')
	model, e := modelFor(line)
	if err != nil || e != nil || model != w.model {
		return reply{}, errors.New("Could not confirm the model and firmware. Reconnect the tablet.")
	}
	_, err = fmt.Fprintln(in, "proceed")
	if err == nil && q.Action == "install" {
		manual := "no"
		if q.Manual {
			manual = "yes"
		}
		if _, err = fmt.Fprintln(in, manual); err == nil {
			err = send(&progressWriter{Writer: in, total: len(app) + len(helper), value: &w.percent}, app, helper)
		}
	}
	in.Close()

	result, _ := io.ReadAll(io.LimitReader(r, 16384))
	if s.Wait() != nil || err != nil {
		if strings.Contains(diag.String(), "charge=") {
			return reply{}, errors.New("Battery status changed. Check again before installing.")
		}
		if q.Action == "verify" {
			return reply{}, errors.New("No shortcut launch detected. Return to My files and try the gesture again. Allow 15 seconds between attempts.")
		}
		if q.Action == "enable" {
			return reply{}, errors.New("Exit Notebooks first. Open and close one blank notebook named Open Notebooks in the built-in library. This shortcut requires compatible multitouch.")
		}
		if strings.Contains(diag.String(), "No space left") {
			return reply{}, errors.New("The tablet needs more free space.")
		}
		return reply{}, errors.New("The tablet did not finish. Check the cable and return to the built-in library before retrying.")
	}
	return reply{Temporary: bytes.Contains(result, []byte("until reboot"))}, nil
}
func (w *wizard) ServeHTTP(out http.ResponseWriter, r *http.Request) {
	h := out.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
	if r.Host != w.host {
		http.Error(out, "Bad host", 403)
		return
	}
	if r.Method == "GET" && r.URL.Path == "/" {
		h.Set("Content-Type", "text/html; charset=utf-8")
		out.Write(page)
		return
	}
	if r.Method != "POST" || r.URL.Path != "/action" || r.Header.Get("Origin") != "http://"+w.host || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Setup")), []byte(w.token)) != 1 {
		http.Error(out, "Access denied", 403)
		return
	}
	var q request
	if json.NewDecoder(http.MaxBytesReader(out, r.Body, 4096)).Decode(&q) != nil {
		http.Error(out, "Bad request", 400)
		return
	}
	if q.Action == "progress" {
		json.NewEncoder(out).Encode(reply{Percent: w.percent.Load()})
		return
	}
	if !w.TryLock() {
		http.Error(out, "Busy", 409)
		return
	}
	defer w.Unlock()
	if w.idle != nil {
		w.idle.Reset(10 * time.Minute)
	}
	result, err := w.perform(q)
	if err != nil {
		result.Error = err.Error()
	}
	h.Set("Content-Type", "application/json")
	json.NewEncoder(out).Encode(result)
}
func launch(url string) error {
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("/usr/bin/open", url).Start()
	case "windows":
		return exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "rundll32.exe"), "url.dll,FileProtocolHandler", url).Start()
	default:
		return exec.Command("xdg-open", url).Start()
	}
}
func main() {
	if len(os.Args) == 2 && os.Args[1] == "--version" {
		fmt.Println("Notebooks Setup", build)
		return
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		os.Exit(1)
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		os.Exit(1)
	}
	secret := make([]byte, 32)
	rand.Read(secret)
	w := &wizard{address: usb, host: listener.Addr().String(), token: hex.EncodeToString(secret), pinFile: filepath.Join(dir, "SoM Notebooks", "tablet-host"), done: make(chan struct{})}
	server := &http.Server{Handler: w, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, IdleTimeout: 30 * time.Second}
	w.idle = time.AfterFunc(10*time.Minute, func() { w.Lock(); defer w.Unlock(); w.perform(request{Action: "quit"}) })
	go func() { <-w.done; time.Sleep(350 * time.Millisecond); server.Close() }()
	if launch("http://"+w.host+"/#"+w.token) != nil {
		os.Exit(1)
	}
	server.Serve(listener)
}
