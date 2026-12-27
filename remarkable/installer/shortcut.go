//go:build tablet

package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const library = "/home/root/.local/share/remarkable/xochitl"
const shortcutName = "Open Notebooks"

var metadataName = regexp.MustCompile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}[.]metadata$")

// Only read bounded metadata. Never create or edit stock documents.
func opened(dir, name string) (int64, bool) {
	if !metadataName.MatchString(name) {
		return 0, false
	}
	f, err := os.OpenFile(filepath.Join(dir, name), os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return 0, false
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > 65536 {
		return 0, false
	}
	var doc struct {
		VisibleName, Type, Parent string
		Deleted                   bool
		LastOpened                json.Number
	}
	raw, err := io.ReadAll(io.LimitReader(f, 65537))
	if err != nil || json.Unmarshal(raw, &doc) != nil || doc.Type != "DocumentType" || doc.VisibleName != shortcutName || doc.Deleted || doc.Parent == "trash" {
		return 0, false
	}
	ms, err := doc.LastOpened.Int64()
	return ms, err == nil && ms > 0
}
func findShortcut(dir string) (string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", err
	}
	match := ""
	for _, entry := range entries {
		if _, ok := opened(dir, entry.Name()); ok {
			if match != "" {
				return "", errors.New("more than one Open Notebooks document. Rename duplicates first")
			}
			match = entry.Name()
		}
	}
	if match == "" {
		return "", errors.New("create, open and close a blank stock notebook named Open Notebooks first")
	}
	return match, nil
}

// Query active contact IDs only during the short confirmation window.
// EVIOCGMTSLOTS(12) requests ABS_MT_TRACKING_ID for the first two slots.
// No event stream, coordinates, pen samples, or keyboard events are collected.
func contacts(f *os.File) (bool, error) {
	ids := [3]int32{0x39, -1, -1}
	_, _, errno := syscall.Syscall(syscall.SYS_IOCTL, f.Fd(), 0x800c450a, uintptr(unsafe.Pointer(&ids[0])))
	if errno != 0 {
		return false, errno
	}
	return ids[1] >= 0 && ids[2] >= 0, nil
}
func touchscreen() (*os.File, error) {
	paths, _ := filepath.Glob("/dev/input/event*")
	for _, p := range paths {
		f, err := os.OpenFile(p, os.O_RDONLY|syscall.O_CLOEXEC|syscall.O_NONBLOCK|syscall.O_NOFOLLOW, 0)
		if err != nil {
			continue
		}
		if _, err := contacts(f); err == nil {
			return f, nil
		}
		f.Close()
	}
	return nil, errors.New("no compatible multitouch input. Use USB option 2")
}

type hold struct {
	ready   bool
	samples int
}

func (h *hold) sample(down bool) bool {
	if down {
		if h.ready {
			h.samples++
		}
		return false
	}
	confirmed := h.samples >= 10
	h.ready = true
	h.samples = 0
	return confirmed
}

func confirmHold() bool {
	f, err := touchscreen()
	if err != nil {
		return false
	}
	defer f.Close()
	// Require a fresh gesture, never a pair of fingers already resting at activation.
	var gesture hold
	for until := time.Now().Add(6 * time.Second); time.Now().Before(until); time.Sleep(80 * time.Millisecond) {
		down, err := contacts(f)
		if err != nil {
			return false
		}
		if gesture.sample(down) {
			return true
		}
	}
	return false
}
func bindShortcut() error {
	name, err := findShortcut(library)
	if err != nil {
		return err
	}
	f, err := touchscreen()
	if err != nil {
		return err
	}
	f.Close()
	if err = os.WriteFile("shortcut.tmp", []byte(name), 0600); err != nil {
		return err
	}
	return os.Rename("shortcut.tmp", "shortcut")
}

func fresh(previous, current, now int64) bool {
	return current > previous && current <= now && now-current <= 2000
}
func watch(dir, name string, trigger func(), ready chan<- bool) error {
	fd, err := syscall.InotifyInit1(syscall.IN_CLOEXEC)
	if err != nil {
		return err
	}
	defer syscall.Close(fd)
	_, err = syscall.InotifyAddWatch(fd, dir, syscall.IN_CLOSE_WRITE|syscall.IN_MOVED_TO|syscall.IN_DELETE_SELF|syscall.IN_MOVE_SELF)
	if err != nil {
		return err
	}
	last, ok := opened(dir, name)
	if !ok {
		return errors.New("shortcut missing or renamed")
	}
	if ready != nil {
		close(ready)
	}
	var buf [16384]byte
	for {
		n, err := syscall.Read(fd, buf[:])
		if err == syscall.EINTR {
			continue
		}
		if err != nil {
			return err
		}
		for block := buf[:n]; len(block) >= 16; {
			mask := binary.NativeEndian.Uint32(block[4:8])
			end := 16 + int(binary.NativeEndian.Uint32(block[12:16]))
			if end > len(block) || mask&(syscall.IN_IGNORED|syscall.IN_DELETE_SELF|syscall.IN_MOVE_SELF|syscall.IN_Q_OVERFLOW) != 0 {
				return errors.New("shortcut watch invalidated")
			}
			file := string(bytes.TrimRight(block[16:end], "\x00"))
			block = block[end:]
			if file != name {
				continue
			}
			stamp, valid := opened(dir, name)
			if !valid || stamp <= last {
				continue
			}
			eligible := fresh(last, stamp, time.Now().UnixMilli())
			last = stamp
			if eligible {
				trigger()
			}
		}
	}
}
func monitor() error {
	osInfo, err := os.ReadFile("/etc/os-release")
	if err != nil {
		return err
	}
	supported := false
	for _, line := range strings.Split(string(osInfo), "\n") {
		if line == "VERSION_ID=6.0.112" || line == `VERSION_ID="6.0.112"` {
			supported = true
		}
	}
	if !supported {
		return errors.New("unsupported firmware. Use USB to check compatibility")
	}
	raw, err := os.ReadFile("/sys/devices/soc0/machine")
	if err != nil {
		return err
	}
	machine := strings.TrimSpace(string(raw))
	switch machine {
	case "reMarkable 1", "reMarkable 1.0", "reMarkable 2", "reMarkable 2.0":
	default:
		return errors.New("unsupported model")
	}
	b, err := os.ReadFile("shortcut")
	if err != nil {
		return err
	}
	name := string(b)
	stock := func() bool { return exec.Command("systemctl", "is-active", "--quiet", "xochitl.service").Run() == nil }
	var cooldown time.Time
	return watch(library, name, func() {
		if time.Now().Before(cooldown) || !stock() || !confirmHold() || !stock() {
			return
		}
		if _, ok := opened(library, name); !ok {
			return
		}
		cooldown = time.Now().Add(15 * time.Second)
		cmd := exec.Command("systemd-run", "--unit=som-notebooks", "--description=NotebooksShortcut", "--collect", "--property=ExecStopPost=/bin/systemctl start xochitl.service", "/home/root/.som-app/launcher", machine)
		if err := cmd.Run(); err != nil {
			fmt.Fprintln(os.Stderr, "could not start Notebooks:", err)
		}
	}, nil)
}
