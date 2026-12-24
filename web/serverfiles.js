"use strict";
/* Server files: a two-pane file manager for folders on the server (like Total Commander or WinSCP),
   on the PC and the phone. Dungeon Masters use it for the library folders (rulebooks, music), from the
   Library tab. Other folders on the server are for its admins, while Admin › Features › Server files
   is on, and only the ones added in Admin › Server files.
   Made for tidying the libraries: renaming is quick (tap ✎, or F2; Enter saves and Tab goes on to
   the next file), and Batch rename does a whole season at once with a preview, and can be undone.
   Keys on the PC: ↑ ↓ move, Enter opens, Space selects, Backspace goes up, Tab swaps sides,
   F2 rename, F5 copy, F6 move, F7 new folder, F8 or Delete deletes, Ctrl+A selects all. */

const ServerFiles = (() => {
  let roots = [], places = [], allowed = false, admin = false;
  // every folder that can be opened (keys 0, 1, …)
  const rootOf = k => places.find(x => x.key === k);
  function makePlaces(){ places = roots.map((r, i) => ({key: i, name: r.name, path: r.path, write: r.write, lib: r.lib})); }
  let view = null, active = 0, undo = null, editing = false;
  const panes = [0, 1].map(i => ({i, root: 0, path: "", entries: [], sel: new Set(), cur: 0, filter: "", sort: "name", desc: false, err: "", free: 0, loading: false}));

  const url = (what, q = {}) => {
    const p = new URLSearchParams(q), k = MediaHub.key?.();
    if (k) p.set("key", k);
    return Sync.hubURL("/hub/files/" + what + "?" + p);
  };
  async function api(what, q = {}, body = null, timeout = 30000){
    let r;
    try { r = await Net.fetch(url(what, q), {method: body ? "POST" : "GET", headers: body ? {"Content-Type": "application/json"} : {}, body: body ? JSON.stringify(body) : null, timeout}); }
    catch { throw new Error("The server didn't answer."); }
    let j = {}; try { j = await r.json(); } catch {}
    if (!r.ok) throw Object.assign(new Error(j.error || "The server answered " + r.status), {status: r.status});
    return j;
  }
  const op = (b, timeout = 6 * 3600000) => api("op", {root: b.root}, b, timeout);

  /* is this person allowed? (shows the 🗂 button in the top bar) */
  const full = p => admin || !!rootOf(p.root)?.lib; // libraries: a Dungeon Master may do everything
  const serverToo = () => places.some(x => !x.lib);
  const onlyAdmins = () => toast("Only the server's admins can do that. Managers can move things and make folders.");
  async function check(){
    admin = Server.isAdmin();
    if (!Device.hub || !Server.manages()) allowed = false;
    else try { const j = await api("roots"); roots = j.roots || []; makePlaces(); allowed = true; }
    catch { allowed = false; }
    const b = $("#sfilesBtn"); if (b) b.hidden = !allowed || !Server.on("serverFiles");
    if (typeof Term !== "undefined") Term.showButton();
  }

  const fmtSize = n => n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + " KB" : n < 1073741824 ? (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB" : (n / 1073741824).toFixed(2) + " GB";
  const fmtDate = s => { const d = new Date(s * 1000); return d.toLocaleDateString([], {year: "2-digit", month: "short", day: "numeric"}) + " " + d.toLocaleTimeString([], {hour: "numeric", minute: "2-digit"}); };
  const join = (a, b) => a ? a + "/" + b : b;
  const other = p => panes[1 - p.i];
  const twoUp = () => innerWidth >= 820 && !(matchMedia("(pointer: coarse)").matches && innerWidth < 1100); // phones (even sideways): one side at a time
  const badChars = /[\/\\\x00]/;
  // extensions that are really extensions (so "Dr. Who" or "Vol.2 Eng Subs" aren't mistaken for one)
  const KNOWN = new Set(("mkv mp4 m4v avi mov wmv webm ts m2ts mts mpg mpeg vob flv 3gp ogv divx rmvb " +
    "srt ass ssa vtt sub idx sup smi " + "mp3 m4a m4b aac flac ogg opus wav wma alac " +
    "jpg jpeg png gif webp heic avif bmp tif tiff svg " + "nfo txt md pdf epub mobi azw3 cbz cbr doc docx odt rtf xls xlsx csv " +
    "zip rar 7z gz tar xz iso exe msi apk json xml html htm js css log ini cfg conf sh bat ps1 py go torrent part").split(" "));
  const realExt = n => { const d = n.lastIndexOf("."); const x = d > 0 ? n.slice(d + 1).toLowerCase() : ""; return KNOWN.has(x) ? n.slice(d) : ""; };
  const needsExt = e => !e.dir && !realExt(e.name);

  function shown(p){
    let list = p.entries;
    if (p.filter){ const f = p.filter.toLowerCase(); list = list.filter(e => e.name.toLowerCase().includes(f)); }
    const by = {name: (a, b) => natural(a.name, b.name), size: (a, b) => a.size - b.size || natural(a.name, b.name), mod: (a, b) => a.mod - b.mod || natural(a.name, b.name)}[p.sort];
    return list.slice().sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : by(a, b) * (p.desc ? -1 : 1)));
  }
  // what an action works on: the ticked items, else the one under the cursor
  function targets(p){
    const list = shown(p);
    const t = list.filter(e => p.sel.has(e.name));
    return t.length ? t : list[p.cur] ? [list[p.cur]] : [];
  }

  async function load(p, keepCur){
    const curName = keepCur ? shown(p)[p.cur]?.name : null;
    p.loading = true; p.err = "";
    if (!places.length){ p.entries = []; p.loading = false; return draw(); }
    if (!rootOf(p.root)) p.root = places[0].key;
    try { const j = await api("list", {root: p.root, path: p.path}); p.entries = j.entries || []; p.free = j.free || 0; p.ro = j.write === false; p.os = j.os || ""; }
    catch (e){
      // landed on a file (a double tap on a folder that holds a file of the same name): step back
      if (e.message === "notdir" && p.path){ p.path = p.path.includes("/") ? p.path.slice(0, p.path.lastIndexOf("/")) : ""; p.loading = false; return load(p, keepCur); }
      p.entries = []; p.err = e.message;
    }
    p.loading = false;
    if (!keepCur){ p.cur = 0; p.sel.clear(); }
    else if (curName){ const i = shown(p).findIndex(e => e.name === curName); if (i >= 0) p.cur = i; } // the same item stays picked when others come and go
    for (const n of [...p.sel]) if (!p.entries.some(e => e.name === n)) p.sel.delete(n);
    p.cur = Math.min(p.cur, Math.max(0, shown(p).length - 1));
    draw();
  }
  const reloadBoth = () => Promise.all(panes.map(p => load(p, true)));

  // at: {lib, path} shows that library folder on the left, and the library itself on the right
  function open(at){
    if (view) return;
    view = el("div", {id: "fmView", class: "glass", role: "dialog", "aria-label": "Server files"});
    document.body.append(view);
    document.addEventListener("keydown", keys, true);
    addEventListener("resize", draw);
    check().then(() => {
      const from = at?.lib && places.find(x => x.lib === at.lib);
      if (from){ for (const p of panes){ p.root = from.key; p.path = p.i ? "" : at.path || ""; p.sel.clear(); p.filter = ""; } active = 0; }
      else for (const p of panes) if (!rootOf(p.root)) p.root = places[0]?.key ?? 0;
      if (!from && places.length > 1 && panes[0].root === panes[1].root && !panes[1].path) panes[1].root = places[1].key;
      reloadBoth();
    });
    draw();
  }
  function close(){
    if (POP) return popClosed();
    view?.remove(); view = null; if (typeof Read !== "undefined") Read.filesChanged?.();
    document.removeEventListener("keydown", keys, true);
    removeEventListener("resize", draw);
  }

  let reveal = false; // bring the picked row into view on the next draw (arrow keys, going up a folder)
  function draw(){
    if (!view || editing) return;
    const top = el("div", {class: "fm-top"},
      el("b", {}, serverToo() ? "Server files" : "Library files"),
      twoUp() && !serverToo() ? el("span", {class: "note", style: "margin:0"}, "Open a folder on one side, and Move puts what's picked on the other side into it.") : null,
      twoUp() ? null : el("div", {class: "fm-sides"}, ...panes.map(p => el("button", {class: "btn" + (p.i === active ? " primary" : ""), onclick: () => { active = p.i; draw(); }}, p.i ? "Right ◨" : "◧ Left"))),
      el("span", {style: "flex:1"}), popBtn("files", close),
      undo ? el("button", {class: "btn", title: "Put the names back as they were", onclick: doUndo}, "↶ Undo rename") : null,
      admin && Server.on("serverFiles") ? el("button", {class: "btn", onclick: () => openAdmin("sfolders")}, "Folders…") : null,
      typeof BugReport !== "undefined" ? el("button", {class: "btn", title: "Report a bug (Ctrl+Shift+B)", onclick: () => BugReport.open()}, "🐞 Report a bug") : null,
      el("button", {class: "btn icon", "aria-label": "Close", onclick: close}, icon("x")));
    if (!places.length){
      view.replaceChildren(top, el("div", {class: "fm-empty"},
        el("p", {}, "There are no folders here yet. Admin › Books and music adds one."),
        el("button", {class: "btn primary", onclick: () => { close(); openAdmin("libs"); }}, "Books and music")));
      return;
    }
    /* the lists stay scrolled where they were after any change (a new folder, a rename, a copy...);
       only moving with the arrow keys brings the picked row into view */
    const was = {}; for (const l of view.querySelectorAll(".fm-list")) was[l.dataset.at] = l.scrollTop;
    const body = el("div", {class: "fm-panes" + (twoUp() ? " two" : "")}, ...panes.filter(p => twoUp() || p.i === active).map(paneEl));
    view.replaceChildren(top, body, bar());
    for (const l of view.querySelectorAll(".fm-list")) if (was[l.dataset.at] != null) l.scrollTop = was[l.dataset.at];
    if (reveal){ reveal = false; view.querySelector(".fm-row.cur")?.scrollIntoView({block: "nearest"}); }
  }

  function paneEl(p){
    const list = shown(p);
    const crumbs = [el("button", {class: "fm-crumb", onclick: () => go(p, "")}, rootOf(p.root)?.name || "?")];
    let acc = "";
    for (const part of p.path ? p.path.split("/") : []){ acc = join(acc, part); const to = acc; crumbs.push(el("span", {}, "/"), el("button", {class: "fm-crumb", onclick: () => go(p, to)}, part)); }
    const sortBtn = (k, label) => el("button", {class: "fm-sort" + (p.sort === k ? " on" : ""), onclick: () => { if (p.sort === k) p.desc = !p.desc; else { p.sort = k; p.desc = k !== "name"; } draw(); }}, label + (p.sort === k ? (p.desc ? " ↓" : " ↑") : ""));
    const rows = el("div", {class: "fm-list", tabindex: "-1", "data-at": `${p.i}|${p.root}|${p.path}`});
    if (p.path) rows.append(el("div", {class: "fm-row up", onclick: () => up(p)}, el("span", {class: "fm-ic"}, "↰"), el("span", {class: "fm-name"}, ".. (up)")));
    if (p.loading && !p.entries.length) rows.append(el("p", {class: "note fm-msg"}, "Loading…"));
    if (p.err) rows.append(el("p", {class: "err fm-msg"}, p.err));
    if (!p.loading && !p.err && !list.length) rows.append(el("p", {class: "note fm-msg"}, p.filter ? "Nothing matches." : "This folder is empty."));
    list.forEach((e, i) => {
      const on = p.sel.has(e.name);
      const row = el("div", {class: "fm-row" + (on ? " sel" : "") + (i === p.cur && p.i === active ? " cur" : "") + (e.dir ? " dir" : ""), "data-name": e.name},
        el("button", {class: "fm-tick", "aria-label": (on ? "Untick " : "Tick ") + e.name, onclick: ev => { ev.stopPropagation(); active = p.i; p.cur = i; toggle(p, e.name); }}, on ? "☑" : "☐"),
        el("span", {class: "fm-ic"}, e.dir ? "📁" : fileIcon(e.name)),
        el("span", {class: "fm-name", title: e.name}, e.name + (e.link ? " ↗" : "")),
        el("span", {class: "fm-size"}, e.dir ? "" : fmtSize(e.size)),
        el("span", {class: "fm-date"}, fmtDate(e.mod)),
        !full(p) ? null : el("button", {class: "fm-ren", title: "Rename (F2)", "aria-label": "Rename " + e.name, onclick: ev => { ev.stopPropagation(); active = p.i; p.cur = i; renameInline(p, i); }}, "✎"),
        el("button", {class: "fm-more", "aria-label": "More for " + e.name, onclick: ev => { ev.stopPropagation(); active = p.i; p.cur = i; menu(p, e); }}, "⋯"));
      row.onclick = () => {
        if (Date.now() - (p.wentAt || 0) < 500) return; // the second half of a double tap that opened this folder
        const was = active === p.i && p.cur === i; active = p.i; p.cur = i;
        if (e.dir) return go(p, join(p.path, e.name));
        if (p.sel.size) return toggle(p, e.name);
        if (was && !Device.app) return renameInline(p, i); // click a file twice (slowly) to rename it, as on Windows
        draw();
      };
      row.oncontextmenu = ev => { ev.preventDefault(); active = p.i; p.cur = i; menu(p, e); };
      let t; row.addEventListener("touchstart", () => { t = setTimeout(() => { t = null; active = p.i; p.cur = i; toggle(p, e.name); navigator.vibrate?.(15); }, 500); }, {passive: true});
      row.addEventListener("touchend", ev => { if (t) clearTimeout(t); else if (t === null){ ev.preventDefault(); t = undefined; } });
      row.addEventListener("touchmove", () => t && clearTimeout(t), {passive: true});
      rows.append(row);
    });
    const filter = el("input", {class: "field fm-filter", placeholder: "Filter…", value: p.filter, oninput: e => { p.filter = e.target.value; p.cur = 0; const pos = e.target.selectionStart; draw(); const f = view.querySelectorAll(".fm-filter")[twoUp() ? p.i : 0]; f?.focus(); f?.setSelectionRange(pos, pos); }});
    const nfiles = p.entries.filter(e => !e.dir).length, ndirs = p.entries.length - nfiles;
    const selSize = [...p.sel].reduce((s, n) => s + (p.entries.find(e => e.name === n)?.size || 0), 0);
    return el("section", {class: "fm-pane" + (p.i === active ? " active" : ""), onclick: () => { if (active !== p.i){ active = p.i; draw(); } }},
      el("div", {class: "fm-head"},
        el("select", {class: "field fm-root", "aria-label": "Folder", onchange: ev => { p.root = +ev.target.value; p.path = ""; load(p); }}, ...places.map(r => el("option", {value: r.key, selected: r.key === p.root}, r.name + (r.write ? "" : " (read only)")))),
        el("button", {class: "btn icon", title: "Up", "aria-label": "Up a folder", disabled: !p.path, onclick: () => up(p)}, "↑"),
        el("button", {class: "btn icon", title: "Refresh", "aria-label": "Refresh", onclick: () => load(p, true)}, "↻")),
      el("div", {class: "fm-crumbs"}, ...crumbs),
      el("div", {class: "fm-cols"}, el("span", {class: "fm-tick"}), sortBtn("name", "Name"), sortBtn("size", "Size"), sortBtn("mod", "Changed"), filter),
      rows,
      p.ro ? roBar(p) : null,
      el("div", {class: "fm-foot"}, p.sel.size ? `${p.sel.size} selected${selSize ? " · " + fmtSize(selSize) : ""}` : `${ndirs} folder${ndirs === 1 ? "" : "s"}, ${nfiles} file${nfiles === 1 ? "" : "s"}`, p.free ? ` · ${fmtSize(p.free)} free` : ""));
  }
  /* read only here: say why, and how to fix it once on the server */
  function roBar(p){
    const root = rootOf(p.root)?.path || "";
    if (p.os !== "linux") return el("div", {class: "fm-ro"}, "🔒 Read only: the server's account isn't allowed to change files here. On Windows, start the server with “Run at startup” (it then runs as the SYSTEM account), or give its account write access to this folder.");
    const cmd = `sudo planetx --allow-write "${root}"`;
    return el("div", {class: "fm-ro"}, "🔒 Read only: the server isn't allowed to change files here yet. Run this once in a terminal on the server (or in Terminal), then press ↻:",
      el("code", {}, cmd),
      el("button", {class: "btn small", onclick: async () => { try { await navigator.clipboard.writeText(cmd); toast("Copied."); } catch { toast(cmd, 9000); } }}, "Copy"));
  }
  function fileIcon(n){
    const x = n.split(".").pop().toLowerCase();
    return /^(mkv|mp4|avi|mov|m4v|webm|ts|wmv)$/.test(x) ? "🎞" : /^(mp3|flac|m4a|ogg|opus|wav|aac)$/.test(x) ? "🎵" : /^(jpe?g|png|gif|webp|heic|bmp)$/.test(x) ? "🖼" : /^(srt|ass|vtt|sub|txt|nfo|md)$/.test(x) ? "📝" : /^(cbz|cbr|cb7|epub|pdf|mobi)$/.test(x) ? "📖" : /^(zip|7z|rar|tar|gz)$/.test(x) ? "🗜" : "📄";
  }
  function toggle(p, name){ p.sel.has(name) ? p.sel.delete(name) : p.sel.add(name); draw(); }
  // a quick double tap or double click opens a folder once, not the folder and then whatever is under the finger
  function go(p, path){ const now = Date.now(); if (now - (p.wentAt || 0) < 500) return; p.wentAt = now; p.path = path; p.filter = ""; load(p); }
  function up(p){ if (!p.path) return; const was = p.path.split("/").pop(); p.path = p.path.includes("/") ? p.path.slice(0, p.path.lastIndexOf("/")) : ""; p.filter = ""; load(p).then(() => { const i = shown(p).findIndex(e => e.name === was); if (i >= 0){ p.cur = i; reveal = true; draw(); } }); }

  function bar(){
    const p = panes[active], o = other(p), t = targets(p), there = (rootOf(o.root)?.name || "") + (o.path ? "/" + o.path : "");
    const b = (label, fn, opts = {}) => el("button", {class: "btn" + (opts.cls ? " " + opts.cls : ""), title: opts.title || "", disabled: !!opts.off, onclick: fn}, label);
    return el("div", {class: "fm-bar"},
      full(p) ? b("✎ Rename", () => renameInline(p, p.cur), {title: "F2", off: !t.length}) : null,
      full(p) ? b("✎✎ Batch rename", () => batchRename(p), {title: "Rename many at once, with a preview"}) : null,
      !full(p) ? null : b("🩹 Fix extensions", () => fixExts(p), p.entries.some(needsExt)
        ? {cls: "warn", title: "Some files here have lost the .mkv / .mp4 / .srt on the end. This finds what they are and puts it back."}
        : {title: "Puts back a lost .mkv / .mp4 / .srt ending. Nothing here needs it right now."}),
      full(p) ? b("⧉ Copy →", () => copyMove(p, "copy"), {title: "F5 · to " + there, off: !t.length}) : null,
      b("➜ Move →", () => copyMove(p, "move"), {title: "F6 · to " + there, off: !t.length}),
      b("+ Folder", () => mkdir(p), {title: "F7"}),
      full(p) ? b("⇪ Upload", () => upload(p)) : null,
      b("⇩ Download", () => download(p), {off: !t.some(e => !e.dir)}),
      b(p.sel.size ? "Select none" : "Select all", () => { if (p.sel.size) p.sel.clear(); else for (const e of shown(p)) p.sel.add(e.name); draw(); }),
      full(p) ? b("🗑 Delete", () => del(p), {cls: "danger", title: "F8", off: !t.length}) : null,
      twoUp() ? null : el("span", {class: "note", style: "flex-basis:100%;margin:2px 0 0"}, (full(p) ? "Copy and Move go" : "Move goes") + " to the other side: " + there));
  }

  /* ---- renaming */
  // "Movie.mkv" → ["Movie", ".mkv"]. Only a short run of letters and digits counts, so "Dr. Strange" has none
  function splitExt(n, dir){ const m = dir ? null : /^(.+?)(\.[A-Za-z0-9]{1,5})$/.exec(n); return m ? [m[1], m[2]] : [n, ""]; }
  function renameInline(p, i){ if (!full(p)) return onlyAdmins();
    const list = shown(p), e = list[i]; if (!e) return;
    active = p.i; p.cur = i; editing = false; draw();
    const row = [...view.querySelectorAll(".fm-pane.active .fm-row")].find(r => r.dataset.name === e.name); if (!row) return;
    const name = row.querySelector(".fm-name");
    const inp = el("input", {class: "field fm-edit", value: e.name, spellcheck: "false", "aria-label": "New name for " + e.name});
    // buttons for the phone, where there's no Tab key: save, or save and go on to rename the next one
    const btn = (label, title, move) => { const b = el("button", {class: "fm-ren", title, "aria-label": title}, label); b.addEventListener("pointerdown", ev => ev.preventDefault()); b.addEventListener("click", ev => { ev.stopPropagation(); finish(move); }); return b; };
    name.replaceWith(inp); editing = true;
    row.querySelector(".fm-ren")?.replaceWith(btn("✓", "Save the name", 0));
    row.querySelector(".fm-more")?.replaceWith(btn("↓", "Save, then rename the next one", 1));
    row.querySelector(".fm-date")?.remove(); row.querySelector(".fm-size")?.remove();
    inp.focus(); inp.setSelectionRange(0, splitExt(e.name, e.dir)[0].length);
    let done = false;
    const finish = async (move) => {
      if (done) return; done = true;
      let v = inp.value.trim();
      // the extension was deleted by mistake (without it, videos won't play): put it back
      const oldExt = splitExt(e.name, e.dir)[1];
      if (v && oldExt && !splitExt(v, e.dir)[1]) v += oldExt;
      if (v && v !== e.name){
        if (badChars.test(v)){ toast("A name can't have / or \\ in it."); editing = false; return draw(); }
        try {
          await op({action: "rename", root: p.root, path: p.path, names: [e.name], name: v});
          undo = {root: p.root, path: p.path, pairs: [[v, e.name]]};
          if (p.sel.delete(e.name)) p.sel.add(v); e.name = v;
        } catch (err){ toast(err.status === 409 ? err.message : "Couldn't rename it: " + err.message, 6000); editing = false; draw(); return; }
      }
      editing = false;
      if (move){ const n = i + move; if (n >= 0 && n < list.length) return renameInline(p, n); }
      draw();
    };
    inp.addEventListener("keydown", ev => {
      ev.stopPropagation();
      if (ev.key === "Enter"){ ev.preventDefault(); finish(0); }
      else if (ev.key === "Escape"){ ev.preventDefault(); done = true; editing = false; draw(); }
      else if (ev.key === "Tab" || ev.key === "ArrowDown" || ev.key === "ArrowUp"){ ev.preventDefault(); finish(ev.key === "ArrowUp" || (ev.key === "Tab" && ev.shiftKey) ? -1 : 1); }
    });
    inp.addEventListener("blur", () => setTimeout(() => finish(0), 0));
    inp.addEventListener("click", ev => ev.stopPropagation());
  }
  async function doUndo(){
    const u = undo; if (!u) return;
    try { await op({action: "renames", root: u.root, path: u.path, pairs: u.pairs}); undo = null; toast("Names put back."); }
    catch (e){ toast("Couldn't undo: " + e.message, 6000); }
    reloadBoth();
  }

  /* Batch rename: a pattern for the new names, find and replace, tidying, with a live preview */
  function batchRename(p){ if (!full(p)) return onlyAdmins();
    // everything in the folder is listed; the ticked ones (or all, if none are) start selected
    const all = shown(p);
    if (!all.length) return toast("There's nothing here to rename.");
    const pick = new Set(all.some(e => p.sel.has(e.name)) ? all.filter(e => p.sel.has(e.name)).map(e => e.name) : all.map(e => e.name));
    const folder = p.path ? p.path.split("/").pop() : (rootOf(p.root)?.name || "");
    const st = {pattern: "{name}", find: "", repl: "", regex: false, caseIns: true, tidy: false, kase: "", start: 1};
    modal("Batch rename", body => {
      const field = (k, attrs = {}) => { const i = el("input", {class: "field", value: st[k], spellcheck: "false", ...attrs}); i.addEventListener("input", () => { st[k] = attrs.type === "number" ? +i.value || 0 : i.value; preview(); }); return i; };
      const tick = (k, label) => { const c = el("input", {type: "checkbox", checked: st[k]}); c.onchange = () => { st[k] = c.checked; preview(); }; return el("label", {class: "chk"}, c, el("span", {}, label)); };
      const pat = field("pattern", {"aria-label": "New name pattern"});
      const presets = [
        ["Show S01E01", "{show} S{s:2}E{e:2}"],
        ["Show - S01E01 - Title", "{show} - S{s:2}E{e:2} - {title}"],
        ["Folder name + S01E01", "{folder} S{s:2}E{e:2}"],
        ["Number them", "{n:2} {name}"],
        ["Keep the name", "{name}"],
      ];
      const kase = el("select", {class: "field", style: "width:auto", onchange: e => { st.kase = e.target.value; preview(); }},
        ...[["", "Leave letters as they are"], ["title", "Title Case"], ["lower", "lower case"], ["upper", "UPPER CASE"]].map(([v, n]) => el("option", {value: v}, n)));
      const prev = el("div", {class: "fm-preview"});
      const selBar = el("div", {class: "fm-presets", style: "align-items:center"});
      const go = el("button", {class: "btn primary"}, "Rename");
      const err = el("p", {class: "err", style: "margin:6px 0 0"});
      body.append(
        el("label", {class: "lab"}, "New name"), pat,
        el("div", {class: "fm-presets"}, ...presets.map(([n, v]) => el("button", {class: "btn", onclick: () => { pat.value = st.pattern = v; preview(); }}, n))),
        el("p", {class: "note", style: "margin:4px 0 10px"}, "{name} the old name · {show} {s} {e} {title} the show, season, episode and title found in the name · {folder} this folder's name · {n} counts up from Start. Add :2 for two digits, like {e:2} for 03. Type the show's own name in place of {show} if it isn't in the file names."),
        el("div", {class: "setrow", style: "gap:10px;flex-wrap:wrap;justify-content:flex-start"},
          el("label", {class: "lab", style: "margin:0"}, "Find"), field("find", {style: "flex:1 1 140px", placeholder: "e.g. ."}),
          el("label", {class: "lab", style: "margin:0"}, "Replace with"), field("repl", {style: "flex:1 1 140px", placeholder: "e.g. a space"})),
        el("div", {class: "setrow", style: "gap:14px;flex-wrap:wrap;justify-content:flex-start"},
          tick("caseIns", "Find ignores capitals"), tick("regex", "Find is a pattern (regex)"),
          tick("tidy", "Tidy up: dots and underscores to spaces, drop tags like 1080p WEB-DL x264")),
        el("div", {class: "setrow", style: "gap:10px;flex-wrap:wrap;justify-content:flex-start"}, kase,
          el("label", {class: "lab", style: "margin:0"}, "Start {n} at"), field("start", {type: "number", style: "width:80px"})),
        selBar, prev, err,
        el("div", {class: "setrow", style: "justify-content:flex-end;margin-top:10px"},
          el("button", {class: "btn" + (all.some(needsExt) ? " warn" : ""), style: "margin-right:auto", title: "Put back missing extensions (.mkv, .mp4, .srt…) by looking inside the files", onclick: () => { closeModal(); fixExts(p); }}, "🩹 Fix extensions" + (all.some(needsExt) ? ` (${all.filter(needsExt).length} missing)` : "")),
          el("button", {class: "btn", onclick: closeModal}, "Cancel"), go));
      let pairs = [];
      function preview(){
        err.textContent = "";
        let rx = null;
        if (st.find && st.regex){ try { rx = new RegExp(st.find, "g" + (st.caseIns ? "i" : "")); } catch { err.textContent = "That Find pattern isn't a working regex."; } }
        const list = all.filter(e => pick.has(e.name));
        const rows = [], seen = new Map(), names = new Set(list.map(e => e.name.toLowerCase()));
        const others = new Set(p.entries.filter(e => !names.has(e.name.toLowerCase())).map(e => e.name.toLowerCase()));
        let bad = 0;
        list.forEach((e, i) => {
          const [base, ext] = splitExt(e.name, e.dir);
          const nn = niceName(base + ".x");
          let miss = false;
          let out = st.pattern.replace(/\{(name|n|s|e|show|title|folder|ext)(?::(\d))?\}/g, (m, k, pad) => {
            let v = {name: base, n: st.start + i, s: nn.season, e: nn.ep, show: nn.show, title: nn.title, folder, ext: ext.slice(1)}[k];
            if ((k === "s" || k === "e") && v == null){ miss = true; v = ""; }
            v = String(v ?? "");
            return pad && v ? v.padStart(+pad, "0") : v;
          });
          if (st.find){
            if (rx) out = out.replace(rx, st.repl);
            else if (!st.regex) out = out.replace(new RegExp(st.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g" + (st.caseIns ? "i" : "")), () => st.repl);
          }
          if (st.tidy) out = out.replace(/[._]+/g, " ").replace(JUNK, "");
          out = out.replace(/\s{2,}/g, " ").replace(/^[\s\-–]+|[\s\-–]+$/g, "").trim();
          if (st.kase === "lower") out = out.toLowerCase();
          else if (st.kase === "upper") out = out.toUpperCase();
          else if (st.kase === "title") out = out.toLowerCase().replace(/(^|[\s\-(\[])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\bs(\d+)e(\d+)\b/gi, (m, a, b) => `S${a}E${b}`);
          out += ext; // extensions always stay: without them videos won't play
          let why = "";
          if (miss) { why = "no season or episode number found"; out = e.name; }
          else if (!out || out === ext) why = "the name would be empty";
          else if (badChars.test(out)) why = "has / or \\ in it";
          else if (seen.has(out.toLowerCase())) why = "same as another new name";
          else if (others.has(out.toLowerCase())) why = "something else here already has that name";
          seen.set(out.toLowerCase(), true);
          const bad1 = why && !miss; if (bad1) bad++;
          rows.push({e, out, why, bad: bad1, same: out === e.name});
        });
        pairs = rows.filter(r => !r.bad && !r.same).map(r => [r.e.name, r.out]);
        const byName = new Map(rows.map(r => [r.e.name, r]));
        const box = e => { const c = el("input", {type: "checkbox", checked: pick.has(e.name), "aria-label": "Rename " + e.name}); c.onchange = () => { c.checked ? pick.add(e.name) : pick.delete(e.name); preview(); }; return c; };
        const selBtn = (label, fn) => el("button", {class: "btn", onclick: () => { fn(); preview(); }}, label);
        selBar.replaceChildren(el("span", {class: "note"}, `${pick.size} of ${all.length} selected`),
          selBtn("Select all", () => all.forEach(e => pick.add(e.name))),
          selBtn("Select none", () => pick.clear()),
          selBtn("Files only", () => { pick.clear(); all.forEach(e => !e.dir && pick.add(e.name)); }),
          selBtn("Videos only", () => { pick.clear(); all.forEach(e => /\.(mkv|mp4|avi|mov|m4v|webm|ts|wmv)$/i.test(e.name) && pick.add(e.name)); }),
          selBtn("Subtitles only", () => { pick.clear(); all.forEach(e => /\.(srt|ass|vtt|sub|ssa)$/i.test(e.name) && pick.add(e.name)); }));
        prev.replaceChildren(el("div", {class: "fm-prow head"}, el("span", {}), el("span", {}, "Now"), el("span", {}, "Becomes")),
          ...all.map(e => { const r = byName.get(e.name);
            return el("label", {class: "fm-prow" + (!r ? " off" : r.bad ? " bad" : r.same ? " same" : "")}, box(e), el("span", {title: e.name}, e.name),
              r ? el("span", {title: r.out}, r.same && !r.why ? "(no change)" : r.out, r.why ? el("em", {}, " · " + r.why) : null) : el("span", {}, "(left as it is)")); }));
        go.disabled = !!bad || !pairs.length || !!err.textContent;
        go.textContent = bad ? `Fix the ${bad} in red first` : `Rename ${pairs.length}`;
      }
      go.onclick = async () => {
        const fin = busy(go, "Renaming…");
        try {
          await op({action: "renames", root: p.root, path: p.path, pairs});
          undo = {root: p.root, path: p.path, pairs: pairs.map(([a, b]) => [b, a])};
          closeModal(); toast(`Renamed ${pairs.length}. Undo rename puts them back.`, 6000);
          p.sel.clear(); load(p, true);
        } catch (e){ err.textContent = e.message; fin(); }
      };
      preview(); setTimeout(() => { pat.focus(); pat.select(); }, 30);
    }, {wide: true});
  }

  /* Fix missing extensions: the server reads the start of each file to see what it really is */
  async function fixExts(p){ if (!full(p)) return onlyAdmins();
    const cands = shown(p).filter(needsExt);
    if (!cands.length) return toast("Nothing to fix: every file in this folder already has its ending (.mkv, .srt…).", 5000);
    modal("Fix missing extensions", async body => {
      body.append(el("p", {class: "note"}, `Looking inside ${cands.length} file${cands.length > 1 ? "s" : ""}…`));
      let exts = {}, why = {};
      try { const j = await op({action: "sniff", root: p.root, path: p.path, names: cands.map(e => e.name)}, 120000); exts = j.exts || {}; why = j.why || {}; }
      catch (e){ body.replaceChildren(el("p", {class: "err"}, e.status === 400 || e.status === 404 ? "This needs the new server version." : e.message)); return; }
      const opts = [".mkv", ".mp4", ".avi", ".m4v", ".mov", ".wmv", ".webm", ".ts", ".srt", ".ass", ".ssa", ".vtt", ".sub", ".idx", ".mp3", ".m4a", ".flac", ".jpg", ".png", ".nfo", ".txt", ".pdf", ".epub", ".zip"];
      // when a file can't be told, suggest what the other files here use (a big file next to .mp4s is
      // most likely an .mp4 too; a small one next to .srt files most likely a subtitle)
      const VID = /^\.(mkv|mp4|m4v|avi|mov|wmv|webm|ts|m2ts|mpg|mpeg|flv|rmvb|divx)$/i, SUB = /^\.(srt|ass|ssa|vtt|sub)$/i;
      const most = re => { const c = {}; for (const x of p.entries) { const k = !x.dir && realExt(x.name).toLowerCase(); if (k && re.test(k)) c[k] = (c[k] || 0) + 1; } return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || ""; };
      const guessFor = e => why[e.name] ? "" : e.size > 20e6 ? most(VID) : e.size < 2e6 ? most(SUB) : "";
      const rows = cands.map(e => { const g = exts[e.name] ? "" : guessFor(e); return {e, ext: exts[e.name] || g, guess: !!g, on: !!exts[e.name]}; });
      const go = el("button", {class: "btn primary"}, "Put them back");
      const err = el("p", {class: "err", style: "margin:6px 0 0"});
      const list = el("div", {class: "fm-preview"});
      const count = () => { const n = rows.filter(r => r.on && r.ext).length; go.disabled = !n; go.textContent = n ? `Put back ${n}` : "Nothing picked"; };
      const unknown = rows.filter(r => !r.ext || r.guess).length;
      list.append(el("div", {class: "fm-prow head"}, el("span", {}), el("span", {}, "File"), el("span", {}, "Ending")),
        ...rows.map(r => {
          const c = el("input", {type: "checkbox", checked: r.on, "aria-label": "Fix " + r.e.name}); c.onchange = () => { r.on = c.checked; count(); };
          const sel = el("select", {class: "field", style: "width:auto;padding:4px 8px"},
            el("option", {value: ""}, "can't tell, pick one"), ...[...new Set([r.ext, ...opts].filter(Boolean))].map(x => el("option", {value: x, selected: x === r.ext}, x)));
          sel.onchange = () => { r.ext = sel.value; r.guess = false; r.on = c.checked = !!r.ext; count(); };
          const note = why[r.e.name] ? el("em", {class: "err", style: "display:block;font-size:12px;white-space:normal"}, "Couldn't tell: " + why[r.e.name] + ".")
            : r.guess ? el("em", {class: "note", style: "display:block;font-size:12px;white-space:normal"}, `Couldn't tell from inside. A guess from the other files here; tick it to use ${r.ext}.`)
            : !r.ext ? el("em", {class: "note", style: "display:block;font-size:12px;white-space:normal"}, "Couldn't tell from inside.") : null;
          return el("label", {class: "fm-prow" + (r.ext && !r.guess ? "" : " off")}, c, el("span", {title: r.e.name}, r.e.name, note), el("span", {}, sel));
        }));
      body.replaceChildren(
        el("p", {class: "note"}, "These files have lost their ending (.mkv, .mp4, .srt…), so players don't know what they are. Planet X looked inside each one; check the endings and press Put them back." + (unknown ? ` ${unknown} couldn't be worked out: pick one, or leave ${unknown > 1 ? "them" : "it"} unticked. If a file starts with blank space it may not have finished copying; playing it will tell.` : "")),
        list, err,
        el("div", {class: "setrow", style: "justify-content:flex-end;margin-top:10px"}, el("button", {class: "btn", onclick: closeModal}, "Cancel"), go));
      count();
      go.onclick = async () => {
        const names = new Set(p.entries.map(x => x.name.toLowerCase()));
        const pairs = rows.filter(r => r.on && r.ext).map(r => [r.e.name, r.e.name + r.ext]);
        const clash = pairs.find(([, n]) => names.has(n.toLowerCase()));
        if (clash) return err.textContent = `Something called "${clash[1]}" is already here. Untick that one or rename it first.`;
        const fin = busy(go, "Fixing…");
        try {
          await op({action: "renames", root: p.root, path: p.path, pairs});
          undo = {root: p.root, path: p.path, pairs: pairs.map(([a, b]) => [b, a])};
          closeModal(); toast(`Fixed ${pairs.length}. Undo rename takes it back.`, 6000);
          reloadBoth();
        } catch (e){ err.textContent = e.message; fin(); }
      };
    }, {wide: true});
  }

  /* ---- the other actions */
  async function copyMove(p, what){ if (what !== "move" && !(full(p) && full(other(p)))) return onlyAdmins();
    const o = other(p), t = targets(p); if (!t.length) return;
    if (o.root === p.root && o.path === p.path) return toast("Both sides show the same folder. Open the folder to " + what + " to on the other side first.", 6000);
    const there = (rootOf(o.root)?.name || "") + (o.path ? "/" + o.path : "");
    const what1 = t.length === 1 ? `"${t[0].name}"` : `${t.length} items`;
    if (!await ask(`${what === "copy" ? "Copy" : "Move"} ${what1} to ${there}?`, what === "copy" ? "Copy" : "Move", "Cancel", what === "copy" ? "Copy" : "Move")) return;
    const send = replace => op({action: what, root: p.root, path: p.path, names: t.map(e => e.name), to: o.root, toPath: o.path, replace});
    showProgress((what === "copy" ? "Copying " : "Moving ") + what1 + "…", 0);
    try { await send(false); }
    catch (e){
      if (e.status === 409 && e.message.startsWith("exists:")){
        showProgress("", -1);
        if (!await ask(`"${e.message.slice(7)}" is already in ${there}. Replace what's there with these?`, "Replace", "Cancel")) return reloadBoth();
        showProgress((what === "copy" ? "Copying " : "Moving ") + what1 + "…", 0);
        try { await send(true); } catch (e2){ showProgress("", -1); toast(e2.message, 7000); return reloadBoth(); }
      } else { showProgress("", -1); toast(e.message, 7000); return reloadBoth(); }
    }
    showProgress("", -1); toast(what === "copy" ? "Copied." : "Moved."); p.sel.clear(); reloadBoth();
  }
  async function mkdir(p){
    const n = await askText("New folder", "", "Folder name"); if (!n) return;
    try { await op({action: "mkdir", root: p.root, path: p.path, name: n}); } catch (e){ toast(e.message, 6000); }
    await reloadBoth();
  }
  async function del(p){ if (!full(p)) return onlyAdmins();
    const t = targets(p); if (!t.length) return;
    const dirs = t.filter(e => e.dir).length;
    const what = t.length === 1 ? `"${t[0].name}"${dirs ? " and everything inside it" : ""}` : `these ${t.length} items${dirs ? " (folders with everything inside them)" : ""}`;
    if (!await ask(`Delete ${what} from the server? This can't be undone.`, "Delete", "Keep", "Delete")) return;
    try { await op({action: "delete", root: p.root, path: p.path, names: t.map(e => e.name)}); toast("Deleted."); } catch (e){ toast(e.message, 6000); }
    p.sel.clear(); reloadBoth();
  }
  function upload(p){ if (!full(p)) return onlyAdmins();
    const inp = el("input", {type: "file", multiple: true, style: "display:none"});
    inp.onchange = async () => {
      const files = [...inp.files]; inp.remove(); if (!files.length) return;
      const send = async (list, replace) => {
        const clash = [], bad = []; let ok = 0;
        for (let i = 0; i < list.length; i++){
          const f = list[i], tag = list.length > 1 ? `${i + 1} of ${list.length}: ` : "";
          const why = await MediaHub.sendFile(f, url("put", {root: p.root, path: p.path, name: f.name, size: f.size, mod: f.lastModified || 0, ...(replace ? {replace: 1} : {})}), pc => showProgress(`Uploading ${tag}${f.name}`, pc)).catch(() => "the connection dropped");
          if (!why) ok++; else if (why === "exists") clash.push(f); else bad.push(f.name + " (" + why + ")");
        }
        showProgress("", -1);
        return {ok, clash, bad};
      };
      let r = await send(files, false), ok = r.ok;
      if (r.clash.length && await ask(`${r.clash.length === 1 ? `"${r.clash[0].name}" is` : r.clash.length + " of these are"} already there. Replace ${r.clash.length === 1 ? "it" : "them"}?`, "Replace", "Skip")){
        const r2 = await send(r.clash, true); ok += r2.ok; r.bad.push(...r2.bad);
      }
      toast(r.bad.length ? `Uploaded ${ok}. Didn't go: ${r.bad.slice(0, 2).join(", ")}${r.bad.length > 2 ? "…" : ""}` : `Uploaded ${ok} ${ok === 1 ? "file" : "files"}.`, 6000);
      load(p, true);
    };
    document.body.append(inp); inp.click();
  }
  function download(p){
    const t = targets(p).filter(e => !e.dir); if (!t.length) return toast("Pick files (folders can't be downloaded in one go).");
    for (const e of t){
      const u = url("get", {root: p.root, path: join(p.path, e.name)});
      if (window.PlanetXAndroid?.downloadUrl){ try { PlanetXAndroid.downloadUrl(u, e.name); } catch { toast("Couldn't start that download."); } continue; }
      const a = el("a", {href: u, download: e.name}); document.body.append(a); a.click(); a.remove();
    }
    toast(t.length === 1 ? `Downloading ${t[0].name}…` : `Downloading ${t.length} files…`);
  }
  function menu(p, e){
    const full = join(p.path, e.name), i = shown(p).indexOf(e);
    modal(e.name, body => {
      const b = (label, fn, cls = "") => el("button", {class: "btn " + cls, style: "justify-content:flex-start", onclick: () => { closeModal(); fn(); }}, label);
      body.append(el("p", {class: "note", style: "margin:0 0 10px;word-break:break-all"}, `${rootOf(p.root)?.path || ""}/${full}${e.dir ? "" : " · " + fmtSize(e.size)} · changed ${fmtDate(e.mod)} · ${e.mode}`),
        el("div", {class: "fm-menu"},
          e.dir ? b("📂 Open", () => go(p, full)) : null,
          full(p) ? b("✎ Rename", () => renameInline(p, i)) : null,
          b(p.sel.has(e.name) ? "☐ Untick" : "☑ Tick", () => toggle(p, e.name)),
          full(p) ? b("⧉ Copy to the other side", () => { p.sel.clear(); p.cur = i; copyMove(p, "copy"); }) : null,
          b("➜ Move to the other side", () => { p.sel.clear(); p.cur = i; copyMove(p, "move"); }),
          e.dir ? null : b("⇩ Download", () => { p.sel.clear(); p.cur = i; download(p); }),
          !e.dir && /\.(jpe?g|png|webp)$/i.test(e.name) ? b("🖼 Make it the cover…", () => makeCover(p, e)) : null,
          b("📋 Copy the name", () => navigator.clipboard?.writeText(e.name).then(() => toast("Copied."), () => toast(e.name, 6000))),
          full(p) ? b("🗑 Delete", () => { p.sel.clear(); p.cur = i; del(p); }, "danger") : null));
    });
  }

  /* A picture already on the server becomes the cover Watch shows: for the folder it's in (copied
     to poster.jpg) or for one video beside it (copied to "<video name>-poster.jpg"). The picture stays. */
  function makeCover(p, e){
    const vids = p.entries.filter(x => !x.dir && /\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|ogv|3gp|rmvb)$/i.test(x.name)).sort((a, b) => natural(a.name, b.name));
    const set = async name => {
      try {
        await op({action: "cover", root: p.root, path: p.path, names: [e.name], name});
        toast(name ? `Now the cover for ${name}.` : "Now this folder's cover. Folders and episodes inside it use it too, unless they have their own.", 6000);
        load(p, true);
      } catch (x){ toast(x.message || String(x), 7000); }
    };
    if (!vids.length) return set("");
    modal("Make it the cover", body => {
      const b = (label, fn) => el("button", {class: "btn", style: "justify-content:flex-start;text-align:left", onclick: () => { closeModal(); fn(); }}, label);
      body.append(el("p", {class: "note", style: "margin-top:0"}, `Use ${e.name} as the cover for…`),
        el("div", {class: "fm-menu"}, b("📁 This whole folder (and the episodes in it)", () => set("")), ...vids.map(v => b("🎬 " + v.name, () => set(v.name)))));
    });
  }

  /* keys on the PC */
  function keys(ev){
    if (!view || editing || $("#overlay").firstChild) return;
    const tag = ev.target.tagName;
    if ((tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") && !/^F\d$/.test(ev.key) && ev.key !== "Escape") return;
    const p = panes[active], n = shown(p).length, e = shown(p)[p.cur];
    const k = ev.key, stop = () => { ev.preventDefault(); ev.stopPropagation(); };
    if (k === "Escape"){ stop(); if (p.sel.size){ p.sel.clear(); draw(); } else close(); }
    else if (k === "ArrowDown"){ stop(); reveal = true; p.cur = Math.min(n - 1, p.cur + 1); draw(); }
    else if (k === "ArrowUp"){ stop(); reveal = true; p.cur = Math.max(0, p.cur - 1); draw(); }
    else if (k === "Home"){ stop(); reveal = true; p.cur = 0; draw(); }
    else if (k === "End"){ stop(); reveal = true; p.cur = Math.max(0, n - 1); draw(); }
    else if (k === "Enter" && e){ stop(); if (e.dir) go(p, join(p.path, e.name)); else renameInline(p, p.cur); }
    else if (k === "Backspace"){ stop(); up(p); }
    else if (k === " " && e){ stop(); toggle(p, e.name); p.cur = Math.min(n - 1, p.cur + 1); reveal = true; draw(); }
    else if (k === "Insert" && e){ stop(); toggle(p, e.name); p.cur = Math.min(n - 1, p.cur + 1); reveal = true; draw(); }
    else if (k === "Tab"){ stop(); active = 1 - active; draw(); }
    else if (k === "F2"){ stop(); renameInline(p, p.cur); }
    else if (k === "F5"){ stop(); copyMove(p, "copy"); }
    else if (k === "F6"){ stop(); copyMove(p, "move"); }
    else if (k === "F7"){ stop(); mkdir(p); }
    else if (k === "F8" || k === "Delete"){ stop(); del(p); }
    else if ((ev.ctrlKey || ev.metaKey) && k.toLowerCase() === "a"){ stop(); for (const x of shown(p)) p.sel.add(x.name); draw(); }
    else if ((ev.ctrlKey || ev.metaKey) && k.toLowerCase() === "r"){ stop(); load(p, true); }
  }

  /* Admin › Folders: which server folders can be managed here */
  async function adminFolders(sec){
    const post = async b => { try { const j = await api("roots", {}, b); roots = j.roots || []; return true; } catch (e){ toast(e.message, 7000); return false; } };
    let j; try { j = await api("roots"); } catch (e){ sec.replaceChildren(el("p", {class: "err"}, e.message)); return; }
    roots = j.roots || [];
    const name = el("input", {class: "field", placeholder: "name to show (e.g. Movies)", maxlength: 40, style: "flex:1 1 140px"});
    const path = el("input", {class: "field", placeholder: "full path, like /srv/media or D:\\Media", spellcheck: "false", style: "flex:2 1 220px"});
    const add = el("button", {class: "btn primary", onclick: async () => { if (!path.value.trim()) return toast("Type the folder's full path on the server."); if (await post({action: "add", name: name.value, path: path.value})){ toast("Added."); adminFolders(sec); check(); } }}, "+ Add");
    sec.replaceChildren(
      el("p", {class: "note"}, "The server folders that can be managed in Server files (the folder button at the top). The server's admins can browse, rename, move, copy, upload, download and delete inside these, and nowhere else."),
      el("div", {class: "setrow", style: "gap:8px;flex-wrap:wrap"}, name, path, add));
    const added = roots.filter(r => !r.lib);
    if (!added.length) sec.append(el("p", {class: "note"}, "No folders yet."));
    for (const r of added) sec.append(el("div", {class: "friend adminrow"},
      el("div", {class: "who"}, el("b", {}, r.name), el("span", {}, `${r.path} · ${!r.ok ? "can't be opened: " + r.why : r.write ? "can change files" : "read only (the server's account can't write here)"}${r.fixed ? " · set on the server's command line" : ""}`)),
      el("div", {class: "rowacts"}, r.fixed ? null : el("button", {class: "btn", onclick: async () => { if (!await ask(`Take ${r.name} off the list? Nothing in it is deleted.`, "Take it off")) return openAdmin("sfolders"); await post({action: "remove", path: r.path}); openAdmin("sfolders"); check(); }}, "Remove"))));
    sec.append(el("p", {class: "note", style: "margin-top:12px"}, "The server can only open and change what its own account may. A folder it can't change needs a one-time step on a Linux server: sudo planetx --allow-write \"/the/folder\" (see \"Server files\" in the guide). Any folder on the server can be added here, not only media folders."));
  }

  return {check, open, close, adminFolders, get allowed(){ return allowed; }};
})();

$("#sfilesBtn")?.addEventListener("click", () => ServerFiles.open());
{ // look again whenever the app talks to the server about its libraries (after sign-in, a new room…)
  const load = MediaHub.load;
  MediaHub.load = async function(...a){ const r = await load.apply(this, a); ServerFiles.check(); return r; };
}
setTimeout(() => ServerFiles.check(), 4000);
