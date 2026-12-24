package main

/* Hosting from the app: "Host a game on this computer". The app then runs the server inside
   itself (the same one PlanetXServer runs), keeps its data in <app data>/host, and starts it again
   each time the app starts. It keeps going when the window is closed, so the table stays open. */

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

const (
	hostPort     = 47902
	hostTurnPort = 3480
	hostTries    = 20 // how many ports to try, counting up, when the usual one is taken
)

var (
	hosting     bool         // this app is running the server
	hubListener net.Listener // the port startHost holds for runHub
)

func hostURL(port int) string { return fmt.Sprintf("http://127.0.0.1:%d", port) }

// otherServer is what startHost says when a Planet X server that isn't this app is already running here.
type otherServer struct{ address string }

func (o otherServer) Error() string {
	return "A Planet X game is already running on this computer, outside this window."
}

// planetxAt: does a Planet X server answer on this port of this computer?
func planetxAt(port int) bool {
	c := &http.Client{Timeout: 1500 * time.Millisecond}
	r, err := c.Get(hostURL(port) + "/hub/ping")
	if err != nil {
		return false
	}
	defer r.Body.Close()
	var j struct{ App string }
	json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&j)
	return j.App == "planetx-server"
}

// answers: is somebody listening there? Windows lets two programs share a port when one of them
// only listens on 127.0.0.1, so being able to open the port isn't proof that it's free.
func answers(port int) bool {
	c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 700*time.Millisecond)
	if err != nil {
		return false
	}
	c.Close()
	return true
}

func portsFrom(first, usual int) []int {
	out := []int{}
	if first > 0 && first != usual {
		out = append(out, first)
	}
	for i := 0; i < hostTries; i++ {
		if usual+i != first || first == usual {
			out = append(out, usual+i)
		}
	}
	return out
}

func openHostPort(first int) (net.Listener, int, error) {
	var last error
	for _, p := range portsFrom(first, hostPort) {
		if answers(p) {
			continue
		}
		ln, err := net.Listen("tcp", fmt.Sprintf("0.0.0.0:%d", p))
		if err == nil {
			return ln, p, nil
		}
		log.Printf("can't host on port %d: %v", p, err)
		last = err
	}
	return nil, 0, last
}

func freeTurnPort(first int) int {
	for _, p := range portsFrom(first, hostTurnPort) {
		if answers(p) {
			continue
		}
		t, err := net.Listen("tcp", fmt.Sprintf("0.0.0.0:%d", p))
		if err != nil {
			continue
		}
		t.Close()
		u, err := net.ListenPacket("udp4", fmt.Sprintf("0.0.0.0:%d", p))
		if err != nil {
			continue
		}
		u.Close()
		return p
	}
	return hostTurnPort
}

// startHost runs the server in this app. When the usual port is taken it uses the next free one and
// keeps to it afterwards. The first time, a Planet X server that's already running here is reported
// instead (otherServer), so nobody starts a second, empty game by mistake; separate skips that.
func (d *Desk) startHost(separate bool) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	if hosting {
		return nil
	}
	if !d.cfg.Host && !separate && planetxAt(hostPort) {
		return otherServer{hostURL(hostPort)}
	}
	dir := filepath.Join(d.dir, "host")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	ln, port, err := openHostPort(d.cfg.HostPort)
	if ln == nil {
		return fmt.Errorf("Planet X couldn't open a port for the game on this computer. Restart the computer and try again. (%v)", err)
	}
	turnPort := freeTurnPort(d.cfg.HostTurnPort)
	d.cfg.HostPort, d.cfg.HostTurnPort = port, turnPort
	d.save()
	edition = "open"
	activeData, defaultData = dir, dir
	dataFromFlag = true
	comicCacheDir = filepath.Join(dir, "cache", "comics")
	hosting, hubListener = true, ln
	go runHub(fmt.Sprintf("0.0.0.0:%d", port), dir, 100, turnPort, nil, "")
	for i := 0; i < 40; i++ {
		if planetxAt(port) {
			log.Printf("hosting a game on port %d", port)
			return nil
		}
		time.Sleep(150 * time.Millisecond)
	}
	return fmt.Errorf("The game is slow to start. Wait a minute and press the button again. If it keeps happening, planetx.log in %s says why.", d.dir)
}

// host: GET whether this computer hosts; POST {on} starts it (or stops it from the next start on)
func (d *Desk) host(w http.ResponseWriter, r *http.Request) {
	if r.Method == "POST" {
		var b struct{ On, Separate bool }
		readJSON(r, 1024, &b)
		if b.On {
			if err := d.startHost(b.Separate); err != nil {
				if o, ok := err.(otherServer); ok {
					jsonOut(w, 409, map[string]any{"error": o.Error(), "found": o.address})
					return
				}
				fail(w, 500, err.Error())
				return
			}
		}
		d.mu.Lock()
		d.cfg.Host = b.On
		if b.On {
			d.cfg.KeepRunning = true
		}
		d.save()
		d.mu.Unlock()
	}
	d.mu.Lock()
	on, port := d.cfg.Host, d.cfg.HostPort
	d.mu.Unlock()
	jsonOut(w, 200, map[string]any{"on": on, "running": hosting, "address": hostURL(port)})
}
