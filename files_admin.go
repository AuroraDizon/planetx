package main

/* Server files: a two-pane file manager in the app (like Total Commander or WinSCP) for folders on
   the server itself, made for tidying media libraries: quick renaming, batch rename with a preview,
   copy, move, upload, download, delete. Dungeon Masters always have the library folders (rulebooks,
   music) here, to keep them in order. Other folders on the server are only for its admins, only when
   Admin › Features › Server files is on, and only the ones an admin has added (Admin › Server files,
   kept in server-folders.json in the data folder). Every path is checked after following links, so nothing
   outside an added folder can be reached. The server can only change what its own account may. */

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type fileRoot struct {
	Name  string `json:"name"`
	Path  string `json:"path"`
	Fixed bool   `json:"fixed,omitempty"` // from --files, can't be removed in the app
	Lib   string `json:"lib,omitempty"`   // one of the library folders: its id
}

var fileRoots struct {
	sync.Mutex
	file  string
	fixed []fileRoot
	list  []fileRoot
}

func setupFileRoots(dir string, flags []string) {
	fileRoots.file = filepath.Join(dir, "server-folders.json")
	for _, f := range flags {
		name, p, ok := strings.Cut(f, "=")
		if !ok {
			name, p = filepath.Base(f), f
		}
		if p = filepath.Clean(strings.TrimSpace(p)); filepath.IsAbs(p) {
			fileRoots.fixed = append(fileRoots.fixed, fileRoot{Name: strings.TrimSpace(name), Path: p, Fixed: true})
		}
	}
	if b, err := os.ReadFile(fileRoots.file); err == nil {
		json.Unmarshal(b, &fileRoots.list)
	}
}

func allFileRoots() []fileRoot {
	fileRoots.Lock()
	defer fileRoots.Unlock()
	out := append([]fileRoot{}, fileRoots.fixed...)
	return append(out, fileRoots.list...)
}

func saveFileRootsLocked() error {
	b, _ := json.MarshalIndent(fileRoots.list, "", "  ")
	tmp := fileRoots.file + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, fileRoots.file)
}

// rootsFor: the folders this account may work in: the libraries for a Dungeon Master, then the
// folders the admins added, while Server files is switched on (Admin › Features)
func (h *Hub) rootsFor(u *User) []fileRoot {
	out := []fileRoot{}
	have := map[string]bool{}
	if u.is("dm") {
		for _, l := range h.libList() {
			out = append(out, fileRoot{Name: l.Name, Path: l.root, Lib: l.ID})
			have[l.root] = true
		}
	}
	acct.mu.Lock()
	on := u.manages() && acct.feature("serverFiles")
	acct.mu.Unlock()
	if on {
		for _, x := range allFileRoots() {
			if !have[x.Path] {
				out = append(out, x)
			}
		}
	}
	return out
}

// everything is allowed to admins, and to Dungeon Masters in the libraries
func fullFiles(u *User, rt fileRoot) bool { return u.is("admin") || (rt.Lib != "" && u.is("dm")) }

// what a manager may do in Server files: look, move, make folders, set covers (not rename, delete,
// copy, upload, or change which folders are offered)
var managerOps = map[string]bool{"mkdir": true, "move": true, "cover": true}

