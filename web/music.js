"use strict";
/* Music: a small player that floats in a corner and keeps playing while you use the rest of
   Planet X. Opens from the ♪ button at the top; "–" shrinks it, "✕" stops and hides it.
   On the PC the page plays the songs itself. In the Android app a small player inside the app
   (with lock-screen controls) plays them, so the music keeps going with the screen off. */

/* ---- playlists: yours alone, kept on this device and in your private diary room (if you have one) */
const Playlists = {
  map: (() => { try { return JSON.parse(localStorage.getItem("sl.playlists") || "{}"); } catch { return {}; } })(),
  merge(){ const v = Vault.room; if (!v) return; for (const r of v.list("pl:")) if (r.id && (!this.map[r.id] || (r.at || 0) > (this.map[r.id].at || 0))) this.map[r.id] = r; },
  all(){ this.merge(); return Object.values(this.map).filter(p => !p.deleted).sort((a, b) => a.name.localeCompare(b.name)); },
  get(id){ this.merge(); const p = this.map[id]; return p && !p.deleted ? p : null; },
  save(p){
    p.at = Date.now() / 1000; this.map[p.id] = p;
    try { localStorage.setItem("sl.playlists", JSON.stringify(this.map)); } catch {}
    if (Vault.room) Sync.put(Vault.room, "pl:" + p.id, p).catch(() => {});
    return p;
  },
  create(name){ return this.save({id: randHex(8), name, tracks: []}); },
  remove(id){ const p = this.map[id]; if (p) this.save({id, name: p.name, tracks: [], deleted: true}); },
};

