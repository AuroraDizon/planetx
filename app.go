package main

import (
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

//go:embed web
var webFS embed.FS

func serveStatic(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/")
	if name == "" {
		name = "index.html"
	}
	if strings.Contains(name, "..") {
		http.NotFound(w, r)
		return
	}
	b, err := fs.ReadFile(webFS, "web/"+name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	ct := mime.TypeByExtension(filepath.Ext(name))
	if strings.HasSuffix(name, ".mjs") {
		ct = "text/javascript; charset=utf-8"
	}
	if strings.HasSuffix(name, ".webmanifest") {
		ct = "application/manifest+json"
	}
	if ct == "" {
		ct = "application/octet-stream"
	}
	w.Header().Set("Content-Type", ct)
	if strings.HasPrefix(name, "fonts/") {
		w.Header().Set("Cache-Control", "max-age=31536000")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Write(b)
}

// ------------------------------------------------------------------ desktop mode

type DeskCfg struct {
	DeviceKey    string `json:"deviceKey"`
	UIPort       int    `json:"uiPort"`
	KeepRunning  bool   `json:"keepRunning"`
	Startup      bool   `json:"startWithWindows"`
	Games        bool   `json:"shareGames"`
	Media        bool   `json:"shareMedia"`
	Host         bool   `json:"host"`           // run the server in this app (host.go)
	HostOn       bool   `json:"hostWhenClosed"` // and keep it running when the window is closed
	HostPort     int    `json:"hostPort,omitempty"`
	HostTurnPort int    `json:"hostTurnPort,omitempty"`
}

type Desk struct {
	mu     sync.Mutex
	dir    string
	cfg    DeskCfg
	token  string
	exe    string
	uiLast time.Time
	// one-click updates (update.go): just updated to, or went back from, this version
	updated, updFailed string
	updMarked          bool
	actMu              sync.Mutex
	actAt              time.Time
	actVal             Activity
}

type Activity struct {
	Kind  string `json:"kind"`
	Title string `json:"title"`
}

func (d *Desk) cfgPath() string { return filepath.Join(d.dir, "desktop.json") }
func (d *Desk) save() {
	b, _ := json.MarshalIndent(d.cfg, "", "  ")
	writeAtomic(d.cfgPath(), b)
}

func (d *Desk) deviceKey() ([]byte, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.cfg.DeviceKey != "" {
		kind, val, _ := strings.Cut(d.cfg.DeviceKey, ":")
		raw, err := base64.StdEncoding.DecodeString(val)
		if err != nil {
			return nil, err
		}
		if kind == "dpapi" {
			return unprotectKey(raw)
		}
		return raw, nil
	}
	k := make([]byte, 32)
	rand.Read(k)
	if pk, err := protectKey(k); err == nil {
		d.cfg.DeviceKey = "dpapi:" + base64.StdEncoding.EncodeToString(pk)
	} else {
		d.cfg.DeviceKey = "plain:" + base64.StdEncoding.EncodeToString(k)
	}
	d.save()
	return k, nil
}

func (d *Desk) cookie() string { return fmt.Sprintf("sl_%d", d.cfg.UIPort) }

func (d *Desk) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	host := r.Host
	if h, _, err := net.SplitHostPort(r.Host); err == nil {
		host = h
	}
	if host != "127.0.0.1" && host != "localhost" {
		http.Error(w, "Planet X only answers on this computer.", 403)
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	p := r.URL.Path
	if p == "/auth" {
		if subtle.ConstantTimeCompare([]byte(r.URL.Query().Get("t")), []byte(d.token)) == 1 {
			http.SetCookie(w, &http.Cookie{Name: d.cookie(), Value: d.token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
		}
		http.Redirect(w, r, "/", http.StatusFound)
		return
	}
	if p == "/api/ping" {
		jsonOut(w, 200, map[string]string{"app": "planetx3", "build": appBuild})
		return
	}
	if !strings.HasPrefix(p, "/api/") {
		serveStatic(w, r)
		return
	}
	c, err := r.Cookie(d.cookie())
	if err != nil || subtle.ConstantTimeCompare([]byte(c.Value), []byte(d.token)) != 1 {
		fail(w, 401, "Open Planet X from its icon to get in.")
		return
	}
	// only Planet X's own pages: not another page on this computer (any port counts as the same
	// site for cookies), and not a page elsewhere that sends the browser here
	own := fmt.Sprintf(":%d", d.cfg.UIPort)
	if o := r.Header.Get("Origin"); o != "" && o != "http://127.0.0.1"+own && o != "http://localhost"+own {
		fail(w, 403, "Blocked.")
		return
	}
	if sf := r.Header.Get("Sec-Fetch-Site"); sf == "cross-site" || (sf == "same-site" && r.Header.Get("Origin") == "") {
		fail(w, 403, "Blocked.")
		return
	}
	if d.updated != "" && !d.updMarked { // the new version's window is open: tell the update watcher it worked
		d.updMarked = true
		os.WriteFile(filepath.Join(d.dir, "update-ok"), []byte(d.updated), 0600)
	}
	d.mu.Lock()
	d.uiLast = time.Now()
	d.mu.Unlock()
	switch {
	case p == "/api/local/info":
		d.mu.Lock()
		out := map[string]any{"desktop": true, "keepRunning": d.cfg.KeepRunning, "startup": d.cfg.Startup,
			"host": hosting, "hostOn": d.cfg.HostOn, "games": d.cfg.Games, "media": d.cfg.Media, "dataDir": d.dir, "protected": strings.HasPrefix(d.cfg.DeviceKey, "dpapi:") || dpapiAvailable(),
			"activitySupported": activitySupported(), "updated": d.updated, "updateFailed": d.updFailed, "updateAsset": updateAsset()}
		if hosting {
			out["hostAddress"] = hostURL(d.cfg.HostPort)
		}
		d.mu.Unlock()
		jsonOut(w, 200, out)
	case p == "/api/local/devicekey":
		k, err := d.deviceKey()
		if err != nil {
			fail(w, 500, "This computer's key couldn't be opened: "+err.Error())
			return
		}
		jsonOut(w, 200, map[string]string{"key": base64.StdEncoding.EncodeToString(k)})
	case p == "/api/local/settings" && r.Method == "POST":
		var b struct {
			KeepRunning, Startup, Games, Media, HostOn *bool
		}
		json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&b)
		d.mu.Lock()
		if b.KeepRunning != nil {
			d.cfg.KeepRunning = *b.KeepRunning
		}
		if b.HostOn != nil {
			d.cfg.HostOn = *b.HostOn
		}
		if b.Startup != nil {
			if err := setStartup(*b.Startup, d.exe); err != nil {
				d.mu.Unlock()
				fail(w, 500, err.Error())
				return
			}
			d.cfg.Startup = *b.Startup
			// Starting with Windows means running in the background (for notifications);
			// turning it off goes back to quitting when the window closes.
			d.cfg.KeepRunning = *b.Startup
		}
		if b.Games != nil {
			d.cfg.Games = *b.Games
		}
		if b.Media != nil {
			d.cfg.Media = *b.Media
		}
		d.save()
		d.mu.Unlock()
		d.actMu.Lock()
		d.actAt = time.Time{}
		d.actMu.Unlock()
		jsonOut(w, 200, map[string]bool{"ok": true})
	case p == "/api/local/overlay-move" && r.Method == "POST":
		var b struct{ On, Reset bool }
		json.NewDecoder(io.LimitReader(r.Body, 1024)).Decode(&b)
		overlayMove(b.On, b.Reset)
		jsonOut(w, 200, map[string]bool{"ok": true})
	case p == "/api/local/overlay" && r.Method == "POST":
		var b struct {
			Name, Text, Color, Room, RoomName, Avatar string
			Mine                                      bool
		}
		json.NewDecoder(io.LimitReader(r.Body, 512<<10)).Decode(&b)
		overlayShow(b.Name, b.Text, b.Color, b.Room, b.RoomName, b.Avatar, b.Mine)
		jsonOut(w, 200, map[string]bool{"ok": true})
	case p == "/api/local/music-overlay" && r.Method == "POST":
		var st musicState
		json.NewDecoder(io.LimitReader(r.Body, 512<<10)).Decode(&st)
		musicOverlay(st)
		jsonOut(w, 200, map[string]bool{"ok": true})
	case p == "/api/local/music-cmds": // waits up to 25 seconds for buttons pressed on the music overlay
		jsonOut(w, 200, map[string]any{"cmds": musicNextCmds(25 * time.Second)})
	case p == "/api/local/overlay-keep" && r.Method == "POST":
		var st overlayPinState
		json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(&st)
		overlayKeep(st)
		jsonOut(w, 200, map[string]bool{"ok": true})
	case p == "/api/local/overlay-replies": // waits up to 25 seconds for an answer typed into the overlay
		jsonOut(w, 200, map[string]any{"replies": overlayNextReply(25 * time.Second)})
	case p == "/api/local/flash" && r.Method == "POST":
		go flashTaskbar()
		jsonOut(w, 200, map[string]bool{"ok": true})
	case p == "/api/local/open" && r.Method == "POST":
		var b struct{ URL, Browser string }
		json.NewDecoder(io.LimitReader(r.Body, 16384)).Decode(&b)
		u, err := url.Parse(b.URL)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			fail(w, 400, "That isn't a web link.")
			return
		}
		if err := openURL(u.String(), b.Browser); err != nil {
			fail(w, 500, err.Error())
			return
		}
		jsonOut(w, 200, map[string]bool{"ok": true})
	case p == "/api/local/browsers":
		list, def := listBrowsers()
		jsonOut(w, 200, map[string]any{"browsers": list, "default": def})
	case p == "/api/local/fetch":
		fetchForPreview(w, r.URL.Query().Get("url"))
	case p == "/api/local/activity":
		jsonOut(w, 200, d.activity())
	case strings.HasPrefix(p, "/api/update/"):
		d.serveUpdate(w, r, p)
	case p == "/api/local/host":
		d.host(w, r)
	case p == "/api/local/quit" && r.Method == "POST":
		jsonOut(w, 200, map[string]bool{"ok": true})
		go func() { time.Sleep(300 * time.Millisecond); d.quit() }()
	default:
		fail(w, 404, "Not found")
	}
}

func (d *Desk) activity() Activity {
	d.mu.Lock()
	games, media := d.cfg.Games, d.cfg.Media
	d.mu.Unlock()
	d.actMu.Lock()
	defer d.actMu.Unlock()
	if time.Since(d.actAt) < 10*time.Second {
		return d.actVal
	}
	d.actVal = detectActivity(games, media)
	d.actAt = time.Now()
	return d.actVal
}

func (d *Desk) quit() {
	log.Printf("closed")
	os.Remove(filepath.Join(d.dir, "session3.token"))
	os.Exit(0)
}

func (d *Desk) windowURL() string {
	return fmt.Sprintf("http://127.0.0.1:%d/auth?t=%s", d.cfg.UIPort, d.token)
}

// iconVersion goes up whenever the program's icon changes.
const iconVersion = "5"

func (d *Desk) refreshIconsOnce() {
	mark := filepath.Join(d.dir, "icon-version")
	if b, _ := os.ReadFile(mark); strings.TrimSpace(string(b)) == iconVersion {
		return
	}
	refreshIcons()
	os.WriteFile(mark, []byte(iconVersion), 0o600)
}

// stays says whether Planet X goes on without a window: only when that was chosen in Settings, by starting with
// Windows or by keeping a hosted game open. The caller holds the lock.
func (d *Desk) stays() bool { return d.cfg.KeepRunning || hosting && d.cfg.HostOn }

func (d *Desk) showWindow() {
	allowClipboard(filepath.Join(d.dir, "window"), d.cfg.UIPort)
	cmd, err := openWindow(d.windowURL(), filepath.Join(d.dir, "window"))
	watchWindowIDs()
	if err != nil {
		log.Printf("couldn't open a window: %v", err)
	}
	if cmd == nil {
		return
	}
	started := time.Now()
	go func() {
		cmd.Wait()
		if time.Since(started) < 5*time.Second {
			return
		}
		d.mu.Lock()
		keep := d.stays()
		d.mu.Unlock()
		if !keep {
			d.quit()
		}
	}()
}

// showRunning brings up the window of the Planet X that's already running.
func (d *Desk) showRunning(noWindow bool) {
	if tok, err := os.ReadFile(filepath.Join(d.dir, "session3.token")); err == nil && !noWindow {
		openWindow(fmt.Sprintf("http://127.0.0.1:%d/auth?t=%s", d.cfg.UIPort, strings.TrimSpace(string(tok))), filepath.Join(d.dir, "window"))
	}
}

// takeOver: Planet X can keep running after its window is closed, so somebody who opens a newer one
// would only get the old one's window. When this program is newer, it asks the running one to close
// and says true once it has.
func (d *Desk) takeOver() bool {
	base := fmt.Sprintf("http://127.0.0.1:%d", d.cfg.UIPort)
	c := &http.Client{Timeout: 3 * time.Second}
	resp, err := c.Get(base + "/api/ping")
	if err != nil {
		return true
	}
	var j struct{ App, Build string } // the first versions didn't say their build
	json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&j)
	resp.Body.Close()
	if j.App != "planetx3" || j.Build >= appBuild {
		return false
	}
	tok, err := os.ReadFile(filepath.Join(d.dir, "session3.token"))
	if err != nil {
		return false
	}
	req, _ := http.NewRequest("POST", base+"/api/local/quit", nil)
	req.AddCookie(&http.Cookie{Name: d.cookie(), Value: strings.TrimSpace(string(tok))})
	resp, err = c.Do(req)
	if err != nil {
		return false
	}
	resp.Body.Close()
	if resp.StatusCode != 200 {
		return false
	}
	for i := 0; i < 40; i++ {
		time.Sleep(150 * time.Millisecond)
		if !answers(d.cfg.UIPort) {
			log.Printf("closed the older Planet X (%s) that was running", j.Build)
			return true
		}
	}
	return false
}

func defaultDir() string {
	if d := os.Getenv("APPDATA"); d != "" {
		return filepath.Join(d, "Planet X")
	}
	h, _ := os.UserHomeDir()
	return filepath.Join(h, ".planetx")
}

// defaultServerDir: /var/lib/planetx on Linux, ProgramData\Planet X Server on Windows
func defaultServerDir() string {
	if d := os.Getenv("ProgramData"); d != "" {
		return filepath.Join(d, "Planet X Server")
	}
	if os.Getenv("APPDATA") != "" {
		return filepath.Join(os.Getenv("APPDATA"), "Planet X Server")
	}
	return "/var/lib/planetx"
}

func main() {
	hub := flag.Bool("server", false, "run as the always-on Planet X server")
	flag.BoolVar(hub, "hub", false, "same as --server")
	ed := flag.String("edition", "open", `"locked" (Planet X Locked: end-to-end encrypted, home network and Tailscale only) or "open" (Planet X: reachable from the internet, the server gives out room access)`)
	listen := flag.String("listen", "127.0.0.1:47902", "server: address to listen on (0.0.0.0:47902 for every network)")
	domain := flag.String("domain", "", "server (Planet X edition): this server's web address, for automatic HTTPS on ports 80 and 443")
	dir := flag.String("data", "", "folder to keep everything in")
	maxMB := flag.Int64("max-mb", 100, "server: largest file that can be shared, in MB (the admin panel can change it)")
	bg := flag.Bool("background", false, "start without opening a window")
	uiPort := flag.Int("ui-port", 0, "port for the window (this computer only)")
	noWindow := flag.Bool("no-window", false, "never open a window (for testing)")
	updWatch := flag.String("update-watch", "", "(used by one-click updates) start this new version, and go back if it doesn't open")
	updPort := flag.Int("update-port", 0, "(used by one-click updates)")
	updMark := flag.String("update-mark", "", "(used by one-click updates)")
	updVer := flag.String("update-version", "", "(used by one-click updates)")
	updated := flag.String("updated", "", "(used by one-click updates) this copy was just updated to this version")
	updFailed := flag.String("update-failed", "", "(used by one-click updates) the update to this version didn't start")
	turnPort := flag.Int("turn-port", 3480, "server: port for the call relay (0 turns it off)")
	var videoLibs, musicLibs libFlag
	flag.Var(&videoLibs, "video", `server: share a folder of videos, as "Name=/path" (can be given more than once)`)
	flag.Var(&musicLibs, "music", `server: share a folder of music, as "Name=/path" (can be given more than once)`)
	var comicLibs, bookLibs libFlag
	flag.Var(&comicLibs, "comics", `server: share a folder of comics (cbz, cbr, pdf), as "Name=/path"`)
	flag.Var(&bookLibs, "books", `server: share a folder of ebooks (epub, pdf, txt), as "Name=/path"`)
	var upMusic libFlag
	flag.Var(&upMusic, "upload-music", `server: share a folder of music that allowed accounts may upload into, as "Name=/path"`)
	resetUser := flag.String("reset-password", "", "server: give this account a new password (stop the server first; with --data and --password), then stop")
	newPass := flag.String("password", "", "with --reset-password: the new password")
	version := flag.Bool("version", false, "print the version and stop")
	openFW := flag.Bool("open-firewall", false, "Windows, as administrator: let players on the local network reach this program, then stop")
	allowW := flag.Bool("allow-write", false, "Linux server, with sudo: let Planet X change files in the folders named after it (Server files), then restart it")
	allowSvc := flag.String("service", "planetx", "with --allow-write: the systemd service's name")
	allowUser := flag.String("account", "planetx", "with --allow-write: the account the server runs as")
	flag.Parse()
	if *openFW {
		if err := openFirewall(); err != nil {
			os.Exit(1)
		}
		return
	}
	if *allowW {
		os.Exit(allowWrite(flag.Args(), *allowSvc, *allowUser))
	}

	if *version {
		fmt.Println("Planet X", appVersion)
		return
	}
	if *updWatch != "" {
		runUpdateWatch(*updWatch, *updPort, *updMark, *updVer, flag.Args())
		return
	}
	edition = "open"
	if *ed == "locked" {
		edition = "locked"
	}
	dataFromFlag = *dir != ""
	if *dir == "" && (*hub || *resetUser != "") {
		*dir = defaultServerDir()
		if edition == "open" && os.Getenv("ProgramData") != "" {
			*dir += " (Open)" // Windows: the two editions keep separate accounts and rooms
		}
		if *hub {
			*dir = resolveDataDir(*dir) // the admin may have moved it (Admin › Server)
		} else if b, err := os.ReadFile(filepath.Join(*dir, pointerFile)); err == nil && strings.TrimSpace(string(b)) != "" {
			*dir = strings.TrimSpace(string(b))
		}
	} else if *hub {
		activeData, defaultData = *dir, *dir
	}
	if *resetUser != "" {
		if len(*newPass) < 8 {
			fmt.Fprintln(os.Stderr, "Give a new password of at least 8 characters with --password.")
			os.Exit(1)
		}
		resetPasswordCommand(*dir, *resetUser, *newPass)
		return
	}

	if *hub {
		os.MkdirAll(*dir, 0o700)
		log.SetFlags(log.LstdFlags)
		libs, err := parseLibs(videoLibs, musicLibs, comicLibs, bookLibs, upMusic)
		if err != nil {
			log.Fatal(err)
		}
		comicCacheDir = filepath.Join(*dir, "cache", "comics")
		if edition == "locked" && *domain != "" {
			log.Fatal("--domain is for the Planet X edition (--edition open). Planet X Locked stays on your home network and Tailscale.")
		}
		if placeholderDomain(*domain) {
			log.Printf("--domain %s is only the example from the start file, so https is off for now.", *domain)
			log.Printf("Put your own domain name there when you want people to reach this server from the internet.")
			*domain = ""
		}
		runHub(*listen, *dir, *maxMB, *turnPort, libs, *domain)
		return
	}

	d := &Desk{dir: *dir, updated: *updated, updFailed: *updFailed}
	if d.dir == "" {
		d.dir = defaultDir()
	}
	os.MkdirAll(d.dir, 0700)
	overlayFile = filepath.Join(d.dir, "overlay.json")
	if exe, err := os.Executable(); err == nil {
		d.exe = exe
	}
	logPath := filepath.Join(d.dir, "planetx.log")
	if st, err := os.Stat(logPath); err == nil && st.Size() > 1<<20 {
		os.Remove(logPath)
	}
	if lf, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600); err == nil {
		log.SetOutput(io.MultiWriter(lf, os.Stderr))
	}
	// 47861: Planet X's own local port.
	d.cfg = DeskCfg{UIPort: 47861}
	if raw, err := os.ReadFile(d.cfgPath()); err == nil {
		json.Unmarshal(raw, &d.cfg)
	}
	d.cfg.KeepRunning = d.cfg.Startup // up to 1.3.0, hosting a game once turned this on for good, unasked
	if d.cfg.UIPort == 47831 || d.cfg.UIPort == 0 {
		d.cfg.UIPort = 47861 // early test builds saved another port
	}
	if *uiPort > 0 {
		d.cfg.UIPort = *uiPort
	}
	d.save()

	c := &http.Client{Timeout: 1500 * time.Millisecond}
	if resp, err := c.Get(fmt.Sprintf("http://127.0.0.1:%d/api/ping", d.cfg.UIPort)); err == nil {
		resp.Body.Close()
		if !d.takeOver() {
			d.showRunning(*noWindow)
			return
		}
	}
	d.token = randHex(24)
	os.WriteFile(filepath.Join(d.dir, "session3.token"), []byte(d.token), 0600)
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", d.cfg.UIPort))
	if err != nil {
		showError(fmt.Sprintf("Planet X couldn't start: port %d is busy.\n\n%v", d.cfg.UIPort, err))
		os.Exit(1)
	}
	if d.cfg.Host {
		if err := d.startHost(false); err != nil {
			log.Printf("couldn't host: %v", err)
		}
	}
	log.Printf("started; window on 127.0.0.1:%d", d.cfg.UIPort)
	go func() {
		for range time.Tick(time.Minute) {
			d.mu.Lock()
			idle := !d.uiLast.IsZero() && time.Since(d.uiLast) > 10*time.Minute
			keep := d.stays()
			d.mu.Unlock()
			if idle && !keep {
				d.quit()
			}
		}
	}()
	if !*bg && !*noWindow {
		go func() { time.Sleep(200 * time.Millisecond); d.showWindow() }()
	}
	go d.refreshIconsOnce()
	fmt.Println("Planet X window:", d.windowURL())
	(&http.Server{Handler: d, ReadHeaderTimeout: 10 * time.Second}).Serve(ln)
}

// fetchForPreview gets the start of a web page (or a small picture) so the app can
// build a link preview. Only the person who sent the link fetches it; the preview
// then travels to the others locked inside the message.
var previewClient = &http.Client{Timeout: 8 * time.Second, CheckRedirect: func(req *http.Request, via []*http.Request) error {
	if len(via) >= 6 {
		return errors.New("too many redirects")
	}
	return nil
}}

func fetchForPreview(w http.ResponseWriter, raw string) {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		fail(w, 400, "That isn't a web link.")
		return
	}
	req, _ := http.NewRequest("GET", u.String(), nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; Planet X/3; link preview) facebookexternalhit/1.1")
	req.Header.Set("Accept", "text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.5")
	req.Header.Set("Accept-Language", "en-US,en;q=0.8")
	resp, err := previewClient.Do(req)
	if err != nil {
		fail(w, 502, "Couldn't reach that page.")
		return
	}
	defer resp.Body.Close()
	ct := resp.Header.Get("Content-Type")
	limit := int64(1 << 20)
	if strings.HasPrefix(ct, "image/") {
		limit = 4 << 20
	} else if !strings.Contains(ct, "html") && !strings.Contains(ct, "json") && ct != "" {
		limit = 0
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("X-Type", ct)
	w.Header().Set("X-Final-URL", resp.Request.URL.String())
	w.WriteHeader(resp.StatusCode)
	if limit > 0 {
		io.Copy(w, io.LimitReader(resp.Body, limit))
	}
}
