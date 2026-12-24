package main

// The songs of a Spotify playlist or album, so an ability can start on a random one.
//
// Spotify's embedded player can be told which song to play, but has no shuffle and doesn't say what's
// in a playlist. The page behind the player lists the songs, so the server reads that page and keeps
// the song ids. It isn't an official interface: when it can't be read the list comes back empty and
// the player starts the playlist from the top.

import (
	"io"
	"net/http"
	"regexp"
	"sync"
	"time"
)

var (
	spotifyID    = regexp.MustCompile(`^[A-Za-z0-9]{10,40}$`)
	spotifyTrack = regexp.MustCompile(`spotify:(track|episode):([A-Za-z0-9]{22})\b`)
	spotifyMu    sync.Mutex
	spotifyLists = map[string]spotifyList{}
	spotifyBase  = "https://open.spotify.com"
)

type spotifyList struct {
	uris []string
	at   time.Time
}

func spotifyURIs(page []byte) []string {
	out, seen := []string{}, map[string]bool{}
	for _, m := range spotifyTrack.FindAll(page, -1) {
		if u := string(m); !seen[u] {
			seen[u] = true
			out = append(out, u)
		}
	}
	return out
}

// GET /hub/spotify?kind=playlist&id=... (signed in): {"uris": ["spotify:track:..."]}
func spotifySongs(w http.ResponseWriter, r *http.Request) {
	kind, id := r.URL.Query().Get("kind"), r.URL.Query().Get("id")
	if (kind != "playlist" && kind != "album" && kind != "artist" && kind != "show") || !spotifyID.MatchString(id) {
		jsonOut(w, 400, map[string]any{"error": "That isn't a Spotify playlist."})
		return
	}
	key := kind + "/" + id
	spotifyMu.Lock()
	l, ok := spotifyLists[key]
	spotifyMu.Unlock()
	if !ok || time.Since(l.at) > time.Hour {
		c := http.Client{Timeout: 8 * time.Second}
		if resp, err := c.Get(spotifyBase + "/embed/" + key); err == nil {
			b, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
			resp.Body.Close()
			if resp.StatusCode == 200 {
				if u := spotifyURIs(b); len(u) > 0 {
					l = spotifyList{u, time.Now()}
					spotifyMu.Lock()
					if len(spotifyLists) > 200 {
						spotifyLists = map[string]spotifyList{}
					}
					spotifyLists[key] = l
					spotifyMu.Unlock()
				}
			}
		}
	}
	if l.uris == nil {
		l.uris = []string{}
	}
	jsonOut(w, 200, map[string]any{"uris": l.uris})
}