// fmPath turns (root number, path inside it) into a real path, refusing anything that escapes the
// root. With mustExist false the last part may be missing (a new name), but its folder must exist.
func fmPath(roots []fileRoot, root int, rel string, mustExist bool) (string, fileRoot, error) {
	if root < 0 || root >= len(roots) {
		return "", fileRoot{}, errors.New("That folder isn't one you've picked.")
	}
	rt := roots[root]
	base, err := filepath.EvalSymlinks(rt.Path)
	if err != nil {
		return "", rt, fmt.Errorf("The server can't open %s (is it there, and may the server's account read it?)", rt.Path)
	}
	clean := path.Clean("/" + strings.ReplaceAll(rel, "\\", "/"))
	full := filepath.Join(base, filepath.FromSlash(clean))
	inside := func(p string) bool {
		return p == base || strings.HasPrefix(p, base+string(filepath.Separator))
	}
	real, err := filepath.EvalSymlinks(full)
	if err == nil {
		if !inside(real) {
			return "", rt, errors.New("That's outside the folder.")
		}
		return real, rt, nil
	}
	if mustExist || clean == "/" {
		return "", rt, errors.New("That isn't there any more.")
	}
	parent, err := filepath.EvalSymlinks(filepath.Dir(full))
	if err != nil || !inside(parent) {
		return "", rt, errors.New("That folder isn't there.")
	}
	return filepath.Join(parent, filepath.Base(full)), rt, nil
}

func okName(n string) bool {
	return n != "" && n != "." && n != ".." && !strings.ContainsAny(n, "/\\\x00") && len(n) <= 255
}

type fmEntry struct {
	Name string `json:"name"`
	Dir  bool   `json:"dir,omitempty"`
	Link bool   `json:"link,omitempty"`
	Size int64  `json:"size"`
	Mod  int64  `json:"mod"`
	Mode string `json:"mode"`
}

func (h *Hub) files(w http.ResponseWriter, r *http.Request, u *User, what string) {
	roots := h.rootsFor(u)
	if len(roots) == 0 && !u.is("admin") {
		fail(w, 403, "The file organizer is only for Dungeon Masters.")
		return
	}
	q := r.URL.Query()
	root, _ := strconv.Atoi(q.Get("root"))
	if (what == "put" && root >= 0 && root < len(roots) && !fullFiles(u, roots[root])) || (what == "roots" && r.Method == "POST" && !u.is("admin")) {
		fail(w, 403, "Only the server's admins can do that.")
		return
	}
	switch what {
	case "roots":
		h.filesRoots(w, r, u)
	case "list":
		dir, _, err := fmPath(roots, root, q.Get("path"), true)
		if err != nil {
			fail(w, 404, err.Error())
			return
		}
		if st, err := os.Stat(dir); err == nil && !st.IsDir() {
			fail(w, 400, "notdir")
			return
		}
		ents, err := os.ReadDir(dir)
		if err != nil {
			if errors.Is(err, fs.ErrPermission) {
				fail(w, 403, "The server's account isn't allowed to open this folder. See \"Server files\" in the guide to give it access.")
			} else {
				fail(w, 500, "The server couldn't open this folder: "+err.Error())
			}
			return
		}
		out := []fmEntry{}
		for _, e := range ents {
			fi, err := e.Info()
			if err != nil {
				continue
			}
			x := fmEntry{Name: e.Name(), Size: fi.Size(), Mod: fi.ModTime().Unix(), Mode: fi.Mode().Perm().String()}
			if fi.Mode()&fs.ModeSymlink != 0 {
				x.Link = true
				if st, err := os.Stat(filepath.Join(dir, e.Name())); err == nil {
					fi = st
					x.Size = st.Size()
				}
			}
			x.Dir = fi.IsDir()
			if x.Dir {
				x.Size = 0
			}
			out = append(out, x)
		}
		sort.Slice(out, func(i, j int) bool {
			if out[i].Dir != out[j].Dir {
				return out[i].Dir
			}
			return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
		})
		var free uint64
		free = diskFree(dir)
		write := false // can the server change things here? (Linux: often not, until --allow-write)
		if f, err := os.CreateTemp(dir, ".sl-check-*"); err == nil {
			f.Close()
			os.Remove(f.Name())
			write = true
		}
		jsonOut(w, 200, map[string]any{"entries": out, "free": free, "write": write, "abs": dir, "os": runtime.GOOS})
	case "get":
		p, _, err := fmPath(roots, root, q.Get("path"), true)
		if err != nil {
			fail(w, 404, err.Error())
			return
		}
		f, err := os.Open(p)
		if err != nil {
			fail(w, 403, "The server isn't allowed to read that.")
			return
		}
		defer f.Close()
		st, err := f.Stat()
		if err != nil || st.IsDir() {
			fail(w, 400, "That's a folder.")
			return
		}
		name := filepath.Base(p)
		disp := "attachment"
		if q.Get("view") == "1" {
			disp = "inline"
		}
		w.Header().Set("Content-Disposition", disp+"; filename*=UTF-8''"+url.PathEscape(name))
		if ct := mime.TypeByExtension(filepath.Ext(name)); ct != "" && disp == "inline" {
			w.Header().Set("Content-Type", ct)
		} else {
			w.Header().Set("Content-Type", "application/octet-stream")
		}
		w.Header().Set("Content-Security-Policy", "sandbox")
		http.ServeContent(w, r, "", st.ModTime(), f)
	case "put":
		if r.Method != "POST" {
			fail(w, 405, "POST")
			return
		}
		dir, _, err := fmPath(roots, root, q.Get("path"), true)
		if err != nil {
			fail(w, 404, err.Error())
			return
		}
		name := q.Get("name")
		if !okName(name) {
			fail(w, 400, "That file name won't work on the server.")
			return
		}
		dest := filepath.Join(dir, name)
		if st, err := os.Lstat(dest); err == nil {
			if st.IsDir() {
				fail(w, 409, "There's a folder called "+name+" here.")
				return
			}
			if q.Get("replace") != "1" {
				fail(w, 409, "exists")
				return
			}
		}
		f, err := os.CreateTemp(dir, ".sl-up-*")
		if err != nil {
			fail(w, 403, "The server isn't allowed to save into this folder.")
			return
		}
		n, err := io.Copy(f, r.Body)
		f.Close()
		want, _ := strconv.ParseInt(q.Get("size"), 10, 64)
		if err != nil || (want > 0 && n != want) {
			os.Remove(f.Name())
			fail(w, 400, "The upload didn't finish.")
			return
		}
		os.Chmod(f.Name(), 0o644)
		if mt, _ := strconv.ParseInt(q.Get("mod"), 10, 64); mt > 0 {
			t := time.UnixMilli(mt)
			os.Chtimes(f.Name(), t, t)
		}
		if err := os.Rename(f.Name(), dest); err != nil {
			os.Remove(f.Name())
			fail(w, 500, "The server couldn't save it.")
			return
		}
		jsonOut(w, 200, map[string]any{"ok": true})
	case "op":
		if r.Method != "POST" {
			fail(w, 405, "POST")
			return
		}
		h.filesOp(w, r, u)
	default:
		fail(w, 404, "Not found")
	}
}