const Music = (() => {
  let queue = [], at = -1, shuffle = false, open = false, mini = false;
  // looping: "off", "all" (the whole list, round again) or "one" (this song over and over)
  let repeat = (() => { try { const r = localStorage.getItem("sl.music.loop"); return r === "all" || r === "one" ? r : "off"; } catch { return "off"; } })();
  const LOOP = {off: ["↻", "Loop: off"], all: ["↻", "Loop: the whole list"], one: ["↻1", "Loop: this song"]};
  function cycleLoop(){
    repeat = repeat === "off" ? "all" : repeat === "all" ? "one" : "off";
    try { localStorage.setItem("sl.music.loop", repeat); } catch {}
    P.repeat(repeat); toast(LOOP[repeat][1] + "."); draw();
  }
  let lib = "", path = "", list = null, err = "", loading = false;
  let tab = "library", plOpen = null; // which playlist is open in the Playlists tab
  const box = () => $("#musicBox");
  const baseOf = p => p.split("/").pop();
  const dirOf = p => p.split("/").slice(0, -1).join("/");
  const trackName = n => n.replace(/\.[^.]+$/, "").replace(/^\d{1,3}[\s.\-_]+/, "").replace(/_/g, " ");
  const cur = () => queue[at];

  /* ---- two ways of playing: the page itself, or the Android app's own player */
  const native = !!(window.PlanetXAndroid && PlanetXAndroid.musicLoad);
  const audio = native ? null : new Audio();
  let nst = {i: -1, pos: 0, dur: 0, playing: false}; // the Android player's last reported state
  const nativeItems = () => JSON.stringify(queue.map(t => ({...t, url: MediaHub.url("file", {lib: t.lib, path: t.path}), art: t.art ? MediaHub.url("file", {lib: t.lib, path: t.art}) : "", artPath: t.art || ""})));
  const P = {
    playing: () => native ? nst.playing : !!audio.src && !audio.paused,
    pos: () => native ? nst.pos : audio.currentTime || 0,
    dur: () => native ? nst.dur : (isFinite(audio.duration) ? audio.duration : 0),
    load(i){
      if (native){
        try { PlanetXAndroid.musicLoad(nativeItems(), i, repeat === "all"); if (repeat === "one") PlanetXAndroid.musicControl("repeat-one", 0); } catch {}
        nst = {i, pos: 0, dur: 0, playing: true};
        return;
      }
      const t = queue[i];
      audio.src = MediaHub.src(t.lib, t.path);
      audio.play().catch(() => {});
    },
    toggle(){ if (native) try { PlanetXAndroid.musicControl(nst.playing ? "pause" : "play", 0); nst.playing = !nst.playing; } catch {} else audio.paused ? audio.play() : audio.pause(); },
    seek(s){ if (native) try { PlanetXAndroid.musicControl("seek", Math.round(s * 1000)); } catch {} else audio.currentTime = s; },
    stop(){ if (native) try { PlanetXAndroid.musicControl("stop", 0); } catch {} else { audio.pause(); audio.removeAttribute("src"); audio.load(); } },
    repeat(mode){ if (native) try { PlanetXAndroid.musicControl(mode === "all" ? "repeat-on" : mode === "one" ? "repeat-one" : "repeat-off", 0); } catch {} },
    volume(v){ if (!native) audio.volume = v; },
  };
  /* ---- music for the whole table. The Dungeon Master plays songs the usual way; with "For the whole
     table" on, what's playing is written to "dj:now" and every player's app plays the same song from
     the same place. Players only have their own volume and a mute button. */
  let forTable = localStorage.getItem("sl.table") !== "0", muted = localStorage.getItem("sl.tableMute") === "1", ducked = false, following = null, needTap = false, shareT = 0, clock = 0;
  const now = () => Date.now() + clock;
  async function setClock(){ try { const a = Date.now(), j = await (await Net.fetch(Sync.hubURL("/hub/ping"), {timeout: 8000})).json(); if (j.now) clock = j.now - (a + Date.now()) / 2; } catch {} }
  const vol = () => { try { return Math.max(0, Math.min(1, +(localStorage.getItem("sl.vol") ?? 1))); } catch { return 1; } };
  const setVol = () => { const v = (following && muted ? 0 : vol()) * (ducked ? .2 : 1); if (native) try { PlanetXAndroid.musicControl("volume", Math.round(v * 1000)); } catch {} else audio.volume = v; };
  function share(){
    if (POP || !forTable || following || !PX.isDM() || !R() || isVault(R())) return; clearTimeout(shareT);
    shareT = setTimeout(() => { const t = cur(), old = PX.get(R(), "dj:now"); if (!t && !old?.track) return; if (!t && old.client !== Sync.client) return;
      Sync.put(R(), "dj:now", {track: t ? {lib: t.lib, path: t.path, name: t.name, album: t.album || "", art: t.art || ""} : null, playing: !!t && P.playing(), pos: Math.round(P.pos() * 10) / 10, ts: now(), client: Sync.client}).catch(() => {}); }, 220);
  }
  function follow(room){
    if (POP || !room || PX.isDM()) return; const d = PX.get(room, "dj:now");
    if (!d || !d.track){ if (following){ following = null; needTap = false; stop(); } return; }
    const at_ = d.playing ? d.pos + Math.max(0, now() - d.ts) / 1000 : d.pos, same = following && following.track.path === d.track.path && following.track.lib === d.track.lib;
    if (!following && (!d.playing || at_ > 6 * 3600)) return; const first = !following; following = d; tab = "library";
    if (!same){ queue = [d.track]; at = 0; open = true; if (first) mini = true;
      if (native){ P.load(0); setTimeout(() => { P.seek(at_ + 1); setVol(); if (!d.playing) PlanetXAndroid.musicControl("pause", 0); }, 1200); }
      else { audio.src = MediaHub.src(d.track.lib, d.track.path); audio.onloadedmetadata = () => { audio.onloadedmetadata = null; const x = following ? (following.playing ? following.pos + (now() - following.ts) / 1000 : following.pos) : 0; if (isFinite(audio.duration) && x > audio.duration + 2){ audio.pause(); return; } audio.currentTime = x; }; }
    } else if (Math.abs(P.pos() - at_) > 2.5) P.seek(at_);
    setVol();
    if (native){ if (same && d.playing !== P.playing()) PlanetXAndroid.musicControl(d.playing ? "play" : "pause", 0); }
    else if (d.playing){ audio.play().then(() => { needTap = false; draw(); }, e => { if (e.name === "NotAllowedError"){ needTap = true; mini = false; draw(); } }); } else audio.pause();
    draw();
  }
  if (native){
    // follow what the Android player is doing (it moves on to the next song by itself)
    setInterval(() => {
      let s; try { s = JSON.parse(PlanetXAndroid.musicState() || "{}"); } catch { return; }
      if (s.i == null) return;
      const changed = s.i !== nst.i || s.playing !== nst.playing;
      nst = {i: s.i, pos: (s.pos || 0) / 1000, dur: (s.dur || 0) / 1000, playing: !!s.playing};
      // Planet X was reopened while the phone kept playing: pick the list back up
      if (!queue.length && !s.stopped && s.i >= 0){
        try { queue = JSON.parse(PlanetXAndroid.musicQueue() || "[]").map(t => ({lib: t.lib, path: t.path, name: t.name, album: t.album, art: t.artPath || ""})); } catch { queue = []; }
        if (queue.length){ at = s.i; open = true; draw(); checkActivity(); }
      }
      if (s.i >= 0 && s.i < queue.length && s.i !== at) at = s.i;
      if (s.stopped && queue.length){ queue = []; at = -1; changed || draw(); checkActivity(); }
      if (changed){ draw(); checkActivity(); share(); } else timeTick();
    }, 1000);
  } else {
    audio.preload = "auto";
    audio.addEventListener("ended", () => { if (following) return; if (repeat === "one"){ audio.currentTime = 0; audio.play().catch(() => {}); } else go(at + 1); });
    audio.addEventListener("play", () => { draw(); checkActivity(); });
    audio.addEventListener("pause", () => { draw(); checkActivity(); share(); });
    for (const e of ["playing", "seeked"]) audio.addEventListener(e, share);
    audio.addEventListener("error", () => { if (cur()){ toast(`Couldn't play “${cur().name}”.`); if (!following) setTimeout(() => go(at + 1), 800); } });
    audio.addEventListener("timeupdate", timeTick);
    setVol();
    if ("mediaSession" in navigator){
      const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch {} };
      h("play", () => audio.play()); h("pause", () => audio.pause());
      h("nexttrack", () => following || go(at + 1)); h("previoustrack", () => following || prev());
    }
  }
  function timeTick(){
    const s = $("#mSeek"); if (s && !s.dragging){ s.max = P.dur() || 0; s.value = P.pos(); }
    const t = $("#mTime"); if (t) t.textContent = cur() ? `${fmtDur(P.pos())} / ${fmtDur(P.dur())}` : "";
  }

  async function browse(l, p){
    lib = l; path = p || ""; list = null; err = ""; loading = true; draw();
    try { list = await MediaHub.json("list", {lib, path}); } catch (e){ err = e.message; }
    loading = false; draw();
  }
  const track = (l, dirPath, f, art) => ({lib: l, path: (dirPath ? dirPath + "/" : "") + f.name, name: trackName(f.name), album: baseOf(dirPath) || "", art: art ? (dirPath ? dirPath + "/" : "") + art : ""});
  function playTracks(tracks, start){
    queue = tracks.slice();
    if (shuffle && queue.length > 1){ const first = queue.splice(start, 1)[0]; queue.sort(() => Math.random() - .5); queue.unshift(first); start = 0; }
    go(start);
  }
  function go(i){
    if (!queue.length) return;
    if (i >= queue.length){ if (repeat !== "all"){ if (!native) audio.pause(); draw(); return; } i = 0; }
    at = Math.max(0, i);
    P.load(at);
    const t = cur();
    if (t) History.add("music", t.name, t.album || "");
    if (!native && "mediaSession" in navigator){
      try {
        navigator.mediaSession.metadata = new MediaMetadata({title: t.name, album: t.album, artist: dirOf(dirOf(t.path)).split("/").pop() || "",
          artwork: t.art ? [{src: MediaHub.src(t.lib, t.art), sizes: "512x512"}] : []});
      } catch {}
    }
    open = true; draw(); checkActivity();
  }
  function next(){ if (native) try { PlanetXAndroid.musicControl("next", 0); } catch {} else go(at + 1); }
  function prev(){
    if (native){ try { PlanetXAndroid.musicControl("prev", 0); } catch {} return; }
    if (P.pos() > 4) P.seek(0); else go(Math.max(0, at - 1));
  }
  function stop(){ P.stop(); share(); queue = []; at = -1; open = false; draw(); checkActivity(); }

  /* ---- adding to playlists */
  function addMenu(tracks){
    const pls = Playlists.all();
    modal(tracks.length === 1 ? `Add “${tracks[0].name}” to…` : `Add ${tracks.length} songs to…`, body => {
      const add = p => { p.tracks.push(...tracks.map(t => ({lib: t.lib, path: t.path, name: t.name, album: t.album, art: t.art}))); Playlists.save(p); closeModal(); toast(`Added to ${p.name}.`); if (tab === "lists") draw(); };
      body.append(el("div", {class: "m-list"},
        ...pls.map(p => el("button", {class: "m-row", onclick: () => add(p)}, "♫ ", p.name, el("small", {}, `  ${p.tracks.length}`))),
        el("button", {class: "m-row dir", onclick: async () => { const n = await askText("New playlist", "", "Playlist name"); if (n) add(Playlists.create(n)); }}, "+ New playlist…")));
    });
  }
  const plusBtn = tracks => el("button", {class: "m-plus", title: "Add to a playlist", "aria-label": "Add to a playlist", onclick: e => { e.stopPropagation(); addMenu(tracks); }}, "+");

  function libraryPane(){
    const libs = MediaHub.kind("music");
    if (!libs.length) return el("p", {class: "note"}, MediaHub.loaded ? "The server isn't sharing a music folder yet." : "Looking for the server's music…");
    if (!lib && libs.length === 1){ browse(libs[0].id, ""); return el("p", {class: "note"}, "Opening…"); }
    if (!lib) return el("div", {class: "m-list"}, ...libs.map(l => el("button", {class: "m-row", onclick: () => browse(l.id, "")}, "♪ ", l.name)));
    const parts = path ? path.split("/") : [];
    const crumbs = el("nav", {class: "w-crumbs"},
      el("button", {class: "wcrumb", onclick: () => libs.length > 1 ? (lib = "", draw()) : browse(lib, "")}, MediaHub.lib(lib)?.name || "Music"),
      ...parts.flatMap((x, i) => [el("span", {}, "›"), el("button", {class: "wcrumb", onclick: () => browse(lib, parts.slice(0, i + 1).join("/"))}, x)]));
    if (loading) return el("div", {}, crumbs, el("p", {class: "note"}, "Opening…"));
    if (err) return el("div", {}, crumbs, el("p", {class: "note"}, err), el("button", {class: "btn", onclick: () => browse(lib, path)}, "↻ Try again"));
    if (!list) return crumbs;
    const dirs = list.dirs.slice().sort((a, b) => natural(a.name, b.name));
    const files = list.files.slice().sort((a, b) => natural(a.name, b.name));
    const tracks = files.map(f => track(lib, path, f, list.art));
    return el("div", {}, crumbs,
      MediaHub.uploadBar(lib, path, "songs", "audio/*,.mp3,.m4a,.flac,.ogg,.opus,.wav,.jpg,.png", p => browse(lib, p)),
      files.length ? el("div", {class: "setrow", style: "justify-content:flex-start;gap:6px;margin:6px 0;flex-wrap:wrap"},
        el("button", {class: "btn", onclick: () => { shuffle = false; playTracks(tracks, 0); }}, "▶ Play all"),
        el("button", {class: "btn", onclick: () => { shuffle = true; playTracks(tracks, Math.random() * tracks.length | 0); }}, "⤮ Shuffle"),
        el("button", {class: "btn", onclick: () => addMenu(tracks)}, "+ Playlist")) : null,
      el("div", {class: "m-list"},
        ...dirs.map(d => el("button", {class: "m-row dir", onclick: () => browse(lib, (path ? path + "/" : "") + d.name)}, "▸ ", d.name)),
        ...tracks.map((t, i) => { const playing = cur() && cur().path === t.path;
          return el("div", {class: "m-line"}, el("button", {class: "m-row" + (playing ? " on" : ""), onclick: () => playTracks(tracks, i)}, playing ? "♪ " : "", t.name), plusBtn([t])); })),
      !dirs.length && !files.length ? el("p", {class: "note"}, "No music in this folder.") : null);
  }
  function listsPane(){
    if (plOpen){
      const p = Playlists.get(plOpen); if (!p){ plOpen = null; return listsPane(); }
      const move = (i, d) => { const j = i + d; if (j < 0 || j >= p.tracks.length) return; [p.tracks[i], p.tracks[j]] = [p.tracks[j], p.tracks[i]]; Playlists.save(p); draw(); };
      return el("div", {},
        el("nav", {class: "w-crumbs"}, el("button", {class: "wcrumb", onclick: () => { plOpen = null; draw(); }}, "Playlists"), el("span", {}, "›"), el("b", {}, p.name)),
        el("div", {class: "setrow", style: "justify-content:flex-start;gap:6px;margin:6px 0;flex-wrap:wrap"},
          el("button", {class: "btn", disabled: !p.tracks.length, onclick: () => { shuffle = false; playTracks(p.tracks, 0); }}, "▶ Play"),
          el("button", {class: "btn", disabled: !p.tracks.length, onclick: () => { shuffle = true; playTracks(p.tracks, Math.random() * p.tracks.length | 0); }}, "⤮ Shuffle"),
          el("button", {class: "btn", onclick: async () => { const n = await askText("Rename playlist", p.name); if (n){ p.name = n; Playlists.save(p); draw(); } }}, "Rename"),
          el("button", {class: "btn danger", onclick: async () => { if (await ask(`Delete the playlist “${p.name}”? (The songs stay on the server.)`, "Delete")){ Playlists.remove(p.id); plOpen = null; draw(); } }}, "Delete")),
        p.tracks.length ? el("div", {class: "m-list"}, ...p.tracks.map((t, i) => { const playing = cur() && cur().path === t.path;
          return el("div", {class: "m-line"},
            el("button", {class: "m-row" + (playing ? " on" : ""), onclick: () => playTracks(p.tracks, i)}, playing ? "♪ " : "", t.name, t.album ? el("small", {}, "  " + t.album) : null),
            el("button", {class: "m-plus", title: "Move up", "aria-label": "Move up", disabled: i === 0, onclick: () => move(i, -1)}, "↑"),
            el("button", {class: "m-plus", title: "Move down", "aria-label": "Move down", disabled: i === p.tracks.length - 1, onclick: () => move(i, 1)}, "↓"),
            el("button", {class: "m-plus", title: "Take out of this playlist", "aria-label": "Remove", onclick: () => { p.tracks.splice(i, 1); Playlists.save(p); draw(); }}, "✕")); }))
          : el("p", {class: "note"}, "Empty for now. Use the + next to any song in Library to add it here."));
    }
    const pls = Playlists.all();
    return el("div", {},
      el("div", {class: "m-list"},
        ...pls.map(p => el("button", {class: "m-row dir", onclick: () => { plOpen = p.id; draw(); }}, "♫ ", p.name, el("small", {}, `  ${p.tracks.length} ${p.tracks.length === 1 ? "song" : "songs"}`))),
        el("button", {class: "m-row", onclick: async () => { const n = await askText("New playlist", "", "Playlist name"); if (n){ plOpen = Playlists.create(n).id; draw(); } }}, "+ New playlist…")),
      !Vault.room ? el("p", {class: "note", style: "margin-top:8px"}, "Playlists stay on this device. Start your journal (Journal tab) and they'll follow you to your other devices too.") : null);
  }

  function draw(){
    const b = box(); if (!b) return;
    $("#musicBtn").hidden = !MediaHub.kind("music").length && !following;
    $("#musicBtn").classList.toggle("on", open || (!!cur() && P.playing()));
    b.hidden = !open;
    if (!open) return;
    const t = cur();
    const playBtn = el("button", {class: "btn icon m-pp", title: P.playing() ? "Pause" : "Play", "aria-label": P.playing() ? "Pause" : "Play", disabled: !t, onclick: () => { P.toggle(); setTimeout(draw, 200); }}, P.playing() ? "❚❚" : "▶");
    if (following){
      b.classList.toggle("mini", mini);
      b.replaceChildren(el("div", {class: "m-head"}, t && t.art ? el("img", {class: "m-art", alt: "", src: MediaHub.src(t.lib, t.art)}) : el("div", {class: "m-art noart"}, "♪"),
          el("div", {class: "m-now"}, el("b", {}, t ? t.name : ""), el("small", {}, following.playing ? "The Dungeon Master's music" : "Paused by the Dungeon Master"))),
        needTap ? el("button", {class: "btn primary m-join", onclick: () => { needTap = false; follow(R()); }}, "▶ Listen along") : "",
        el("div", {class: "m-ctl"}, el("button", {class: "btn icon" + (muted ? " on" : ""), title: muted ? "Turn the music back on" : "Mute it for me", "aria-label": muted ? "Unmute" : "Mute", onclick: () => { muted = !muted; localStorage.setItem("sl.tableMute", muted ? "1" : "0"); setVol(); draw(); }}, muted ? "🔇" : "🔊"),
          el("input", {type: "range", style: "flex:1", class: "m-vol", min: 0, max: 1, step: .02, value: vol(), "aria-label": "Volume", oninput: e => { localStorage.setItem("sl.vol", e.target.value); muted = false; localStorage.setItem("sl.tableMute", "0"); setVol(); }}),
          el("button", {class: "btn icon", title: "Hide (the music goes on)", "aria-label": "Hide", onclick: () => { open = false; draw(); }}, "–")));
      return;
    }
    if (!PX.isDM() && R() && PX.get(R(), "dj:now")?.playing) queueMicrotask(() => follow(R()));
    const head = el("div", {class: "m-head"},
      t && t.art ? el("img", {class: "m-art", alt: "", src: MediaHub.src(t.lib, t.art)}) : el("div", {class: "m-art noart"}, "♪"),
      el("div", {class: "m-now"}, el("b", {}, t ? t.name : "Nothing playing"), el("small", {}, t ? t.album : "Pick something below")),
      t ? plusBtn([t]) : null,
      el("button", {class: "btn icon", title: mini ? "Show the list" : "Make smaller", "aria-label": mini ? "Show the list" : "Make smaller", onclick: () => { mini = !mini; draw(); }}, mini ? "▴" : "–"),
      el("button", {class: "btn icon", title: "Stop and hide", "aria-label": "Stop and hide", onclick: stop}, "✕"));
    const seek = el("input", {type: "range", id: "mSeek", min: 0, step: 1, max: P.dur() || 0, value: P.pos() || 0, "aria-label": "Position",
      oninput: e => { e.target.dragging = true; }, onchange: e => { P.seek(+e.target.value); e.target.dragging = false; }});
    const controls = el("div", {class: "m-ctl"},
      el("button", {class: "btn icon", title: "Previous", "aria-label": "Previous", disabled: !t, onclick: prev}, "⏮"),
      playBtn,
      el("button", {class: "btn icon", title: "Next", "aria-label": "Next", disabled: !t, onclick: next}, "⏭"),
      el("button", {class: "btn icon" + (shuffle ? " on" : ""), title: "Shuffle", "aria-label": "Shuffle", onclick: () => {
        shuffle = !shuffle;
        if (shuffle && queue.length > 1){ const c = queue.splice(at, 1)[0]; queue.sort(() => Math.random() - .5); queue.unshift(c); at = 0; if (native) try { PlanetXAndroid.musicReorder(nativeItems(), 0); } catch {} }
        draw(); }}, "⤮"),
      el("button", {class: "btn icon" + (repeat !== "off" ? " on" : ""), title: LOOP[repeat][1] + " (click to change)", "aria-label": LOOP[repeat][1], onclick: cycleLoop}, LOOP[repeat][0]),
      el("span", {id: "mTime", class: "m-time"}, t ? `${fmtDur(P.pos())} / ${fmtDur(P.dur())}` : ""),
      el("input", {type: "range", class: "m-vol", min: 0, max: 1, step: .05, value: vol(), "aria-label": "Volume", title: "Volume (only for you)", oninput: e => { try { localStorage.setItem("sl.vol", e.target.value); } catch {} setVol(); }}));
    const table = PX.isDM() ? el("label", {class: "m-table"}, el("input", {type: "checkbox", class: "switch", checked: forTable, onchange: e => { forTable = e.target.checked; localStorage.setItem("sl.table", forTable ? "1" : "0"); if (forTable) share(); else PX.del(R(), "dj:now"); }}), "For the whole table: players hear what you play") : null;
    const tabs = el("div", {class: "m-tabs"},
      el("button", {class: "btn" + (tab === "library" ? " on" : ""), onclick: () => { tab = "library"; draw(); }}, "Library"),
      el("button", {class: "btn" + (tab === "lists" ? " on" : ""), onclick: () => { tab = "lists"; draw(); }}, "Playlists"));
    b.classList.toggle("mini", mini);
    const scroll = b.querySelector(".m-browse")?.scrollTop || 0;
    b.replaceChildren(...[head, seek, controls, table, mini || !PX.isDM() ? null : tabs, mini ? null : PX.isDM() ? el("div", {class: "m-browse"}, tab === "library" ? libraryPane() : listsPane()) : el("p", {class: "note"}, "The Dungeon Master picks the music. When a song starts, you hear it here.")].filter(Boolean));
    requestAnimationFrame(() => document.documentElement.style.setProperty("--mb-h", (b.offsetHeight || 0) + "px")); // a small call sits above it
    const nb = b.querySelector(".m-browse"); if (nb) nb.scrollTop = scroll;
  }

  /* ---- the music player on top of the screen (Windows): shown while Planet X isn't in front */
  let ovLast = "", ovSent = 0, artFor = "", artData = "";
  async function artOf(t){
    if (!t || !t.art) return "";
    const k = t.lib + "|" + t.art;
    if (k === artFor) return artData;
    artFor = k; artData = "";
    try {
      const img = await createImageBitmap(await (await fetch(MediaHub.src(t.lib, t.art), {cache: "no-store"})).blob());
      const c = document.createElement("canvas"); c.width = c.height = 128;
      const s = Math.min(img.width, img.height);
      c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 128, 128);
      if (artFor === k) artData = c.toDataURL("image/jpeg", 0.85);
    } catch (e){ console.warn("music art", e); }
    return artData;
  }
  async function ovSync(){
    if (!Device.desktop) return;
    const t = cur();
    const show = S.set.musicOverlay !== false && !!t && (document.hidden || !document.hasFocus());
    const art = show ? await artOf(t) : "";
    const st = {show, title: t ? t.name : "", album: t ? t.album : "", art, playing: P.playing(), pos: P.pos(), dur: P.dur(), loop: repeat};
    const key = JSON.stringify([st.show, st.title, st.playing, !!art, Math.round(st.dur), repeat]);
    if (key === ovLast && Date.now() - ovSent < 5000) return;
    if (!st.show && ovLast && JSON.parse(ovLast)[0] === false && key === ovLast) return;
    ovLast = key; ovSent = Date.now();
    fetch("/api/local/music-overlay", {method: "POST", credentials: "same-origin", headers: {"Content-Type": "application/json"}, body: JSON.stringify(st)}).catch(() => {});
  }
  async function ovCmds(){
    for (;;){
      try {
        const j = await (await fetch("/api/local/music-cmds", {credentials: "same-origin"})).json();
        for (const c of j.cmds || []){
          if (c === "toggle"){ if (cur()) P.toggle(); }
          else if (c === "next") next();
          else if (c === "prev") prev();
          else if (c === "loop") cycleLoop();
        }
        if ((j.cmds || []).length){ setTimeout(() => { ovLast = ""; draw(); ovSync(); }, 300); }
      } catch { await new Promise(r => setTimeout(r, 5000)); }
    }
  }

  return {
    init(){ $("#musicBtn").onclick = () => { if (open && mini) mini = false; else open = !open; draw(); }; draw();
      if (Device.desktop){ ovCmds(); setInterval(ovSync, 1000); addEventListener("blur", () => setTimeout(ovSync, 100)); addEventListener("focus", ovSync); } },
    overlaySync: () => { ovLast = ""; ovSync(); },
    libsChanged: () => draw(), share, state: () => ({following, pos: P.pos(), playing: P.playing(), needTap, open, vol: native ? 0 : audio.volume, src: native ? "" : audio.src}),
    follow, play: playTracks, setClock,
    // quieter while an ability's own song plays
    duck(on){ ducked = !!on; setVol(); },
    activity(){ const t = cur(); return t && P.playing() && S.set.shareMusic !== false ? {kind: "music", title: t.name + (t.album ? " · " + t.album : "")} : null; },
  };
})();

/* the table's music, told about changes by the rest of the app */
const Table = {
  changed(room, k, d, local){ if (k === "dj:now" && room === R() && !local) Music.follow(room); },
  roomChanged(room){ Music.setClock().then(() => { if (room === R()) Music.follow(room); }); },
};
