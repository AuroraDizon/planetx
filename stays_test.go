package main

import "testing"

// Without a window Planet X only goes on when that was chosen in Settings.
func TestStays(t *testing.T) {
	was := hosting
	defer func() { hosting = was }()
	for _, x := range []struct {
		cfg     DeskCfg
		hosting bool
		want    bool
	}{
		{DeskCfg{}, false, false},
		{DeskCfg{Host: true}, true, false},
		{DeskCfg{Host: true, HostOn: true}, true, true},
		{DeskCfg{HostOn: true}, false, false},
		{DeskCfg{Startup: true, KeepRunning: true}, false, true},
	} {
		hosting = x.hosting
		if got := (&Desk{cfg: x.cfg}).stays(); got != x.want {
			t.Error(x, got)
		}
	}
}
