package main

import "testing"

// a weapon somebody keeps secret is only sent to them and the Dungeon Masters, and only they may change one
func TestArmoryRecords(t *testing.T) {
	dm, a, b := &User{ID: "d", Role: "dm"}, &User{ID: "a", Role: "member"}, &User{ID: "b", Role: "member"}
	for _, c := range []struct {
		u          *User
		k          string
		see, write bool
	}{
		{a, "wp:a.1", true, true}, {b, "wp:a.1", true, false}, {dm, "wp:a.1", true, true},
		{a, "wp:d.x1", false, false}, {b, "wp:a.x1", false, false}, {dm, "wp:a.x1", true, true}, {a, "wp:a.x1", true, true},
		// fog: players are told where it lies but can't move it, and never get what's under it
		{a, "fg:main", true, false}, {dm, "fg:main", true, true}, {a, "dmw:1", false, false}, {a, "dmsrc:1", false, false}, {a, "dmt:1", false, false}, {a, "dme:now", false, false},
	} {
		if maySee(c.u, c.k) != c.see || mayWrite(c.u, c.k, true) != c.write {
			t.Errorf("%s %s: see %v, write %v", c.u.ID, c.k, maySee(c.u, c.k), mayWrite(c.u, c.k, true))
		}
	}
}
