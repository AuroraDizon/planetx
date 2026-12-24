package main

/* What each person has been watching, listening to and reading, for their friends to see on their
   profile (unless they switch that off: Settings › Your account). Only titles are kept, never where
   the files are, and only the last 20 of each kind. One small file per account in <data>/history. */

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type historyItem struct {
	Kind   string `json:"kind"` // watch | music | read
	Title  string `json:"title"`
	Detail string `json:"detail,omitempty"`
	At     int64  `json:"at"`
}

var historyMu sync.Mutex

func (h *Hub) historyFile(id string) string { return filepath.Join(h.dir, "history", id+".json") }

func (h *Hub) historyOf(id string) []historyItem {
	historyMu.Lock()
	defer historyMu.Unlock()
	out := []historyItem{}
	if b, err := os.ReadFile(h.historyFile(id)); err == nil {
		json.Unmarshal(b, &out)
	}
	return out
}

// POST /hub/history {kind, title, detail}: something was just started. GET: your own. DELETE: clear it.
func (h *Hub) history(w http.ResponseWriter, r *http.Request, u *User) {
	switch r.Method {
	case "GET":
		jsonOut(w, 200, map[string]any{"history": h.historyOf(u.ID)})
		return
	case "DELETE":
		historyMu.Lock()
		os.Remove(h.historyFile(u.ID))
		historyMu.Unlock()
		jsonOut(w, 200, map[string]bool{"ok": true})
		return
	}
	var b historyItem
	if readJSON(r, 4096, &b) != nil || strings.TrimSpace(b.Title) == "" {
		fail(w, 400, "Bad request")
		return
	}
	switch b.Kind {
	case "watch", "music", "read":
	default:
		fail(w, 400, "Bad kind")
		return
	}
	b.Title, b.Detail, b.At = trunc(strings.TrimSpace(b.Title), 120), trunc(strings.TrimSpace(b.Detail), 120), time.Now().Unix()
	list := h.historyOf(u.ID)
	historyMu.Lock()
	defer historyMu.Unlock()
	// the same thing again moves to the top instead of appearing twice
	keep := []historyItem{b}
	count := map[string]int{b.Kind: 1}
	for _, x := range list {
		if x.Kind == b.Kind && x.Title == b.Title && x.Detail == b.Detail {
			continue
		}
		if count[x.Kind] < 20 {
			count[x.Kind]++
			keep = append(keep, x)
		}
	}
	data, _ := json.Marshal(keep)
	os.MkdirAll(filepath.Dir(h.historyFile(u.ID)), 0o700)
	if err := writeAtomic(h.historyFile(u.ID), data); err != nil {
		fail(w, 500, "Couldn't save that.")
		return
	}
	jsonOut(w, 200, map[string]bool{"ok": true})
}
