package main

/* Files that were moved or renamed in the Library's file organizer keep working under the place they
   had before: the manual behind a button, an ability's song, a book somebody was reading, a menu.
   The moves are kept in moved.json in the data folder. A file moved out of the libraries isn't
   followed, because people who may open a library may not look anywhere else. */

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

const maxMoves = 5000

var moves struct {
	sync.Mutex
	file string
	list [][2]string // [from, to], oldest first
}

func setupMoves(dir string) {
	moves.file = filepath.Join(dir, "moved.json")
	if b, err := os.ReadFile(moves.file); err == nil {
		json.Unmarshal(b, &moves.list)
	}
}

func noteMoves(pairs ...[2]string) {
	moves.Lock()
	defer moves.Unlock()
	for _, p := range pairs {
		if p[0] != p[1] {
			moves.list = append(moves.list, p)
		}
	}
	if n := len(moves.list); n > maxMoves {
		moves.list = append([][2]string{}, moves.list[n-maxMoves:]...)
	}
	b, _ := json.Marshal(moves.list)
	tmp := moves.file + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		os.Rename(tmp, moves.file)
	}
}

func within(p, dir string) bool {
	return p == dir || strings.HasPrefix(p, strings.TrimSuffix(dir, string(filepath.Separator))+string(filepath.Separator))
}

// movedTo: where something that used to be at p is now, if it's still in one of the library folders.
func movedTo(p string) (string, bool) {
	moves.Lock()
	was := p
	for _, m := range moves.list {
		if within(p, m[0]) {
			p = m[1] + strings.TrimPrefix(p, m[0])
		}
	}
	moves.Unlock()
	if p == was {
		return "", false
	}
	real, err := filepath.EvalSymlinks(p)
	if err != nil {
		return "", false
	}
	libMu.RLock()
	libs := sharedLibs
	libMu.RUnlock()
	for _, l := range libs {
		if root, err := filepath.EvalSymlinks(l.root); err == nil && within(real, root) {
			return real, true
		}
	}
	return "", false
}