func (h *Hub) filesRoots(w http.ResponseWriter, r *http.Request, u *User) {
	if r.Method == "POST" {
		var b struct{ Action, Name, Path string }
		if readJSON(r, 8192, &b) != nil {
			fail(w, 400, "Bad request")
			return
		}
		p := filepath.Clean(strings.TrimSpace(b.Path))
		fileRoots.Lock()
		switch b.Action {
		case "add":
			if !filepath.IsAbs(p) {
				fileRoots.Unlock()
				fail(w, 400, "Type the folder's full path on the server, like /srv/media or D:\\Media.")
				return
			}
			if st, err := os.Stat(p); err != nil || !st.IsDir() {
				fileRoots.Unlock()
				if errors.Is(err, fs.ErrPermission) {
					fail(w, 400, "The server isn't allowed to open "+p+". See \"Server files\" in the guide.")
				} else {
					fail(w, 400, "There's no folder at "+p+" on the server. Make it first.")
				}
				return
			}
			name := trunc(strings.TrimSpace(b.Name), 40)
			if name == "" {
				name = filepath.Base(p)
			}
			for _, x := range append(fileRoots.fixed, fileRoots.list...) {
				if x.Path == p {
					fileRoots.Unlock()
					fail(w, 400, "That folder is already on the list.")
					return
				}
			}
			fileRoots.list = append(fileRoots.list, fileRoot{Name: name, Path: p})
		case "remove":
			out := fileRoots.list[:0]
			for _, x := range fileRoots.list {
				if x.Path != p {
					out = append(out, x)
				}
			}
			fileRoots.list = out
		default:
			fileRoots.Unlock()
			fail(w, 400, "Bad request")
			return
		}
		err := saveFileRootsLocked()
		fileRoots.Unlock()
		if err != nil {
			fail(w, 500, "The server couldn't save the list.")
			return
		}
	}
	type rootOut struct {
		fileRoot
		OK    bool   `json:"ok"`
		Write bool   `json:"write"`
		Why   string `json:"why,omitempty"`
	}
	out := []rootOut{}
	for _, x := range h.rootsFor(u) {
		o := rootOut{fileRoot: x}
		if _, err := os.ReadDir(x.Path); err == nil {
			o.OK = true
			if f, err := os.CreateTemp(x.Path, ".sl-check-*"); err == nil {
				f.Close()
				os.Remove(f.Name())
				o.Write = true
			}
		} else if errors.Is(err, fs.ErrNotExist) {
			o.Why = "not there"
		} else {
			o.Why = "the server isn't allowed in"
		}
		out = append(out, o)
	}
	jsonOut(w, 200, map[string]any{"roots": out})
}

