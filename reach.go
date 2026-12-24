package main

/* Letting players in from their own homes, without touching the router.

   Tailscale Funnel gives this computer a web address (https://<pc>.<name>.ts.net) that anyone can
   open, with proper https, and passes what arrives there on to this server. Only the person hosting
   needs Tailscale; players just open the link. The server drives the tailscale program itself:

     443   the app
     8443  the call relay (turn.go), for the calls that can't go straight between two homes

   Nobody gets further than the sign-in page without an account, and new accounts need an invite. */

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
)

type reachState struct {
	mu      sync.Mutex
	port    string // the port this server listens on
	busy    bool
	msg     string
	approve string // a page where Tailscale asks to allow this
}

var reach = &reachState{}

var reApprove = regexp.MustCompile(`https://login\.tailscale\.com/\S+`)

// tailscaleBin finds the tailscale program ("" if it isn't installed).
func tailscaleBin() string {
	if p, err := exec.LookPath("tailscale"); err == nil {
		return p
	}
	for _, p := range []string{filepath.Join(os.Getenv("ProgramFiles"), "Tailscale", "tailscale.exe"), `C:\Program Files\Tailscale\tailscale.exe`, "/usr/bin/tailscale", "/usr/local/bin/tailscale",
		"/Applications/Tailscale.app/Contents/MacOS/Tailscale"} {
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p
		}
	}
	return ""
}

func runTailscale(ctx context.Context, out *lockedBuf, args ...string) error {
	bin := tailscaleBin()
	if bin == "" {
		return errors.New("Tailscale isn't installed")
	}
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.Stdout, cmd.Stderr = out, out
	hideConsole(cmd)
	return cmd.Run()
}

// lockedBuf: what a running command has said so far, readable while it runs
type lockedBuf struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuf) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}
func (l *lockedBuf) String() string { l.mu.Lock(); defer l.mu.Unlock(); return l.b.String() }

// tailscaleName: this computer's name on Tailscale, and whether Tailscale is signed in and running.
func tailscaleName() (name string, running bool) {
	ctx, stop := context.WithTimeout(context.Background(), 8*time.Second)
	defer stop()
	out := &lockedBuf{}
	if runTailscale(ctx, out, "status", "--json") != nil && out.String() == "" {
		return "", false
	}
	s := out.String()
	if i := strings.IndexByte(s, '{'); i > 0 {
		s = s[i:]
	}
	var st struct {
		BackendState string
		Self         struct{ DNSName string }
	}
	if json.NewDecoder(strings.NewReader(s)).Decode(&st) != nil {
		return "", false
	}
	return strings.TrimSuffix(st.Self.DNSName, "."), st.BackendState == "Running"
}

// tryStep runs one funnel command. The first time ever, Tailscale prints a page to approve and waits.
func (s *reachState) tryStep(args ...string) error {
	ctx, stop := context.WithTimeout(context.Background(), 6*time.Minute)
	defer stop()
	out := &lockedBuf{}
	done := make(chan error, 1)
	go func() { done <- runTailscale(ctx, out, args...) }()
	for {
		select {
		case err := <-done:
			if err != nil {
				said := strings.TrimSpace(out.String())
				if strings.Contains(said, "operator") || strings.Contains(strings.ToLower(said), "access denied") {
					said += "\nOn Linux, let the server's account use Tailscale once with: sudo tailscale set --operator=<the account it runs as>"
				}
				if said == "" {
					said = err.Error()
				}
				return errors.New(trunc(said, 600))
			}
			return nil
		case <-time.After(500 * time.Millisecond):
			if u := reApprove.FindString(out.String()); u != "" {
				s.mu.Lock()
				s.approve, s.msg = u, ""
				s.mu.Unlock()
			}
		}
	}
}

// allowed runs the first funnel command. Until the owner has allowed Funnel on Tailscale's page the
// command stops with that page's address, so show the page and keep trying until it goes through.
func (s *reachState) allowed(args ...string) error {
	for t := time.Now(); ; time.Sleep(4 * time.Second) {
		err := s.tryStep(args...)
		if err == nil {
			return nil
		}
		page := reApprove.FindString(err.Error())
		if page == "" {
			return err
		}
		if time.Since(t) > 10*time.Minute {
			return errors.New("Tailscale's page hasn't been allowed yet. Press the button to try again.")
		}
		s.mu.Lock()
		s.approve, s.msg = page, ""
		s.mu.Unlock()
	}
}

func (s *reachState) turnOn(turnPort int) {
	s.mu.Lock()
	if s.busy {
		s.mu.Unlock()
		return
	}
	s.busy, s.msg, s.approve = true, "Opening the way in…", ""
	s.mu.Unlock()
	end := func(msg string) { s.mu.Lock(); s.busy, s.msg, s.approve = false, msg, ""; s.mu.Unlock() }
	name, running := tailscaleName()
	if !running || name == "" {
		end("Tailscale isn't signed in on this computer yet. Open Tailscale, sign in, and try again.")
		return
	}
	if err := s.allowed("funnel", "--bg", "--yes", s.port); err != nil {
		end(err.Error())
		return
	}
	s.mu.Lock()
	s.approve = ""
	s.mu.Unlock()
	msg := ""
	if turnPort > 0 {
		if err := s.tryStep("funnel", "--bg", "--yes", "--tls-terminated-tcp=8443", fmt.Sprintf("tcp://127.0.0.1:%d", turnPort)); err != nil {
			msg = "The link works. The backup path for video calls couldn't be opened, so a call may fail between some homes: " + err.Error()
		}
	}
	acct.mu.Lock()
	acct.d.Settings.PublicURL, acct.d.Settings.Funnel = "https://"+name, true
	acct.saveLocked()
	acct.mu.Unlock()
	end(msg)
}

