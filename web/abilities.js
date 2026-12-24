"use strict";
/* Abilities: a wall of cards, each with its own button that says whatever its owner wrote on it
   ("Cast Speed"). Pressing it can roll dice, tell the table, change the character's form, and start its
   song: one song, or a folder or Spotify playlist that starts on a random one. Nothing plays until
   somebody presses. ab:<owner>.<id>; an id starting with "x" is private. */
const Spotify = {
  parse(u){ const m = String(u || "").match(/(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?|spotify:)(track|album|playlist|artist|episode|show)[/:]([A-Za-z0-9]{10,40})/); return m ? {kind: m[1], id: m[2]} : null; },
  page(s){ return `https://open.spotify.com/${s.kind}/${s.id}`; },
  many: s => ["playlist", "album", "artist", "show"].includes(s.kind),
  // Spotify's own player and its official script (developer.spotify.com/documentation/embeds)
  api(){ return this.ready ||= new Promise((ok, no) => { window.onSpotifyIframeApiReady = ok; const s = el("script", {src: "https://open.spotify.com/embed/iframe-api/v1"}); s.onerror = () => { this.ready = null; s.remove(); no(new Error("Spotify can't be reached from here.")); }; document.head.append(s); }); },
  async songs(s){ if (!this.many(s)) return []; try { const r = await Net.fetch(Sync.hubURL(`/hub/spotify?kind=${s.kind}&id=${s.id}`), {timeout: 10000}), xs = r.ok ? (await r.json()).uris || [] : []; for (let i = xs.length - 1; i > 0; i--){ const j = Math.random() * (i + 1) | 0; [xs[i], xs[j]] = [xs[j], xs[i]]; } return xs; } catch { return []; } },
  /* start it. The player sits in a small box of its own above every tab, so a redraw or another tab doesn't cut the song off */
  async play(s, title = ""){
    this.stop(); const turn = this.turn = {}, uri = `spotify:${s.kind}:${s.id}`; Music.duck(true);
    if (Device.app){ const xs = await this.songs(s); Music.duck(false); if (this.turn !== turn) return; try { PlanetXAndroid.spotifyPlay(JSON.stringify(xs.length ? xs.slice(0, 300) : [uri])); } catch { try { PlanetXAndroid.spotify(s.kind, s.id); } catch { Links.open(this.page(s)); } } return; }
    const hold = el("div"), skip = el("button", {class: "btn icon", title: "Another song", "aria-label": "Another song", hidden: true}, "⏭"), note = el("small", {class: "note"}, "Starting…");
    this.box = el("div", {id: "spotBox"}, el("div", {class: "spot-h"}, el("b", {}, title || "Spotify"), skip, el("button", {class: "btn icon", title: "Stop the song", "aria-label": "Stop the song", onclick: () => this.stop()}, "✕")), hold, note); document.body.append(this.box); this.on?.();
    try {
      const [api, xs] = await Promise.all([this.api(), this.songs(s)]); if (this.turn !== turn) return; let i = 0, going = false, lock = 0;
      const ready = c => { this.ctl = c; const next = () => { i = (i + 1) % xs.length; going = false; lock = Date.now() + 1500; c.loadUri(xs[i]); setTimeout(() => this.turn === turn && c.play(), 400); };
        skip.hidden = xs.length < 2; skip.onclick = next; note.textContent = ""; note.append(xs.length > 1 ? "Shuffled." : this.many(s) ? "Spotify didn't share the list of songs, so this starts at the top." : "", " No sound? Press play once, and sign in to Spotify in the player for whole songs.");
        c.addListener("ready", () => this.turn === turn && c.play());
        // Spotify has no "the song ended" message: it stops at the end or jumps back to the start
        c.addListener("playback_update", e => { const d = e.data || {}; if (!d.isPaused && d.position > 1500) going = true; if (going && d.isPaused && Date.now() > lock && xs.length > 1 && (d.position === 0 || d.duration - d.position < 900)) next(); }); };
      api.createController(hold, {uri: xs[0] || uri, width: "100%", height: xs.length || !this.many(s) ? 152 : 352}, ready);
    } catch (e){ if (this.turn !== turn) return; Music.duck(false); note.replaceChildren(e.message + " ", el("button", {class: "btn small", onclick: () => Links.open(this.page(s))}, "Open it in Spotify")); }
  },
  stop(){ this.turn = null; if (!this.box) return; try { this.ctl?.destroy(); } catch {} this.ctl = null; this.box.remove(); this.box = null; Music.duck(false); this.on?.(); },
};
// choose a song from the server's music folders
function pickSong(fn, folders = false){
  const libs = MediaHub.kind("music"); if (!libs.length) return toast("There's no music on the server yet. The Dungeon Master can add some with the ♪ button.", 6000);
  let lib = libs.length === 1 ? libs[0].id : "", path = "";
  modal("Choose a song", body => { const draw = async () => {
    if (!lib) return body.replaceChildren(el("div", {class: "m-list"}, ...libs.map(l => el("button", {class: "m-row dir", onclick: () => { lib = l.id; draw(); }}, "♪ " + l.name))));
    body.replaceChildren(el("p", {class: "note"}, "Opening…")); let ls; try { ls = await MediaHub.json("list", {lib, path}); } catch (e){ return body.replaceChildren(el("p", {class: "note"}, e.message)); }
    const full = n => (path ? path + "/" : "") + n;
    body.replaceChildren(path || libs.length > 1 ? el("button", {class: "btn small", onclick: () => { if (path) path = path.split("/").slice(0, -1).join("/"); else lib = ""; draw(); }}, "‹ Back") : null, folders && ls.files.length + ls.dirs.length > 1 ? el("button", {class: "btn small primary", onclick: () => { closeModal(); fn({lib, path, folder: 1, name: "Songs from " + (path.split("/").pop() || libs.find(l => l.id === lib)?.name || "the server")}); }}, "⤮ This whole folder, shuffled") : null, MediaHub.uploadBar(lib, path, "songs", "audio/*,.mp3,.m4a,.flac,.ogg,.opus,.wav", () => draw()),
      el("div", {class: "m-list"}, ...ls.dirs.map(d => el("button", {class: "m-row dir", onclick: () => { path = full(d.name); draw(); }}, "▸ " + d.name)), ...ls.files.map(f => el("button", {class: "m-row", onclick: () => { closeModal(); fn({lib, path: full(f.name), name: f.name.replace(/\.[^.]+$/, "").replace(/^\d{1,3}[\s.\-_]+/, "").replace(/_/g, " "), album: path.split("/").pop() || "", art: ls.art ? full(ls.art) : ""}); }}, "♪ " + f.name))), ls.files.length || ls.dirs.length ? null : el("p", {class: "note"}, "Nothing in here."));
  }; draw(); }, {wide: true});
}
const Abilities = (() => {
  let who = "", playing = "", spot = "", list = [], turn = 0; const audio = new Audio(); audio.addEventListener("ended", () => next()); audio.addEventListener("error", () => { if (playing && audio.hasAttribute("src")){ if (list.length) return next(); toast("That song couldn't be played."); stop(); } });
  Spotify.on = () => { if (!Spotify.box) spot = ""; PX.redraw("abilities"); };
  const stop = () => { turn++; list = []; audio.pause(); audio.removeAttribute("src"); playing = ""; Music.duck(false); PX.redraw("abilities"); document.querySelectorAll(".ab-chat .on").forEach(b => b.classList.remove("on")); };
  const start = (lib, path) => { audio.src = MediaHub.src(lib, path); audio.volume = +(localStorage.getItem("sl.vol") ?? 1); audio.play().catch(e => { if (e?.name === "NotAllowedError") toast("The browser held the song back. Press the button once more."); }); };
  const next = () => { const s = list.shift(); if (!s) return stop(); if (!s.once) list.push(s); start(s.lib, s.path); };
  // every song in a folder and the folders inside it, in a new random order each time
  async function songsIn(lib, path, deep = 0){ const ls = await MediaHub.json("list", {lib, path}), full = n => (path ? path + "/" : "") + n, xs = ls.files.map(f => ({lib, path: full(f.name)})); if (deep < 3) for (const d of ls.dirs.slice(0, 40)) xs.push(...await songsIn(lib, full(d.name), deep + 1).catch(() => [])); return xs; }
  async function play(key, s){
    if (playing === key) return stop(); stop(); Spotify.stop(); playing = key; const my = turn; Music.duck(true); PX.redraw("abilities"); if (!s.folder) return start(s.lib, s.path);
    try { const xs = await songsIn(s.lib, s.path); if (my !== turn) return; if (!xs.length) throw new Error("There are no songs in that folder any more."); for (let i = xs.length - 1; i > 0; i--){ const j = Math.random() * (i + 1) | 0; [xs[i], xs[j]] = [xs[j], xs[i]]; } list = xs; next(); } catch (e){ if (my !== turn) return; toast(e.message, 5000); stop(); }
  }
  const spotify = (key, s, title) => { if (spot === key) return Spotify.stop(); if (playing) stop(); Spotify.stop(); spot = key; Spotify.play(s, title); if (Device.app) spot = ""; PX.redraw("abilities"); };
  const all = room => PX.items(room, "ab").map(a => ({...a, owner: a.id.split(".")[0]})).sort((a, b) => (a.o ?? a.ts ?? 0) - (b.o ?? b.ts ?? 0));
  async function use(a){
    // a card that changes somebody's form: pressing it again changes them back
    const who2 = a.form && a.hero ? Hero.get(a.hero) : null, may = who2 && Hero.canEdit(who2) && (who2.forms || []).some(f => f.id === a.form);
    if (may && who2.live.form === a.form){ if (playing === a.id) stop(); if (spot === a.id) Spotify.stop(); return Hero.changeForm(who2, ""); }
    if (a.max){ const u = PX.num(a.used); if (u >= a.max) return toast(`${a.n} is used up. Press ↻ after a rest.`, 5000); if (a.owner === PX.uid() || PX.isDM()) await PX.patch(R(), "ab:" + a.id, {used: u + 1}); }
    const hero = a.hero ? Hero.get(a.hero)?.name : "", name = hero || PX.personName(a.owner);
    if (a.song && a.song.lib && playing !== a.id) play(a.id, a.song); if (a.song?.spotify && spot !== a.id) spotify(a.id, a.song.spotify, a.n);
    if (a.say !== false){ const uid = randHex(12); await Sync.put(R(), "m:" + uid, {uid, author: Me.name, kind: "ability", ab: {n: a.n, b: a.b || "Use it", d: a.d || "", c: a.c || "", pic: a.pic || "", song: a.song || null, who: name}, text: `⚡ ${name}: ${a.b || a.n}`, attachments: [], ts: Date.now() / 1000}); S.stick = true; if (!POP) renderMessages({bottom: true}); }
    if (may) await Hero.changeForm(who2, a.form, a.say !== false);
    if (a.dice) Dice.roll(a.dice, {label: a.n, who: hero});
  }
  function card(room, a){
    const mine = a.owner === PX.uid() || PX.isDM(), left = a.max ? Math.max(0, a.max - PX.num(a.used)) : 0, sp = a.song?.spotify;
    return el("article", {class: "ab-card", style: /^#[0-9a-f]{6}$/i.test(a.c || "") ? `--ab:${a.c}` : null}, el("div", {class: "ab-art"}, a.pic ? PX.pic(a.pic, {alt: ""}, 640) : el("span", {class: "ab-glyph"}, a.g || "✦"), mine ? el("button", {class: "btn icon ab-edit", title: "Change it", "aria-label": "Change " + a.n, onclick: () => edit(a)}, icon("pen")) : null),
      el("div", {class: "ab-in"}, el("h3", {}, a.n), el("small", {class: "ab-who"}, [a.hero ? Hero.get(a.hero)?.name : PX.personName(a.owner), a.id.split(".")[1]?.startsWith("x") ? "🔒 private" : ""].filter(Boolean).join(" · ")), a.d ? PX.rich(a.d, a.n) : null,
        el("button", {class: "ab-go", onclick: () => use(a)}, a.form && a.hero && Hero.live(a.hero).form === a.form ? "Change back" : a.b || "Use it", a.dice ? el("small", {}, "🎲 " + a.dice) : null),
        a.max ? el("div", {class: "ab-uses"}, ...Array.from({length: Math.min(12, a.max)}, (_, i) => el("i", {class: i < left ? "" : "gone"})), el("small", {}, `${left} of ${a.max} left`), mine && a.used ? el("button", {class: "btn icon", title: "Get the uses back", "aria-label": "Get the uses back", onclick: () => PX.patch(room, "ab:" + a.id, {used: 0})}, "↻") : null) : null,
        a.song?.lib ? el("button", {class: "ab-song" + (playing === a.id ? " on" : ""), onclick: () => play(a.id, a.song)}, playing === a.id ? "❚❚ Stop " : "▶ ", a.song.name) : null, sp ? el("button", {class: "ab-song" + (spot === a.id ? " on" : ""), onclick: () => spotify(a.id, sp, a.n)}, spot === a.id ? "❚❚ Stop " : "▶ ", "Spotify " + sp.kind) : null));
  }
  function edit(a){
    const s = a ? {...a} : {n: "", b: "", d: "", dice: "", c: "#b3202c", g: "✦", say: true, max: 0, hero: Hero.mine()?.owner === PX.uid() ? Hero.mine().id : ""}; let priv = !!a?.id.split(".")[1]?.startsWith("x");
    modal(a && !a._new ? "Change this ability" : "New ability", b => {
      const f = (k, ph, attrs = {}) => el("input", {class: "field", value: s[k] ?? "", placeholder: ph, ...attrs, oninput: e => s[k] = e.target.value}), song = el("div", {class: "setrow start wrap"}), pic = el("div", {class: "setrow start"}), d = el("textarea", {class: "field", rows: 4, placeholder: "What it does. Dice like 3d6 in here can be clicked.", oninput: e => s.d = e.target.value}); d.value = s.d || "";
      const link = el("input", {class: "field", placeholder: "Paste a Spotify link: song, album or playlist", style: "flex:1;min-width:200px", value: s.song?.spotify ? Spotify.page(s.song.spotify) : "", oninput: () => { const p = Spotify.parse(link.value); if (p){ s.song = {spotify: p}; drawSong(); } else if (link.value.trim() && link.value.length > 20) toast("That doesn't look like a Spotify link."); }});
      const drawSong = () => song.replaceChildren(el("button", {class: "btn small", onclick: () => { const keep = {...s}; pickSong(x => { edit({...(a || {id: ""}), ...keep, song: x, _new: !a, id: a?.id || ""}); }, true); }}, "♪ From the server"), link, s.song ? el("span", {class: "note"}, "✓ " + (s.song.name || "Spotify " + s.song.spotify.kind)) : null, s.song ? el("button", {class: "btn small", onclick: () => { s.song = null; link.value = ""; drawSong(); }}, "No song") : null);
      const drawPic = () => pic.replaceChildren(s.pic ? PX.pic(s.pic, {class: "ab-prev"}, 320) : null, el("button", {class: "btn small", onclick: () => { const keep = {...s}; PX.pickPicture("A picture for it", x => edit({...(a || {}), ...keep, pic: x, _new: !a, id: a?.id || ""})); }}, icon("image"), "Picture"), s.pic ? el("button", {class: "btn small", onclick: () => { s.pic = ""; drawPic(); }}, "No picture") : el("input", {class: "field", style: "width:74px", value: s.g || "", title: "Or an emoji", "aria-label": "Emoji", maxlength: 4, oninput: e => s.g = e.target.value}), el("input", {type: "color", value: s.c || "#b3202c", title: "Colour", "aria-label": "Colour", oninput: e => s.c = e.target.value})); drawSong(); drawPic();
      const heroes = Hero.all().filter(Hero.canEdit), formx = el("div");
      const drawForm = () => { const h = heroes.find(x => x.id === s.hero), fs = h?.forms || []; if (!fs.some(f => f.id === s.form)) s.form = ""; formx.replaceChildren(...(fs.length ? [el("label", {class: "lab"}, "Changes them into"), el("select", {class: "field", onchange: e => s.form = e.target.value}, el("option", {value: ""}, "Nothing"), ...fs.map(f => el("option", {value: f.id, selected: s.form === f.id}, f.n)))] : [])); }; drawForm();
      b.append(el("label", {class: "lab"}, "Name"), f("n", "Haste", {maxlength: 60}), el("label", {class: "lab"}, "What the button says"), f("b", "Cast Speed", {maxlength: 40}), el("label", {class: "lab"}, "What it does"), d, el("div", {class: "new-row"}, el("div", {}, el("label", {class: "lab"}, "Dice to roll (optional)"), f("dice", "3d6+2")), el("div", {}, el("label", {class: "lab"}, "Uses before a rest (0: no limit)"), f("max", "0", {type: "number", min: 0, max: 99})), heroes.length ? el("div", {}, el("label", {class: "lab"}, "Whose is it"), el("select", {class: "field", onchange: e => { s.hero = e.target.value; drawForm(); }}, el("option", {value: ""}, "Just mine"), ...heroes.map(h => el("option", {value: h.id, selected: s.hero === h.id}, h.name)))) : null, formx),
        el("label", {class: "lab"}, "Look"), pic, el("label", {class: "lab"}, "Song (it starts when the button is pressed; a folder or a playlist starts on a random song)"), song,
        el("div", {class: "setrow"}, el("label", {}, "Tell everyone in the chat when it's used"), el("input", {type: "checkbox", class: "switch", checked: s.say !== false, onchange: e => s.say = e.target.checked})), el("div", {class: "setrow"}, el("label", {}, "Private: only I and the DM see this card"), el("input", {type: "checkbox", class: "switch", checked: priv, onchange: e => priv = e.target.checked})),
        el("div", {class: "setrow"}, a && a.id ? el("button", {class: "btn danger", onclick: async () => { if (await ask(`Delete “${a.n}”?`, "Delete")) PX.del(R(), "ab:" + a.id); }}, "Delete") : el("span"), el("button", {class: "btn primary", onclick: async () => {
          if (!String(s.n).trim()) return toast("Give it a name."); if (s.dice && !Dice.compute(s.dice)) return toast("Those dice don't look right. Try 2d6+3."); const d = {n: s.n.trim(), b: (s.b || "").trim(), d: s.d || "", dice: (s.dice || "").trim(), c: s.c || "", g: s.g || "", pic: s.pic || "", song: s.song || null, say: s.say !== false, max: PX.num(s.max), used: PX.num(s.used), hero: s.hero || "", form: s.form || "", ts: s.ts || Date.now() / 1000};
          const owner = a?.id ? a.id.split(".")[0] : PX.uid(), was = !!a?.id?.split(".")[1]?.startsWith("x"), id = a?.id && was === priv ? a.id : owner + "." + (priv ? "x" : "") + randHex(6); await Sync.put(R(), "ab:" + id, d); if (a?.id && id !== a.id) await PX.del(R(), "ab:" + a.id); closeModal(); }}, "Save"))); }, {wide: true});
  }
  PX.tab({id: "abilities", name: "Abilities", icon: "bolt", prefixes: ["ab", "cs", "cl", "u"], key: () => who + playing + spot, render(v, room){
    const xs = all(room), owners = [...new Set(xs.map(a => a.owner))], list = xs.filter(a => !who || a.owner === who);
    v.replaceChildren(PX.head("abilities", "Abilities", el("button", {class: "btn primary", onclick: () => edit(null)}, icon("plus"), "New ability")), el("div", {class: "px-scroll", "data-scroll": "a"}, owners.length > 1 ? el("div", {class: "chips"}, el("button", {class: "chip", "aria-pressed": !who, onclick: () => { who = ""; PX.redraw("abilities"); }}, "Everyone"), ...owners.map(o => el("button", {class: "chip", "aria-pressed": who === o, onclick: () => { who = o; PX.redraw("abilities"); }}, o === PX.uid() ? "Mine" : PX.personName(o, room)))) : null,
      list.length ? el("div", {class: "ab-grid"}, ...list.map(a => card(room, a))) : PX.empty("Make a card for each spell or power, with a button that says what you like, and a song for it if you want one.", el("button", {class: "btn primary", onclick: () => edit(null)}, "Make the first one")))); }});
  // in the chat: the card, and its song for whoever wants to hear it
  function node(m){ const a = m.ab || {}, s = a.song; return el("div", {class: "ab-chat", style: /^#[0-9a-f]{6}$/i.test(a.c || "") ? `--ab:${a.c}` : null}, a.pic ? PX.pic(a.pic, {alt: ""}, 200) : null, el("div", {}, el("small", {}, a.who), el("b", {}, a.b), a.n !== a.b ? el("small", {}, a.n) : null, s?.lib ? el("button", {class: "ab-song", onclick: e => { const b = e.currentTarget; play("m" + m.uid, s); b.classList.toggle("on", playing === "m" + m.uid); }}, "▶ ", s.name) : null, s?.spotify && Spotify.parse(Spotify.page(s.spotify)) ? el("button", {class: "ab-song", onclick: () => spotify("m" + m.uid, Spotify.parse(Spotify.page(s.spotify)), a.n)}, "▶ Spotify") : null)); }
  return {node, stop, edit, use};
})();
