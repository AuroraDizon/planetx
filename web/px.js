"use strict";
/* Planet X: what the game tabs share.

   Each tab is a small module: PX.tab({id, name, icon, prefixes, render(view, room)}). It's drawn
   again when a record it shows changes (by key prefix) or when its own state does, and never while
   you're in the middle of a click. Boxes with a data-f name keep the cursor over a redraw. */
const PX = {
  tabs: {}, order: [], revs: {}, busy: false, stale: new Set(),
  /* ---- who's running the game */
  get asPlayer(){ return localStorage.getItem("sl.asPlayer") === "1"; },
  isDM(){ return !!Server.isMod() && !this.asPlayer; },
  roleName(u){ const r = typeof u === "string" ? u : u?.role; return r === "admin" ? "Dungeon Master (runs the server)" : r === "dm" ? "Dungeon Master" : "Player"; },
  uid(){ return Me.acct || "local"; },
  // everyone at the table, as the server knows them: id → name and picture
  people(room = R()){
    const out = new Map();
    for (const p of room.profiles()) if (p.acct) out.set(p.acct, {id: p.acct, name: p.name, avatar: p.avatar, pid: p.pid});
    for (const m of room.members || []) if (m.id && !out.has(m.id)) out.set(m.id, {id: m.id, name: m.display || m.name || "Someone", avatar: m.avatar || ""});
    return out;
  },
  personName(id, room = R()){ return id === this.uid() ? Me.name : this.people(room).get(id)?.name || "Someone"; },

  /* ---- records */
  bump(room, k){ const i = k.indexOf(":"), p = room.id + "|" + (i < 0 ? k : k.slice(0, i)); this.revs[p] = (this.revs[p] || 0) + 1; },
  rev(room, ...pre){ return pre.map(p => this.revs[room.id + "|" + p] || 0).join(","); },
  items(room, pre){ return room ? docItems(room, pre + ":") : []; },
  get(room, k){ const d = room?.get(k); return d && !d.deleted ? d : null; },
  // records whose only copy matters now ("dj:now"): keep what's there, change these fields
  async patch(room, k, change){ const cur = this.get(room, k) || {}; const d = {...cur, ...(typeof change === "function" ? change(cur) : change)}; delete d.mod; delete d.by; return Sync.put(room, k, d); },
  del(room, k){ return Sync.put(room, k, {deleted: true}); },

  /* ---- tabs */
  tab(t){
    this.tabs[t.id] = t; this.order.push(t.id);
    const use = icon(t.icon), mk = attr => { const b = el("button", {class: "btn", hidden: true, [attr]: t.id}); b.append(use.cloneNode(true), t.short || t.name); return b; };
    $("#sideTabs").append(mk("data-side")); $("#tabs").append(mk("data-view"));
    $("#sidePanel").append(el("div", {class: "sideview pxview", id: t.id + "View", hidden: true}));
    t.view = $("#" + t.id + "View");
    TAB_DEFAULT.push(t.id); TAB_DEFAULT.sort((a, b) => TAB_ORDER.indexOf(a) - TAB_ORDER.indexOf(b)); TAB_NAMES[t.id] = t.name; SERVER_FEATURE[t.id] = t.feature ?? t.id;
  },
  mount(feats){ const list = $("#tabs"); list.classList.toggle("many", feats.length > 5); },
  allowed(id, room){ const t = this.tabs[id]; return !!t && !isVault(room) && (!t.dm || this.isDM()) && (room.meta.features || {})[id] !== false; },
  shown(id){ const v = this.tabs[id]?.view; return !!v && !v.hidden && v.offsetParent !== null; },
  render(id, force){
    const t = this.tabs[id], room = R(); if (!t || !room || t.view.hidden) return;
    const key = room.id + "|" + this.rev(room, ...(t.prefixes || [])) + "|" + this.isDM() + "|" + (t.key ? t.key() : "");
    if (!force && t.view._key === key) return;
    if (this.busy && !force){ this.stale.add(id); return; }
    t.view._key = key;
    this.keep(t.view, () => t.render(t.view, room));
  },
  redraw(id){ if (this.tabs[id]) this.render(id, true); },
  // draw again without losing the place: scroll, the cursor and what's half typed
  keep(root, draw){
    const a = document.activeElement, f = a && root.contains(a) ? a.dataset.f : "", half = f ? {v: a.value, s: a.selectionStart, e: a.selectionEnd, dirty: a.value !== a.defaultValue} : null;
    const typing = a && root.contains(a) && !f && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !/^(checkbox|range|button|color)$/.test(a.type) || (a && root.contains(a) && a.isContentEditable);
    if (typing){ const id = Object.keys(this.tabs).find(i => this.tabs[i].view === root); if (id){ root._key = ""; a.addEventListener("blur", () => setTimeout(() => this.render(id), 60), {once: true}); return; } }
    const sc = [...root.querySelectorAll("[data-scroll]")].map(n => [n.dataset.scroll, n.scrollTop, n.scrollLeft]), top = root.scrollTop;
    draw();
    root.scrollTop = top;
    for (const [k, t, l] of sc){ const n = root.querySelector(`[data-scroll="${CSS.escape(k)}"]`); if (n){ n.scrollTop = t; n.scrollLeft = l; } }
    if (f){ const n = root.querySelector(`[data-f="${CSS.escape(f)}"]`); if (n){ n.focus({preventScroll: true}); if (half.dirty) n.value = half.v; try { n.setSelectionRange(half.s, half.e); } catch {} } }
  },
  changed(room, k){
    this.bump(room, k); if (room !== R()) return;
    clearTimeout(this.t); this.t = setTimeout(() => this.renderShown(), 40);
  },
  renderShown(){ for (const id of this.order) if (this.shown(id)) this.render(id); },
  popBtn(){ return null; }, // one button for every tab sits at the end of the tab row (#popTabBtn)
  head(id, title, ...right){ return el("div", {class: "px-head"}, el("h2", {}, title), el("div", {class: "px-tools"}, ...right.filter(Boolean), this.popBtn(id))); },
  go(id){ if (innerWidth >= 900) setSide(id); else setView(id); },
  empty(text, ...more){ return el("div", {class: "px-empty"}, el("p", {}, text), ...more); },

  /* ---- pictures */
  // a picture from this device, made small enough to send, stored with the campaign
  async upload(file, {secret = false, max = 2400} = {}){
    let f = file;
    if (/^image\/(png|jpe?g|webp|bmp)$/.test(file.type) && file.size > 900000) f = await this.shrink(file, max);
    return Sync.upload(R(), f, null, {hidden: true, ...(secret ? {secret: true} : {})});
  },
  async shrink(file, max){
    const b = await createImageBitmap(file), k = Math.min(1, max / Math.max(b.width, b.height)), c = el("canvas");
    c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(b, 0, 0, c.width, c.height); b.close();
    const blob = await new Promise(r => c.toBlob(r, "image/webp", .88));
    return new File([blob], (file.name || "picture").replace(/\.\w+$/, "") + ".webp", {type: "image/webp"});
  },
  pickImages(fn, many = true){ const i = el("input", {type: "file", accept: "image/*", multiple: many}); i.onchange = () => i.files.length && fn([...i.files]); i.click(); },
  // choose a picture already in the campaign, or a new one from this device
  pickPicture(title, fn, {secret = false} = {}){
    const room = R(); let q = "";
    modal(title, body => {
      const grid = el("div", {class: "px-pics"});
      const all = () => { const seen = new Set(), out = [];
        for (const g of this.items(room, "ga")) if (g.file && !seen.has(g.file)){ seen.add(g.file); out.push({id: g.file, name: g.title || "Gallery picture"}); }
        for (const f of room.list("f:")) if (isImg(f) && !f.deleted && !seen.has(f.id)){ seen.add(f.id); out.push({id: f.id, name: f.name}); }
        return out; };
      const draw = () => { const xs = all().filter(x => x.name.toLowerCase().includes(q)).slice(0, 120);
        grid.replaceChildren(...xs.map(x => el("button", {class: "px-pic", title: x.name, onclick: () => { closeModal(); fn(x.id); }}, fileImg(room, x.id, {}, {thumb: 320, lazy: true}), el("span", {}, x.name))), xs.length ? null : el("p", {class: "note"}, "No pictures in this campaign yet.")); };
      body.append(el("div", {class: "setrow"}, el("button", {class: "btn primary", onclick: () => this.pickImages(async ([f]) => { try { toast("Adding the picture…"); const m = await this.upload(f, {secret}); closeModal(); fn(m.id); } catch (e){ toast(e.message, 5000); } }, false)}, icon("image"), "From this device…"),
        el("input", {class: "field", placeholder: "Search pictures", style: "flex:1", oninput: e => { q = e.target.value.toLowerCase(); draw(); }})), grid);
      draw();
    }, {wide: true});
  },
  pic(id, attrs = {}, thumb = 480){ return fileImg(R(), id, {loading: "lazy", ...attrs}, {thumb, lazy: true}); },
  // give players a picture only the DM had
  async publish(id){ const r = R(), s = r.get("dmf:" + id); if (s && !r.get("f:" + id)){ const f = {...s}; delete f.secret; delete f.mod; delete f.by; await Sync.put(r, "f:" + id, f); } return id; },
  show(id, title){ if (R().get("f:" + id) || R().get("dmf:" + id)) this.look(id, title); },
  look(id, title){
    $("#pxLook")?.remove(); const im = fileImg(R(), id, {alt: title || ""}); const box = el("div", {id: "pxLook", onclick: () => box.remove()}, im, title ? el("p", {}, title) : null); document.body.append(box);
  },
  // text with **bold** and line breaks (the rules text), dice in it can be clicked
  rich(text, label = ""){
    const box = el("div", {class: "rich"});
    for (const line of String(text || "").split("\n")){
      if (!line.trim()) continue;
      const p = el("p");
      for (const [i, part] of line.split("**").entries()) p.append(i % 2 ? el("b", {}, part) : this.diceIn(part, label));
      box.append(p);
    }
    return box;
  },
  diceIn(text, label){
    const f = document.createDocumentFragment(); let i = 0;
    for (const m of text.matchAll(/\b\d*d\d+(?:\s*[+−-]\s*\d+)?\b/g)){
      f.append(text.slice(i, m.index)); const ex = m[0].replace("−", "-").replace(/\s/g, "");
      f.append(el("button", {class: "inl-roll", title: "Roll " + ex, onclick: e => { e.stopPropagation(); Dice.roll(ex, {label}); }}, m[0])); i = m.index + m[0].length;
    }
    f.append(text.slice(i)); return f;
  },
  num: (v, d = 0) => { const n = parseInt(v); return isFinite(n) ? n : d; },
  sign: n => (n >= 0 ? "+" : "−") + Math.abs(n),
  field(key, value, on, attrs = {}){ return el("input", {class: "field", "data-f": key, value: value ?? "", ...attrs, onchange: e => on(e.target.value), onkeydown: e => { if (e.key === "Enter") e.target.blur(); }}); },
  area(key, value, on, attrs = {}){ const t = el("textarea", {class: "field", "data-f": key, ...attrs, onchange: e => on(e.target.value)}); t.defaultValue = value || ""; return t; },
};
// never redraw between pressing a button and letting go: the click would be lost
addEventListener("pointerdown", () => { PX.busy = true; }, true);
for (const e of ["pointerup", "pointercancel"]) addEventListener(e, () => setTimeout(() => { PX.busy = false; const s = [...PX.stale]; PX.stale.clear(); s.forEach(id => PX.shown(id) && PX.render(id)); }, 30), true);