// refresh: when this server opened the way in before, point it at the ports it uses now (they can
// change, see host.go). Tailscale may still be starting along with the computer, so give it a while.
func (s *reachState) refresh(turnPort int) {
	acct.mu.Lock()
	open := acct.d.Settings.Funnel
	acct.mu.Unlock()
	if !open {
		return
	}
	for i := 0; i < 20; i++ {
		if _, running := tailscaleName(); running {
			s.turnOn(turnPort)
			return
		}
		time.Sleep(15 * time.Second)
	}
}

func (s *reachState) turnOff() string {
	ctx, stop := context.WithTimeout(context.Background(), 20*time.Second)
	defer stop()
	for _, a := range [][]string{{"funnel", "--https=443", "off"}, {"funnel", "--tls-terminated-tcp=8443", "off"}} {
		runTailscale(ctx, &lockedBuf{}, a...)
	}
	acct.mu.Lock()
	if funnelHost(acct.d.Settings.PublicURL) != "" {
		acct.d.Settings.PublicURL = ""
	}
	acct.d.Settings.Funnel = false
	acct.saveLocked()
	acct.mu.Unlock()
	s.mu.Lock()
	s.msg = ""
	s.mu.Unlock()
	return ""
}

// funnelHost: the host name, when an address is a Tailscale one.
func funnelHost(addr string) string {
	u, err := url.Parse(addr)
	if err != nil || u.Scheme != "https" || !strings.HasSuffix(u.Hostname(), ".ts.net") {
		return ""
	}
	return u.Hostname()
}

// reachAPI: /hub/reach. GET says how things stand; POST {action: on|off} changes it. Admins only.
func (h *Hub) reachAPI(w http.ResponseWriter, r *http.Request, u *User) {
	if !u.is("admin") {
		fail(w, 403, "Only the server's admins can do that.")
		return
	}
	if r.Method == "POST" {
		var b struct{ Action string }
		readJSON(r, 4096, &b)
		switch b.Action {
		case "on":
			port := 0
			if h.turn != nil {
				port = h.turn.port
			}
			go reach.turnOn(port)
			time.Sleep(300 * time.Millisecond)
		case "off":
			reach.turnOff()
		case "firewall": // Windows asks for permission on this computer's own screen
			if r.Header.Get("X-Forwarded-For") != "" {
				fail(w, 403, "Do this on the computer that hosts the game.")
				return
			}
			if err := askFirewall(); err != nil {
				fail(w, 500, err.Error())
				return
			}
		}
	}
	name, running := "", false
	bin := tailscaleBin()
	if bin != "" {
		name, running = tailscaleName()
	}
	acct.mu.Lock()
	pub := acct.d.Settings.PublicURL
	acct.mu.Unlock()
	nets := homeNets()
	lan, vpn, tailnet, lans := "", "", "", []map[string]string{}
	for _, n := range nets {
		u := "http://" + net.JoinHostPort(n.ip, reach.port)
		switch n.kind {
		case "home":
			lans = append(lans, map[string]string{"url": u, "name": n.name})
		case "tailscale":
			if running {
				tailnet = u
			}
		case "vpn":
			vpn = n.name
		}
	}
	if len(lans) > 0 {
		lan = lans[0]["url"]
	}
	reach.mu.Lock()
	out := map[string]any{"installed": bin != "", "running": running, "name": name, "public": pub, "funnel": funnelHost(pub) != "",
		"busy": reach.busy, "msg": reach.msg, "approve": reach.approve, "lan": lan, "lans": lans, "vpn": vpn, "tailnet": tailnet, "os": runtime.GOOS, "firewall": firewallOpen(), "port": reach.port}
	reach.mu.Unlock()
	jsonOut(w, 200, out)
}

// iceFor: how devices find each other for calls. Between two homes they first ask a public STUN
// server what their own address looks like from outside; the relay is the fallback.
func (h *Hub) iceFor() map[string]any {
	out := map[string]any{"urls": []string{}, "stun": []string{}}
	acct.mu.Lock()
	pub := acct.d.Settings.PublicURL
	acct.mu.Unlock()
	if edition == "open" {
		out["stun"] = []string{"stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"}
	}
	if h.turn != nil {
		un, pw := h.turn.Creds()
		urls := h.turn.URLs()
		if host := funnelHost(pub); host != "" {
			urls = append(urls, "turns:"+host+":8443?transport=tcp")
		}
		out["urls"], out["username"], out["credential"] = urls, un, pw
	}
	return out
}