func (h *Hub) filesOp(w http.ResponseWriter, r *http.Request, u *User) {
	var b struct {
		Action  string      `json:"action"`
		Root    int         `json:"root"`
		Path    string      `json:"path"`  // the folder the names are in
		Names   []string    `json:"names"` // what to act on
		Name    string      `json:"name"`  // mkdir / rename: the new name
		To      int         `json:"to"`    // copy / move: destination root
		ToPath  string      `json:"toPath"`
		Replace bool        `json:"replace"`
		Pairs   [][2]string `json:"pairs"` // renames: many at once, [old, new]
	}
	if readJSON(r, 1<<20, &b) != nil {
		fail(w, 400, "Bad request")
		return
	}
	roots := h.rootsFor(u)
	dir, from, err := fmPath(roots, b.Root, b.Path, true)
	if err != nil {
		fail(w, 404, err.Error())
		return
	}
	if !fullFiles(u, from) && (!managerOps[b.Action] || b.Replace) {
		fail(w, 403, "Only the server's admins can do that (managers can move things and make folders).")
		return
	}
	for _, n := range b.Names {
		if !okName(n) {
			fail(w, 400, "Bad name")
			return
		}
	}
	permErr := func(err error, what string) {
		if errors.Is(err, fs.ErrPermission) {
			fail(w, 403, "The server isn't allowed to "+what+" here.")
		} else if errors.Is(err, fs.ErrExist) {
			fail(w, 409, "Something with that name is already there.")
		} else {
			fail(w, 500, "The server couldn't "+what+": "+strings.TrimPrefix(err.Error(), dir))
		}
	}
	switch b.Action {
	case "cover": // a picture becomes the cover Watch shows: of its folder (Name "") or of one video beside it
		if len(b.Names) != 1 || imageExt[strings.ToLower(filepath.Ext(b.Names[0]))] == "" {
			fail(w, 400, "Pick one picture (.jpg, .png or .webp).")
			return
		}
		src, ext := b.Names[0], strings.ToLower(filepath.Ext(b.Names[0]))
		if ext == ".jpeg" {
			ext = ".jpg"
		}
		base := "poster" // the same names Watch › 🖼 uses
		if b.Name != "" {
			if !okName(b.Name) {
				fail(w, 400, "Bad name")
				return
			}
			if _, err := os.Stat(filepath.Join(dir, b.Name)); err != nil {
				fail(w, 404, "That video isn't there any more.")
				return
			}
			base = strings.TrimSuffix(b.Name, filepath.Ext(b.Name)) + "-poster"
		}
		to := base + ext
		if strings.EqualFold(to, src) {
			jsonOut(w, 200, map[string]any{"ok": true, "name": src})
			return
		}
		for _, x := range artExts { // the old one goes, but never the picture being used
			for _, n := range []string{base + x, base + strings.ToUpper(x)} {
				if !strings.EqualFold(n, src) {
					os.Remove(filepath.Join(dir, n))
				}
			}
		}
		in, err := os.Open(filepath.Join(dir, src))
		if err != nil {
			permErr(err, "read that picture")
			return
		}
		defer in.Close()
		out, err := os.OpenFile(filepath.Join(dir, to), os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
		if err != nil {
			permErr(err, "save the cover")
			return
		}
		_, err = io.Copy(out, in)
		if e := out.Close(); err == nil {
			err = e
		}
		if err != nil {
			os.Remove(filepath.Join(dir, to))
			permErr(err, "save the cover")
			return
		}
		jsonOut(w, 200, map[string]any{"ok": true, "name": to})
		return
	case "mkdir":
		if !okName(b.Name) {
			fail(w, 400, "That name won't work on the server.")
			return
		}
		if err := os.Mkdir(filepath.Join(dir, b.Name), 0o755); err != nil {
			permErr(err, "make a folder")
			return
		}
	case "newfile":
		if !okName(b.Name) {
			fail(w, 400, "That name won't work on the server.")
			return
		}
		f, err := os.OpenFile(filepath.Join(dir, b.Name), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
		if err != nil {
			permErr(err, "make a file")
			return
		}
		f.Close()
	case "rename":
		if len(b.Names) != 1 || !okName(b.Name) {
			fail(w, 400, "That name won't work on the server.")
			return
		}
		to := filepath.Join(dir, b.Name)
		if _, err := os.Lstat(to); err == nil && !strings.EqualFold(b.Name, b.Names[0]) {
			fail(w, 409, "Something called "+b.Name+" is already there.")
			return
		}
		if err := os.Rename(filepath.Join(dir, b.Names[0]), to); err != nil {
			permErr(err, "rename that")
			return
		}
		noteMoves([2]string{filepath.Join(dir, b.Names[0]), to})
	case "renames":
		// rename many files in one go (batch rename). Checked first, then done in two steps
		// through hidden names so swapping names (a -> b, b -> a) works.
		olds, news := map[string]bool{}, map[string]bool{}
		for _, p := range b.Pairs {
			if !okName(p[0]) || !okName(p[1]) {
				fail(w, 400, "\""+p[1]+"\" won't work as a name on the server.")
				return
			}
			if news[strings.ToLower(p[1])] {
				fail(w, 409, "Two files would both be called "+p[1]+".")
				return
			}
			olds[p[0]], news[strings.ToLower(p[1])] = true, true
		}
		for _, p := range b.Pairs {
			if _, err := os.Lstat(filepath.Join(dir, p[0])); err != nil {
				fail(w, 404, p[0]+" isn't there any more.")
				return
			}
			if _, err := os.Lstat(filepath.Join(dir, p[1])); err == nil && !olds[p[1]] && !strings.EqualFold(p[0], p[1]) {
				fail(w, 409, "Something called "+p[1]+" is already there.")
				return
			}
		}
		tag := ".sl-ren-" + randHex(4) + "-"
		done := 0
		for i, p := range b.Pairs {
			if err := os.Rename(filepath.Join(dir, p[0]), filepath.Join(dir, tag+strconv.Itoa(i))); err != nil {
				for j := 0; j < done; j++ { // put back what was moved
					os.Rename(filepath.Join(dir, tag+strconv.Itoa(j)), filepath.Join(dir, b.Pairs[j][0]))
				}
				permErr(err, "rename "+p[0])
				return
			}
			done++
		}
		for i, p := range b.Pairs {
			os.Rename(filepath.Join(dir, tag+strconv.Itoa(i)), filepath.Join(dir, p[1]))
		}
		/* through the hidden names here too, so that a swap is followed as a swap */
		var hops [][2]string
		for i, p := range b.Pairs {
			hops = append(hops, [2]string{filepath.Join(dir, p[0]), filepath.Join(dir, tag+strconv.Itoa(i))})
		}
		for i, p := range b.Pairs {
			hops = append(hops, [2]string{filepath.Join(dir, tag+strconv.Itoa(i)), filepath.Join(dir, p[1])})
		}
		noteMoves(hops...)
	case "sniff": // what each file really is, for putting lost extensions back
		exts, why := sniffNames(dir, b.Names)
		jsonOut(w, 200, map[string]any{"exts": exts, "why": why})
		return
	case "delete":
		for _, n := range b.Names {
			if err := os.RemoveAll(filepath.Join(dir, n)); err != nil {
				permErr(err, "delete "+n)
				return
			}
		}
	case "copy", "move":
		toRoot := b.To
		dest, into, err := fmPath(roots, toRoot, b.ToPath, true)
		if err != nil {
			fail(w, 404, err.Error())
			return
		}
		if b.Action == "copy" && !fullFiles(u, into) || b.Replace && !fullFiles(u, into) {
			fail(w, 403, "Only the server's admins can do that there.")
			return
		}
		for _, n := range b.Names {
			src, to := filepath.Join(dir, n), filepath.Join(dest, n)
			if src == to {
				fail(w, 400, "That's the same folder.")
				return
			}
			if to == src || strings.HasPrefix(to, src+string(filepath.Separator)) {
				fail(w, 400, "A folder can't go inside itself.")
				return
			}
			if _, err := os.Lstat(to); err == nil {
				if !b.Replace {
					fail(w, 409, "exists:"+n)
					return
				}
				if err := os.RemoveAll(to); err != nil {
					permErr(err, "replace "+n)
					return
				}
			}
			if b.Action == "move" {
				if err := os.Rename(src, to); err == nil {
					noteMoves([2]string{src, to})
					continue
				}
			}
			if err := fmCopy(src, to); err != nil {
				os.RemoveAll(to)
				permErr(err, b.Action+" "+n)
				return
			}
			if b.Action == "move" {
				if err := os.RemoveAll(src); err != nil {
					permErr(err, "remove the old "+n)
					return
				}
				noteMoves([2]string{src, to})
			}
		}
	default:
		fail(w, 400, "Bad request")
		return
	}
	jsonOut(w, 200, map[string]any{"ok": true})
}

// fmCopy copies a file or a whole folder (links are copied as links)
func fmCopy(src, dst string) error {
	st, err := os.Lstat(src)
	if err != nil {
		return err
	}
	switch {
	case st.Mode()&fs.ModeSymlink != 0:
		t, err := os.Readlink(src)
		if err != nil {
			return err
		}
		return os.Symlink(t, dst)
	case st.IsDir():
		if err := os.Mkdir(dst, st.Mode().Perm()|0o700); err != nil {
			return err
		}
		ents, err := os.ReadDir(src)
		if err != nil {
			return err
		}
		for _, e := range ents {
			if err := fmCopy(filepath.Join(src, e.Name()), filepath.Join(dst, e.Name())); err != nil {
				return err
			}
		}
		return nil
	case st.Mode().IsRegular():
		in, err := os.Open(src)
		if err != nil {
			return err
		}
		defer in.Close()
		out, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, st.Mode().Perm())
		if err != nil {
			return err
		}
		if _, err := io.Copy(out, in); err != nil {
			out.Close()
			return err
		}
		if err := out.Close(); err != nil {
			return err
		}
		os.Chtimes(dst, st.ModTime(), st.ModTime())
		return nil
	}
	return nil // sockets, devices: skipped
}
