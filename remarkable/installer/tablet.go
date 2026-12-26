//go:build tablet

package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strconv"
)

type slot struct {
	Model string
	Build int
	Hash  string
}
type state struct{ Current, Previous slot }

func readState() (s state, err error) {
	b, err := os.ReadFile("state")
	if os.IsNotExist(err) {
		return state{}, nil
	}
	if err != nil {
		return s, err
	}
	err = json.Unmarshal(b, &s)
	return s, err
}
func save(s state) error {
	b, err := json.Marshal(s)
	if err != nil {
		return err
	}
	if err = os.WriteFile("state.tmp", b, 0600); err != nil {
		return err
	}
	return os.Rename("state.tmp", "state")
}
func (s *state) stage(model string, n int, data []byte) error {
	if len(data) == 0 || n < s.Current.Build || (s.Current.Model != "" && s.Current.Model != model) {
		return errors.New("empty package, wrong model or downgrade")
	}
	next := slot{model, n, digest(data)}
	if err := os.WriteFile("incoming", data, 0700); err != nil {
		return err
	}
	if err := os.Rename("incoming", next.Hash); err != nil {
		return err
	}
	if next == s.Current {
		return nil
	}
	swap := state{next, s.Current}
	if err := save(swap); err != nil {
		return err
	}
	if old := s.Previous.Hash; len(old) == 64 && old != next.Hash && old != s.Current.Hash {
		os.Remove(old)
	}
	*s = swap
	return nil
}
func (s *state) update() string {
	idx, err := latest()
	if err != nil {
		return "Update unavailable. Check Wi-Fi."
	}
	if idx.Build <= s.Current.Build {
		return "Up to date"
	}
	data, err := idx.download(s.Current.Model)
	if err != nil || s.stage(s.Current.Model, idx.Build, data) != nil {
		return "Update failed. Kept installed version."
	}
	return "Updated to 1.0." + strconv.Itoa(idx.Build)
}
func (s slot) run(model, status string) error {
	if s.Model != model || len(s.Hash) != 64 {
		return errors.New("wrong or missing installation")
	}
	data, err := os.ReadFile(s.Hash)
	if err != nil || digest(data) != s.Hash {
		return errors.New("damaged installation")
	}
	args := []string{"-platform", "epaper"}
	if publicKey != "" {
		args = append(args, "--usb-updates")
	}
	if status != "" {
		args = append(args, "--notice", status)
	}
	cmd := exec.Command("./"+s.Hash, args...)
	cmd.Stderr = os.Stderr
	cmd.Stdout = os.Stdout
	return cmd.Run()
}
func session() error {
	if err := os.Chdir("/home/root/.som-app"); err != nil {
		return err
	}
	if len(os.Args) == 2 && os.Args[1] == "watch" {
		return monitor()
	}
	if len(os.Args) == 2 && os.Args[1] == "bind" {
		return bindShortcut()
	}
	s, err := readState()
	if err != nil {
		return err
	}
	model, touch := "rm1", "rotate=180"
	switch os.Args[len(os.Args)-1] {
	case "reMarkable 2.0", "reMarkable 2":
		model = "rm2"
		touch += ":invertx"
	case "reMarkable 1.0", "reMarkable 1":
	default:
		return errors.New("unsupported device")
	}
	if len(os.Args) == 4 && os.Args[1] == "prepare" {
		b, err := os.ReadFile(os.Args[2] + "/notebooks")
		if err != nil {
			return err
		}
		n, err := strconv.Atoi(build)
		if err != nil {
			return err
		}
		return s.stage(model, n, b)
	}
	if len(os.Args) != 2 || s.Current.Model != model {
		return errors.New("repair over USB")
	}
	os.Setenv("QT_QUICK_BACKEND", "epaper")
	os.Setenv("QT_QPA_EVDEV_TOUCHSCREEN_PARAMETERS", touch)
	// systemd's ExecStopPost restores xochitl even if the supervisor is killed.
	if err := exec.Command("systemctl", "stop", "xochitl.service").Run(); err != nil {
		return err
	}
	status := ""
	for {
		err = s.Current.run(model, status)
		if err == nil {
			return nil
		}
		var exit *exec.ExitError
		if publicKey != "" && errors.As(err, &exit) && exit.ExitCode() == 42 {
			status = s.update()
			continue
		}
		if s.Previous.Model != model {
			return err
		}
		s = state{Current: s.Previous}
		if err = save(s); err != nil {
			return err
		}
		status = "Restored previous version"
	}
}
func main() {
	if err := session(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
