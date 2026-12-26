//go:build tablet

package main

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestGesture(t *testing.T) {
	var h hold
	for _, length := range []int{20, 4, 12} {
		for i := 0; i < length; i++ {
			if h.sample(true) {
				t.Fatal("triggered before release")
			}
		}
		if h.sample(false) != (length == 12) {
			t.Fatal("wrong confirmation", length)
		}
	}
}
func TestShortcut(t *testing.T) {
	dir := t.TempDir()
	file := "aabbccdd-1122-3344-5566-000000000000.metadata"
	second := "aabbccdd-1122-3344-5566-000000000001.metadata"
	write := func(name, title string, stamp int64) {
		raw := fmt.Sprintf(`{"visibleName":%q,"type":"DocumentType","lastOpened":"%d"}`, title, stamp)
		if err := os.WriteFile(filepath.Join(dir, "temporary"), []byte(raw), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(filepath.Join(dir, "temporary"), filepath.Join(dir, name)); err != nil {
			t.Fatal(err)
		}
	}
	write(file, shortcutName, 1)
	write(second, shortcutName, 1)
	if _, err := findShortcut(dir); err == nil {
		t.Fatal("duplicate accepted")
	}
	write(second, "other", 1)
	if got, err := findShortcut(dir); got != file || err != nil {
		t.Fatal(got, err)
	}
	if fresh(1, 2, 4000) || fresh(2, 2, 2) || fresh(1, 4, 3) {
		t.Fatal("invalid timestamp accepted")
	}
	ready := make(chan bool)
	done := make(chan error, 1)
	hits := make(chan bool, 8)
	go func() { done <- watch(dir, file, func() { hits <- true }, ready) }()
	select {
	case <-ready:
	case err := <-done:
		t.Fatal(err)
	case <-time.After(2 * time.Second):
		t.Fatal("setup timeout")
	}
	now := time.Now().UnixMilli()
	write(second, "other", now)
	write(file, shortcutName, now-5000)
	select {
	case <-hits:
		t.Fatal("unrelated or stale open")
	case <-time.After(60 * time.Millisecond):
	}
	write(file, shortcutName, now)
	select {
	case <-hits:
	case <-time.After(2 * time.Second):
		t.Fatal("missed open")
	}
	write(file, shortcutName, now)
	if err := os.RemoveAll(dir); err != nil {
		t.Fatal(err)
	}
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("watch did not exit")
	}
	if len(hits) > 0 {
		t.Fatal("duplicate event")
	}
}
