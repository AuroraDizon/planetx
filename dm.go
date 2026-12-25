package main

/* What the Dungeon Master may do, and what only the Dungeon Master gets to see.

   Everything in a campaign is a record with a key like "st:4f2a…". The part before the colon says
   what it is, and the server goes by that (it doesn't need to read what's inside):

     dm…:                 only sent to Dungeon Masters: monsters' hit points, hidden notes, drafts,
                          secret maps. A player's app never receives them, so there's nothing to find.
     st ini dj mv ms …    everyone sees them, only a Dungeon Master can write them
     cs cl ab  <person>.  a character sheet, its hit points and conditions, an ability: written by
                          the person it belongs to and by Dungeon Masters. When the id after the dot
                          starts with "x" it's private: only that person and the DMs are sent it. */

import (
	"log"
	"os"
	"path/filepath"
	"strings"
)

// dmWrites: records everyone may read and only a Dungeon Master may write
var dmWrites = map[string]bool{
	"st":  true, // story chapters
	"ini": true, // the turn order players see
	"dj":  true, // the table's music
	"mv":  true, // creatures the players have met
	"ms":  true, // maps shown to the players
	"ho":  true, // handouts
	"qs":  true, // quests
	"ss":  true, // the next session
	"bk":  true, // which books the manual buttons open
	"fg":  true, // where the fog lies on a whiteboard
}

// personal: records that belong to one person ("cs:<account>.<id>")
var personal = map[string]bool{"cs": true, "cl": true, "ab": true, "wp": true}

func cutKey(k string) (kind, rest string) {
	kind, rest, _ = strings.Cut(k, ":")
	return
}

func ownerOf(rest string) (owner, id string) {
	owner, id, _ = strings.Cut(rest, ".")
	return
}

// maySee: is this record sent to this account at all?
func maySee(u *User, k string) bool {
	if u.is("dm") {
		return true
	}
	kind, rest := cutKey(k)
	if strings.HasPrefix(kind, "dm") {
		return false
	}
	if personal[kind] {
		owner, id := ownerOf(rest)
		return !strings.HasPrefix(id, "x") || (u != nil && owner == u.ID)
	}
	return true
}

// mayWrite: may this account change this record? campaign is false for someone's own journal.
func mayWrite(u *User, k string, campaign bool) bool {
	if u.is("dm") {
		return true
	}
	kind, rest := cutKey(k)
	if strings.HasPrefix(kind, "dm") || dmWrites[kind] || (kind == "meta" && campaign) {
		return false
	}
	if personal[kind] {
		owner, _ := ownerOf(rest)
		return u != nil && owner == u.ID
	}
	return true
}

// roomOwner: who started this room ("" if the server doesn't know it)
func roomOwner(id string) string {
	acct.mu.Lock()
	defer acct.mu.Unlock()
	if ri := acct.d.Rooms[id]; ri != nil {
		return ri.Owner
	}
	return ""
}

// firstShelves: a new server starts with a shelf for rulebooks and one for music, inside its data
// folder, so a DM can upload PDFs and songs from the app without setting up any folders.
func firstShelves(dir string) {
	acct.mu.Lock()
	defer acct.mu.Unlock()
	if acct.d.Shelves {
		return
	}
	acct.d.Shelves = true
	acct.dirty = true
	for _, x := range []LibSetting{{ID: "rulebooks", Name: "Rulebooks", Kind: "books"}, {ID: "tablemusic", Name: "Table music", Kind: "music"}} {
		p, err := filepath.Abs(filepath.Join(dir, "library", x.Name))
		if err == nil {
			err = os.MkdirAll(p, 0o755)
		}
		if err != nil {
			log.Printf("couldn't make the %s folder: %v", x.Name, err)
			continue
		}
		s := x
		s.Path, s.Upload = p, true
		acct.d.Libraries = append(acct.d.Libraries, &s)
	}
	acct.saveLocked()
}