/* ---- the rules data (SRD 5.2.1), loaded when it's first needed */
const SRD = {
  got: {},
  async load(name){
    if (!this.got[name]) this.got[name] = (async () => { const r = await fetch("/srd/" + name + ".json"); if (!r.ok) throw new Error("The rules data didn't load."); return this[name] = await r.json(); })().catch(e => { delete this.got[name]; throw e; });
    return this.got[name];
  },
  // draw a tab again once the data is here
  need(id, ...names){ const miss = names.filter(n => !this[n]); if (miss.length) Promise.all(miss.map(n => this.load(n))).then(() => PX.redraw(id), e => toast(e.message)); return !miss.length; },
  monster(i){ return (this.monsters || []).find(m => m.i === i); },
  spell(n){ return (this.spells || []).find(s => s.n === n); },
  cond(n){ return (this.rules?.conditions || []).find(c => c.n === n); },
};
const ABILITIES = [["str", "Strength"], ["dex", "Dexterity"], ["con", "Constitution"], ["int", "Intelligence"], ["wis", "Wisdom"], ["cha", "Charisma"]];
const CONDITIONS = ["Blinded", "Charmed", "Deafened", "Frightened", "Grappled", "Incapacitated", "Invisible", "Paralyzed", "Petrified", "Poisoned", "Prone", "Restrained", "Stunned", "Unconscious"];
const COND_ICON = {Blinded: "🙈", Charmed: "💗", Deafened: "🔇", Frightened: "😱", Grappled: "🤼", Incapacitated: "💫", Invisible: "👻", Paralyzed: "⚡", Petrified: "🗿", Poisoned: "🤢", Prone: "⬇️", Restrained: "⛓️", Stunned: "😵", Unconscious: "💤", Exhaustion: "🥱", Concentrating: "🔮"};
const SKILLS = [["Acrobatics", "dex"], ["Animal Handling", "wis"], ["Arcana", "int"], ["Athletics", "str"], ["Deception", "cha"], ["History", "int"], ["Insight", "wis"], ["Intimidation", "cha"], ["Investigation", "int"], ["Medicine", "wis"], ["Nature", "int"], ["Perception", "wis"], ["Performance", "cha"], ["Persuasion", "cha"], ["Religion", "int"], ["Sleight of Hand", "dex"], ["Stealth", "dex"], ["Survival", "wis"]];
const abMod = s => Math.floor((PX.num(s, 10) - 10) / 2);
const profFor = lvl => 2 + Math.floor((Math.max(1, lvl) - 1) / 4);
/* the group's own conditions ("Hexed", "Seasick"): cc:<id> {n, ic, d}. Everyone at the table can add one, and
   it then sits next to the usual ones in every list. */
