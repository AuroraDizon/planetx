package main

// Finding a book by name in the Library, in every folder of a shelf.

import (
	"io/fs"
	"path/filepath"
	"sort"
	"strings"
)

const (
	findMost = 200   // results sent back
	findLook = 50000 // files and folders looked at, so a huge drive can't keep the server busy
)

type foundBook struct {
	Path string `json:"path"` // inside the library
	Size int64  `json:"size"`
	Mod  int64  `json:"mod"`
}

// findBooks: the books under dir whose name, or whose folders' names, hold every word of q.
func findBooks(l *mediaLib, dir, q string) []foundBook {
	out := []foundBook{}
	words := strings.Fields(strings.ToLower(trunc(q, 200)))
	root, err := filepath.EvalSymlinks(l.root)
	if err != nil || len(words) == 0 {
		return out
	}
	exts, seen := kindExt(l.Kind), 0
	filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if seen++; seen > findLook || len(out) >= findMost {
			return filepath.SkipAll
		}
		if err != nil {
			return nil // a folder the server may not open: the rest still counts
		}
		if p != dir && strings.HasPrefix(d.Name(), ".") {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() || exts[strings.ToLower(filepath.Ext(p))] == "" {
			return nil
		}
		rel, err := filepath.Rel(root, p)
		if err != nil || strings.HasPrefix(rel, "..") {
			return nil
		}
		rel = filepath.ToSlash(rel)
		// "players_handbook.pdf" is found by "players handbook"
		name := strings.ToLower(rel + " " + strings.NewReplacer("_", " ", ".", " ").Replace(rel))
		for _, w := range words {
			if !strings.Contains(name, w) {
				return nil
			}
		}
		f := foundBook{Path: rel}
		if st, err := d.Info(); err == nil {
			f.Size, f.Mod = st.Size(), st.ModTime().Unix()
		}
		out = append(out, f)
		return nil
	})
	sort.Slice(out, func(i, j int) bool { return strings.ToLower(out[i].Path) < strings.ToLower(out[j].Path) })
	return out
}
