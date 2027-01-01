package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestFindBooks(t *testing.T) {
	root := t.TempDir()
	for _, n := range []string{"Star_Atlas.pdf", "Adventures/Comet Run.epub", "Adventures/notes.exe", ".hidden/Star Secret.pdf", "Star map.jpg"} {
		p := filepath.Join(root, filepath.FromSlash(n))
		os.MkdirAll(filepath.Dir(p), 0o755)
		os.WriteFile(p, []byte("x"), 0o644)
	}
	l := &mediaLib{Kind: "books", root: root}
	dir, err := l.resolve("")
	if err != nil {
		t.Fatal(err)
	}
	for q, want := range map[string]string{"star atlas": "Star_Atlas.pdf", "adventures": "Adventures/Comet Run.epub", "COMET": "Adventures/Comet Run.epub", "star": "Star_Atlas.pdf"} {
		if got := findBooks(l, dir, q); len(got) != 1 || got[0].Path != want {
			t.Errorf("%q: got %v, want only %s", q, got, want)
		}
	}
	for _, q := range []string{"", "  ", "nothing", "notes"} {
		if got := findBooks(l, dir, q); len(got) != 0 {
			t.Errorf("%q: got %v, want nothing", q, got)
		}
	}
}