const Conds = {
  own(room = R()){ return PX.items(room, "cc").filter(c => c.n).sort((a, b) => a.n.localeCompare(b.n)); },
  find(n, room = R()){ return this.own(room).find(c => c.n === n); },
  names(room = R()){ return [...CONDITIONS, ...this.own(room).map(c => c.n)]; },
  icon(n){ return COND_ICON[n] || this.find(n)?.ic || "•"; },
  ICONS: ["✴️", "🔥", "❄️", "☠️", "🩸", "🌀", "🕸️", "🌙", "☀️", "🌊", "🪶", "🛡️", "⏳", "🎭", "🧠", "🐸", "🍺", "🍀", "👁️", "🪄"],
  // then: called with the name once it's kept, or with nothing after deleting it
  edit(c, then = () => {}){ const back = n => { closeModal(); then(n); };
    modal(c ? "Change " + c.n : "Your own condition", b => { let fx = null, ic = c?.ic || this.ICONS[0]; const n = el("input", {class: "field", placeholder: "Hexed", maxlength: 40, value: c?.n || "", disabled: !!c}), d = el("textarea", {class: "field", rows: 4, placeholder: "What it does, so everyone can look it up"}), row = el("div", {class: "ic-row"}); d.value = c?.d || "";
      const draw = () => row.replaceChildren(...this.ICONS.map(x => el("button", {class: "btn icon", "aria-pressed": x === ic, "aria-label": "Icon " + x, onclick: () => { ic = x; draw(); }}, x))); draw();
      b.append(el("label", {class: "lab"}, "Name"), n, el("label", {class: "lab"}, "Icon"), row, el("label", {class: "lab"}, "What it does"), d, el("label", {class: "lab"}, "What it changes on the sheet of whoever has it"), Kit.fxEditor(c?.fx, x => { fx = x; }), el("p", {class: "note"}, "Everyone in this campaign can see it and use it."),
        el("div", {class: "setrow"}, c ? el("button", {class: "btn danger", onclick: async () => { await PX.del(R(), "cc:" + c.id); back(); }}, "Delete") : el("span"), el("button", {class: "btn primary", onclick: async () => { const name = n.value.trim(); if (!name) return n.focus(); if (!c && this.names().some(x => x.toLowerCase() === name.toLowerCase())) return toast("There's already a condition with that name.");
          await PX.patch(R(), "cc:" + (c?.id || randHex(6)), {n: name, ic, d: d.value.trim(), ...(fx ? {fx} : {}), ...(c ? {} : {who: PX.uid()})}); back(name); }}, "Save"))); if (!c) n.focus(); }, {wide: true}); },
};
function condPopup(name){
  const own = Conds.find(name); if (own) return modal(`${own.ic} ${own.n}`, b => b.append(own.d ? PX.rich(own.d, own.n) : el("p", {class: "note"}, "Nobody has written down what this one does yet."), PX.isDM() || own.who === PX.uid() ? el("div", {class: "setrow end"}, el("button", {class: "btn", onclick: () => Conds.edit(own)}, "Change it")) : ""));
  SRD.load("rules").then(() => { const c = SRD.cond(name); modal((COND_ICON[name] || "") + " " + name, b => b.append(PX.rich(c ? c.d : "No rules text for this one."), srdNote())); }, e => toast(e.message));
}
const srdNote = () => el("p", {class: "note srd-note"}, "Rules text: SRD 5.2.1, Wizards of the Coast, CC-BY-4.0.");

/* the usual order of the tabs: the game first */
TAB_DEFAULT.splice(0, TAB_DEFAULT.length, "note", "diary", "board", "read", "watch", "forum", "files");
const TAB_ORDER = ["dm", "story", "sheets", "abilities", "armory", "maps", "board", "monsters", "gallery", "party", "read", "note", "diary", "watch", "forum", "files"];
