//go:build tablet

package main

import (
	"os"
	"testing"
)

func TestSlots(t *testing.T) {
	cwd, _ := os.Getwd()
	defer os.Chdir(cwd)
	if err := os.Chdir(t.TempDir()); err != nil {
		t.Fatal(err)
	}
	var s state
	for i := 1; i <= 3; i++ {
		if err := s.stage("rm2", i, []byte{byte(i)}); err != nil {
			t.Fatal(err)
		}
	}
	if s.stage("rm1", 4, []byte("wrong")) == nil || s.stage("rm2", 2, []byte("old")) == nil {
		t.Fatal("accepted mismatched update")
	}
	got, err := readState()
	if err != nil || got != s || got.Previous.Build != 2 || got.Current.Build != 3 {
		t.Fatal(got, err)
	}
	if _, err := os.Stat(digest([]byte{1})); !os.IsNotExist(err) {
		t.Fatal("old slot left behind")
	}
	if err := os.WriteFile(got.Current.Hash, []byte("broken"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := got.Current.run("rm2", ""); err == nil || err.Error() != "damaged installation" {
		t.Fatal(err)
	}
}
