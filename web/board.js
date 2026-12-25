"use strict";
/* The whiteboards: strokes, text, pictures, maps and playing pieces, each one its own record so
   several people can draw and move things at once. A campaign can have as many boards as it likes
   ("wb:<id>"; things say which board they're on in b, and the first board has none).
   Things the Dungeon Master hides are kept as "dmw:<id>", which players are never sent. The fog that hides
   things by itself is in fog.js, tokens that know who they are in tokens.js, spell areas in areas.js. */
const Board = (() => {
  let bid = "", sel = null, act = null, ruler = null;
  let room = null, built = false, wrap, canvas, ctx, hint;
  let tool = "select", color = "#e8c07a", size = 4, paper = localStorage.getItem("sl.boardPaper") === "1";
  const view = {x: 0, y: 0, z: 1};
  const fogs = {cover: false, how: "brush", r: 1.5}; let hover = null, aiming = false, fogging = null, lasso = null, cardKey = "", cardOff = "", lastTurn = "";
  let drawing = null, panning = null, erasing = null, textBox = null;
  const pointers = new Map(); let pinch = null;
  const imgs = new Map(), shown = new Map(); // pictures by file; and the last one drawn for each map, until a new one is here
  const mine = [];

  const things = (room, bid) => { const out = []; if (!room) return out; for (const [k, v] of room.recs) if ((k.startsWith("w:") || k.startsWith("dmw:")) && v.d && !v.d.deleted && (v.d.b || "") === bid){ if (k[0] === "d"){ if (PX.isDM()) out.push({...v.d, id: k.slice(4), hid: 1}); } else out.push({...v.d, id: k.slice(2)}); }
    return out.sort((a, b) => rank(a) - rank(b) || (a.z || 0) - (b.z || 0)); };
  const rank = o => o.kind === "cover" ? 3 : o.kind === "tok" ? 2 : o.kind === "area" ? 1 : 0;
  const objs = () => things(room, bid);
  const keyOf = o => (o.hid ? "dmw:" : "w:") + o.id;
  const info = () => PX.get(room, "wb:" + (bid || "main")) || {name: "Main board"};
  const boards = () => [{id: "", name: "Main board", ...PX.get(room, "wb:main")}, ...PX.items(room, "wb").filter(b => b.id !== "main").sort((a, b) => (a.name || "").localeCompare(b.name || ""))].map(b => b.id === "main" ? {...b, id: ""} : b);
  const G = () => info().grid || 0; // the size of a square, 0 for no grid
  const FT = () => (G() || 70) / 5; // how many board units a foot is
  const bare = o => { const d = {...o}; for (const k of ["id", "hid", "mod", "by"]) delete d[k]; return d; };
  // write it down where it is
  const change = (o, ch) => Sync.put(room, keyOf(o), bare({...(room.get(keyOf(o)) || {}), ...ch})).then(render);
  /* Hide it from the players, or show it. The other record is emptied, so nothing of it is left behind. */
  async function relocate(o, hide, ch = {}){
    const d = bare({...(room.get(keyOf(o)) || o), ...ch}); if (!d.fg) delete d.fg; if (!hide){ if (Fog.isMap(room, o) && Fog.on(room, bid)) d.file = await Fog.flat(room, bid, {...o, ...ch}); else if (d.file) await PX.publish(d.file); }
    if (!!o.hid !== hide) await Sync.put(room, keyOf(o), {kind: o.kind, deleted: true}); await Sync.put(room, (hide ? "dmw:" : "w:") + o.id, d); render();
  }
  /* A change by hand. When it moves something of the Dungeon Master's into the fog, players must not get the new place first. */
  async function save(o, ch){
    if (!PX.isDM()) return change(o, ch); const n = {...o, ...ch}, want = Fog.hides(room, bid, n), was = want !== undefined && (!o.hid && want || o.hid && o.fg && !want);
    if (was) await relocate(o, want, {...ch, fg: want ? 1 : 0}); else await change(o, ch);
    if (was) DM.tell(room, DM.fight(room)); if (Fog.isMap(room, n)){ if (Fog.on(room, bid) && "tx" in ch || "w" in ch) await Fog.lay(room, bid, boundsOf(n)); Fog.settle(room, bid); }
  }
  const find = id => objs().find(o => o.id === id);
  const can = o => Tok.mayMove(room, o) && (PX.isDM() || !(Fog.on(room, bid) && o.map)); // may this person move or change it?
  const boxed = o => o.kind === "img" || o.kind === "tok" || o.kind === "cover";
  function open(id){ bid = id; sel = null; mine.length = 0; if (tool === "fog") tool = "select"; localStorage.setItem("sl.board:" + room.id, id); view.fresh = 1; toolbar(); setTimeout(render, 0); }
  async function boardMenu(){
    modal("Whiteboards", body => {
      const draw = () => body.replaceChildren(el("div", {class: "pick-list"}, ...boards().map(b => el("div", {class: "pick-row" + (b.id === bid ? " on" : "")},
        el("button", {class: "btn ghost", style: "flex:1;text-align:left", onclick: () => { closeModal(); open(b.id); }}, b.name || "Board"),
        el("button", {class: "btn small", onclick: async () => { const n = await askText("Rename whiteboard", b.name); if (n) await PX.patch(room, "wb:" + (b.id || "main"), {name: n}); boardMenu(); toolbar(); }}, "Rename"),
        b.id && (PX.isDM() || b.by === PX.uid()) ? el("button", {class: "btn small danger", onclick: async () => { if (!await ask(`Delete “${b.name}” and everything on it?`, "Delete it")) return boardMenu(); const was = bid; bid = b.id; for (const o of objs()) await Sync.put(room, keyOf(o), {kind: o.kind, deleted: true}); await PX.del(room, "wb:" + b.id); bid = was === b.id ? "" : was; open(bid); }}, "Delete") : null))),
        el("div", {class: "setrow start"}, el("button", {class: "btn primary", onclick: async () => { const n = await askText("New whiteboard", "", "Name"); if (!n) return; const id = randHex(6); await Sync.put(room, "wb:" + id, {name: n, by: PX.uid()}); open(id); }}, "+ New whiteboard")));
      draw();
    });
  }
  function gridMenu(){ modal("Grid", body => { let g = G() || 70; const go = v => PX.patch(room, "wb:" + (bid || "main"), {grid: v}).then(render);
    body.append(el("p", {class: "note"}, "Pieces snap to the squares, and the ruler counts 5 feet a square."), el("label", {class: "lab"}, "Size of a square"), el("input", {type: "range", min: 20, max: 200, value: g, style: "width:100%", oninput: e => { g = +e.target.value; go(g); }}),
      el("div", {class: "setrow start"}, el("button", {class: "btn primary", onclick: () => { go(g); closeModal(); }}, "Use the grid"), el("button", {class: "btn", onclick: () => { go(0); closeModal(); }}, "No grid"))); }); }
  /* ---- playing pieces: a hero, a monster, or any picture in a ring */
  const RINGS = ["#d2202c", "#3a86c8", "#3f9a55", "#d4a843", "#8a4bb0", "#e07b2c", "#e6dfe0", "#222226"];
  const nameRing = o => o.cmb || o.ref ? "#d2202c" : o.hero ? "#d4a843" : RINGS[0];
  function pieces(){
    const dm = PX.isDM();
    modal("Add a token", body => {
      let name = "", ring = RINGS[0], n = 1, hide = false, q = "", count = 1, fightToo = true; const here = objs(), heroes = Hero.all(room).filter(h => dm || Hero.canEdit(h)), on = h => here.some(o => o.hero === h.id), wait = dm ? DM.fight(room).list.filter(c => !here.some(o => c.pc ? o.hero === c.pc : o.cmb === c.id)) : [];
      const rings = el("div", {class: "ring-row"}), drawR = () => rings.replaceChildren(...RINGS.map(c => el("button", {class: "ring" + (c === ring ? " on" : ""), style: "background:" + c, "aria-label": "Ring colour", onclick: () => { ring = c; drawR(); }})));
      const plain = o => { closeModal(); return place([{size: n, ring, ...o}], hide); }, found = el("div", {class: "comp-list small"});
      const find = () => found.replaceChildren(...(q.length < 2 ? [] : Bestiary.all(room).filter(m => m.n.toLowerCase().includes(q)).slice(0, 30)).map(m => el("button", {class: "mon-row", onclick: async () => { closeModal(); if (fightToo){ const ids = await DM.addN(m, count, false, false); await bring(ids, hide); } else await place(Array.from({length: count}, (_, i) => ({name: count > 1 ? `${m.n} ${i + 1}` : m.n, ref: m.i})), hide); }}, el("span", {class: "mon-glyph sm"}, Bestiary.glyph(m.t)), el("span", {}, el("b", {}, m.n), el("small", {}, `${m.s} ${m.t}`)), el("em", {}, "CR " + crText(m.cr)))));
      drawR();
      body.append(...[heroes.length ? el("div", {class: "setrow"}, el("label", {class: "lab"}, dm ? "Heroes and companions" : "Your characters and companions"), heroes.filter(h => !h.npc && !on(h)).length > 1 ? el("button", {class: "btn small", onclick: () => { closeModal(); place(heroes.filter(h => (!h.npc || h.comp) && !on(h)).map(h => ({hero: h.id})), false); }}, "Add them all") : null) : null,
        heroes.length ? el("div", {class: "pick-list tokp"}, ...heroes.map(h => el("button", {class: "pick-row", disabled: on(h), title: on(h) ? "Already on this board" : "", onclick: () => { closeModal(); place([{hero: h.id}], hide && !!h.npc && !h.comp); }}, Hero.portrait(h), el("b", {}, h.name || "Hero"), on(h) ? el("small", {}, "on the map") : null))) : null,
        wait.length ? el("div", {class: "setrow"}, el("label", {class: "lab"}, `In the encounter, not on the map yet: ${wait.map(c => c.n).join(", ")}`), el("button", {class: "btn small primary", onclick: () => { closeModal(); bring(wait.map(c => c.id), hide); }}, "Add them all")) : null,
        dm ? el("label", {class: "lab"}, "A monster") : null, dm ? el("div", {class: "setrow start wrap"}, el("input", {class: "field", style: "flex:1;min-width:160px", placeholder: "Search monsters: goblin", "aria-label": "Search monsters", oninput: e => { q = e.target.value.trim().toLowerCase(); find(); }}), el("label", {class: "bd-n"}, "How many", el("input", {class: "field", type: "number", min: 1, max: 20, value: 1, onchange: e => { count = Math.max(1, Math.min(20, PX.num(e.target.value, 1))); }})), el("label", {class: "chk"}, el("input", {type: "checkbox", checked: true, onchange: e => { fightToo = e.target.checked; }}), "also into the encounter")) : null, dm ? found : null,
        el("label", {class: "lab"}, "Or any other piece"), el("div", {class: "setrow start wrap"}, el("input", {class: "field", style: "flex:1;min-width:140px", placeholder: "Name (Cart, Door 1)", oninput: e => name = e.target.value}), el("select", {class: "field", style: "width:auto", "aria-label": "Size", onchange: e => n = +e.target.value}, ...[[1, "Medium or small"], [.5, "Tiny"], [2, "Large"], [3, "Huge"], [4, "Gargantuan"]].map(([v, t]) => el("option", {value: v}, t)))), rings,
        el("div", {class: "setrow start wrap"}, el("button", {class: "btn", onclick: () => plain({name})}, "Add with its first letter"), el("button", {class: "btn", onclick: () => PX.pickPicture("Picture for the piece", id => plain({name, file: id}), {secret: dm})}, "Choose a picture…")),
        dm ? el("label", {class: "chk"}, el("input", {type: "checkbox", onchange: e => hide = e.target.checked}), "Hidden: only I see it until I reveal it") : null].filter(Boolean));
    }, {wide: true});
  }
  /* Put tokens down side by side near the middle of the view, each on squares that are still free.
     xs: {hero}, {cmb}, {ref} or a plain {name, file, ring}; size in squares */
  async function place(xs, hide){
    const c = center(), g = G() || 70, taken = objs().filter(o => o.kind === "tok").map(boundsOf), free = (x, y, w) => !taken.some(b => x < b.x + b.w - 1 && x + w > b.x + 1 && y < b.y + b.h - 1 && y + w > b.y + 1); let last = null;
    for (const x of xs){
      const h = x.hero && Hero.get(x.hero, room), m = x.ref && Bestiary.find(x.ref, room), w = g * (x.size || (h?.sb ? Tok.squares(h.sb.s) : m ? Tok.squares(m.s) : 1)); let at = null;
      // a square apart when there's room, so the names can be read
      for (const step of [2, 1]) for (let r = 0; r < 14 / step && !at; r++) for (let i = -r; i <= r && !at; i++) for (let j = -r; j <= r && !at; j++) if (Math.max(Math.abs(i), Math.abs(j)) === r){ const X = snap(c.x - w / 2) + i * g * step, Y = snap(c.y - w / 2) + j * g * step; if (free(X, Y, w)) at = {x: X, y: Y}; } at ||= {x: snap(c.x), y: snap(c.y)};
      taken.push({...at, w, h: w}); const d = {kind: "tok", ...at, w, h: w, ring: x.ring || nameRing(x), name: h ? h.name : x.name || "", file: h ? h.pic || "" : x.file || (m ? Bestiary.pic(m, room) : "")}; for (const k of ["hero", "cmb"]) if (x[k]) d[k] = x[k];
      last = randHex(8); if (x.ref && PX.isDM()) await Sync.put(room, "dmt:" + last, {ref: x.ref}); await put(d, last, !!hide);
    }
    if (last){ sel = xs.length === 1 ? last : null; tool = "select"; toolbar(); render(); } if (PX.isDM()) DM.tell(room, DM.fight(room));
  }
  // creatures from the encounter that aren't on this board yet
  async function bring(ids, hide){
    if (!built || !visible()){ PX.go("board"); await new Promise(r => setTimeout(r, 250)); } if (!built) return; const here = objs(), xs = DM.fight(room).list.filter(c => ids.includes(c.id) && !here.some(o => c.pc ? o.hero === c.pc : o.cmb === c.id));
    if (!xs.length) return toast("Everybody is on the map already."); await place(xs.map(c => c.pc ? {hero: c.pc} : {cmb: c.id, ref: c.ref, name: c.n}), hide);
  }
  const snap = v => G() ? Math.round(v / G()) * G() : round(v);
  function bringMap(){
    const dm = PX.isDM(); let foggy = false;
    modal("Put a map on the board", body => body.append(el("p", {class: "note"}, "It goes underneath everything and locks in place, so pieces move over it. Unlock it any time with the 🔒 button."), dm && !Fog.on(room, bid) ? el("label", {class: "chk"}, el("input", {type: "checkbox", onchange: e => { foggy = e.target.checked; }}), "Cover it with fog from the start") : "",
      el("div", {class: "setrow start wrap"}, el("button", {class: "btn primary", onclick: () => PX.pickPicture("Map picture", id => { closeModal(); addMap(id, 0, foggy); }, {secret: dm})}, icon("image"), "Import a map picture…")),
      el("label", {class: "lab"}, "Maps made here"), Maps.picker(async id => { closeModal(); try { toast("Drawing the map…"); const f = await Maps.flat(id, dm); await addMap(f.id, f.cell, f.fog || foggy); } catch (e){ toast(e.message, 5000); } })));
  }
  // fog: true to cover all of it, or a picture of the fog it already has
  async function addMap(file, cell, fog){
    let w = 1600, h = 1200; try { const im = await loadImg(await Sync.fileURL(room, file)); w = im.width; h = im.height; } catch {}
    const low = Math.min(0, ...objs().map(o => o.z || 0)) - 1, id = randHex(8), d = {kind: "img", map: 1, file, x: 0, y: 0, w, h, z: low, lock: 1}; if (cell) await PX.patch(room, "wb:" + (bid || "main"), {grid: cell});
    // under fog, players only ever get the picture with the fog painted in
    if (PX.isDM() && (fog || Fog.on(room, bid))){ toast("Laying the fog…"); await Fog.lay(room, bid, {x: 0, y: 0, w, h}, fog === true ? {all: true} : fog ? {pic: fog} : {}); d.file = await Fog.flat(room, bid, {...d, id}); } else await PX.publish(file);
    await put(d, id); toolbar(); setTimeout(fit, 100); return id;
  }
  const toWorld = (sx, sy) => ({x: (sx - view.x) / view.z, y: (sy - view.y) / view.z});
  const visible = () => built && !$("#boardView").hidden && $("#boardView").offsetParent !== null;

  function tb(t, title, inner){ return el("button", {"aria-pressed": tool === t, title, "aria-label": title, "data-tool": t, onclick: () => { tool = t; hover = null; if (t !== "select") sel = null; if (t === "area") SRD.load("spells").then(opts, () => {}); commitText(); toolbar(); canvas.style.cursor = cursorFor(); render(); }}, inner); }
  function cursorFor(){ return {select: "default", pen: "crosshair", marker: "crosshair", ruler: "crosshair", area: "crosshair", fog: "crosshair", eraser: "cell", text: "text", hand: "grab"}[tool]; }
  function toolbar(){
    const bar = $("#boardTools");
    bar.replaceChildren(
      el("button", {class: "bd-name", title: "Other whiteboards", onclick: boardMenu}, (info().name || "Board") + " ▾"),
      tb("select", "Select, move, resize and turn things", icon("move")), tb("pen", "Pen", icon("pen")), tb("marker", "Highlighter", el("span", {style:"font-weight:700;opacity:.7"}, "H")),
      tb("text", "Text: click where it goes", icon("text")), tb("eraser", "Eraser: touch what to remove", icon("eraser")),
      tb("ruler", "Ruler: drag to measure", "📏"), tb("area", "Spell area: a sphere, cone, line or cube to show who it reaches", "🔥"), PX.isDM() ? tb("fog", "Fog of war: cover the map, and clear it where the players go", "🌫") : null, tb("hand", "Pan around (or hold Space)", icon("hand")),
      el("span", {class:"sep"}),
      el("input", {type:"color", value: color, title:"Colour", oninput: e => color = e.target.value}),
      el("input", {type:"range", min:1, max:24, value: size, title:"Size", oninput: e => size = +e.target.value}),
      el("span", {class:"sep"}),
      el("button", {title:"Put a map underneath", "aria-label": "Put a map underneath", onclick: bringMap}, icon("map")),
      el("button", {title:"Add a playing piece", "aria-label": "Add a playing piece", onclick: pieces}, "♟"),
      el("button", {title:"Add a picture you can move, resize and turn", "aria-label": "Add a picture", onclick: () => PX.pickPicture("Add a picture", id => addImage({id}))}, icon("image")),
      el("button", {title:"Grid", "aria-label": "Grid", "aria-pressed": !!G(), onclick: gridMenu}, "#"),
      el("button", {title:"Undo your last mark", onclick: undo}, icon("undo")),
      el("button", {title:"Fit everything in view", onclick: fit}, "⤢"),
      el("button", {title: paper ? "Dark board" : "Paper board", onclick: () => { paper = !paper; localStorage.setItem("sl.boardPaper", paper ? "1" : "0"); wrap.classList.toggle("paper-bg", paper); toolbar(); render(); }}, paper ? "◐" : "◑"),
      el("button", {title:"Save as a picture", "aria-label": "Save as a picture", onclick: snapshot}, "⤓"),
      PX.isDM() ? el("button", {title:"Clear the whole board", onclick: clearAll}, icon("trash")) : "", PX.popBtn("board") || ""); opts();
  }
  /* the second row: what the chosen tool can do */
  function opts(){
    const bar = $("#boardOpts"); if (!bar || !room) return; const o = sel && find(sel), area = tool === "area" ? Area.now : o?.kind === "area" && can(o) ? o : null; if (bar.contains(document.activeElement) && /INPUT/.test(document.activeElement.tagName) && area === bar._area) return; bar._area = area; let xs = [];
    if (area) xs = Area.bar(area, ch => { if (tool === "area"){ Object.assign(Area.now, ch); localStorage.setItem("sl.area", JSON.stringify(Area.now)); opts(); render(); } else save(o, ch).then(() => { bar._area = null; opts(); }); });
    if (tool === "fog") xs = fogBar(); bar.hidden = !xs.length; bar.replaceChildren(...xs.filter(Boolean));
  }
  function fogBar(){
    const b = (t, title, fn, cls = "") => el("button", {class: "btn small " + cls, title, onclick: fn}, t), seg = (xs, on, fn) => el("div", {class: "seg"}, ...xs.map(([v, l]) => el("button", {"aria-pressed": on === v, onclick: () => { fn(v); opts(); }}, l)));
    if (!Fog.on(room, bid)) return [el("span", {class: "note"}, "Players won't see the map or any creature that's under the fog."), b("Cover the whole map", "Then clear it where the heroes are", () => fogOn(true), "primary"), b("Start with nothing covered", "Then paint fog where you want it", () => fogOn(false)), Fog.kept(room, bid) ? b("Bring back the last fog", "As it was when you turned it off", () => Fog.back(room, bid).then(toolbar)) : null];
    return [seg([[false, "☀ Clear"], [true, "🌫 Cover"]], fogs.cover, v => { fogs.cover = v; }), seg([["brush", "Brush"], ["box", "Box"], ["loop", "Free shape"]], fogs.how, v => { fogs.how = v; }),
      fogs.how === "brush" ? el("label", {class: "bd-n"}, "Size", el("input", {type: "range", min: .5, max: 8, step: .5, value: fogs.r, oninput: e => { fogs.r = +e.target.value; }})) : null, b("Undo", "Take back the last change to the fog", () => Fog.undo(room, bid)), b("Cover all", "", () => Fog.fill(room, bid, true)), b("Clear all", "", () => Fog.fill(room, bid, false)), b("Turn the fog off", "Players see everything on this board again", async () => { if (await ask("Players will see the whole map and everything on it that you didn't hide yourself.", "Turn it off")){ await Fog.off(room, bid); toolbar(); } })];
  }
  // the fog lies over the maps, or over everything there is when there's no map
  async function fogOn(all){
    const list = objs(), maps = list.filter(o => o.map || (o.kind === "img" && o.lock)), from = maps.length ? maps : list, c = center(), g = G() || 70; let x0 = c.x - g * 12, y0 = c.y - g * 9, x1 = c.x + g * 12, y1 = c.y + g * 9; if (maps.length){ x0 = y0 = Infinity; x1 = y1 = -Infinity; }
    for (const o of from){ const b = boundsOf(o); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    await Fog.lay(room, bid, {x: x0, y: y0, w: x1 - x0, h: y1 - y0}, {all}); for (const o of list.filter(o => o.kind === "cover")){ const b = boundsOf(o); await Fog.shape(room, bid, true, [{x: b.x, y: b.y}, {x: b.x + b.w, y: b.y}, {x: b.x + b.w, y: b.y + b.h}, {x: b.x, y: b.y + b.h}]); await Sync.put(room, keyOf(o), {kind: "cover", deleted: true}); }
    fogs.cover = !all; toolbar(); render();
  }
  function build(){
    const v = $("#boardView");
    canvas = el("canvas"); hint = el("div", {class:"board-hint"}, "Paste or drop pictures here · scroll to zoom");
    wrap = el("div", {class:"board-wrap" + (paper ? " paper-bg" : ""), tabindex: 0}, canvas, el("div", {class: "tok-turn", id: "tokTurn", hidden: true}), el("div", {id: "tokCard"}), hint);
    try { Object.assign(Area.now, JSON.parse(localStorage.getItem("sl.area") || "{}")); } catch {}
    v.replaceChildren(el("div", {class:"board-tools", id:"boardTools"}), el("div", {class: "board-opts", id: "boardOpts", hidden: true}), wrap, el("div", {class: "board-sel", id: "boardSel", hidden: true}));
    ctx = canvas.getContext("2d");
    toolbar(); canvas.style.cursor = cursorFor(); for (const n of ["heroes", "items", "spells", "rules", ...(PX.isDM() ? ["monsters"] : [])]) SRD.load(n).then(() => render(), () => {});
    canvas.addEventListener("pointerleave", () => { if (hover){ hover = null; render(); } });
    canvas.addEventListener("pointerdown", down); canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", e => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * .0015)); }, {passive: false});
    wrap.addEventListener("dragover", e => e.preventDefault());
    wrap.addEventListener("drop", e => { e.preventDefault(); const r = canvas.getBoundingClientRect(); for (const f of e.dataTransfer.files) if (f.type.startsWith("image/")) uploadAndPlace(f, toWorld(e.clientX - r.left, e.clientY - r.top)); });
    new ResizeObserver(() => render()).observe(wrap);
    document.addEventListener("paste", e => {
      if (!visible() || e.target.closest?.("input,textarea,[contenteditable]")) return;
      const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith("image/"));
      const text = e.clipboardData?.getData("text/plain");
      if (files.length){ e.preventDefault(); files.forEach(f => uploadAndPlace(f)); }
      else if (text){ e.preventDefault(); const c = center(); put({kind: "text", x: c.x - 100, y: c.y, text: text.slice(0, 4000), color, fs: 18 + size * 2}); }
    });
    let spaceHeld = false, prevTool;
    addEventListener("keydown", e => { if (visible() && e.code === "Space" && !e.target.closest("input,textarea,[contenteditable]") && !spaceHeld){ spaceHeld = true; prevTool = tool; tool = "hand"; canvas.style.cursor = "grab"; e.preventDefault(); } });
    addEventListener("keydown", e => { if (!visible() || !sel || e.target.closest("input,textarea,select,[contenteditable]") || $("#overlay").firstChild) return; const o = find(sel); if (!o) return;
      if (e.key === "Delete" || e.key === "Backspace"){ e.preventDefault(); remove(o); }
      if (!can(o)) return; const d = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[e.key]; if (d && !o.lock){ e.preventDefault(); const g = G() || 5; save(o, {tx: (o.tx || 0) + d[0] * g, ty: (o.ty || 0) + d[1] * g}); } });
    addEventListener("keyup", e => { if (e.code === "Space" && spaceHeld){ spaceHeld = false; tool = prevTool; canvas.style.cursor = cursorFor(); } });
    built = true;
  }
  const center = () => toWorld(canvas.clientWidth / 2, canvas.clientHeight / 2);
  function zoomAt(sx, sy, f){ const z = Math.min(6, Math.max(.15, view.z * f)); const w = toWorld(sx, sy); view.z = z; view.x = sx - w.x * z; view.y = sy - w.y * z; render(); }

  async function put(o, id = randHex(8), hide = false){
    o = {...o, z: o.z || Date.now(), author: Me.name, own: PX.uid(), ...(PX.isDM() ? {dm: 1} : {})}; if (bid) o.b = bid; if (!hide && PX.isDM() && Fog.hides(room, bid, o)){ hide = true; o.fg = 1; } if (!hide && o.file && !o.map) await PX.publish(o.file);
    await Sync.put(room, (hide ? "dmw:" : "w:") + id, o);
    if (o.author === Me.name && !o.deleted && !mine.includes(id)) mine.push(id);
    render(); return id;
  }
  async function undo(){ if (tool === "fog" && Fog.on(room, bid)) return Fog.undo(room, bid); while (mine.length){ const id = mine.pop(); const cur = room.get("w:" + id); if (cur && !cur.deleted){ await Sync.put(room, "w:" + id, {...cur, deleted: true}); render(); return; } } toast("Nothing of yours to undo here."); }
  async function clearAll(){ const all = objs(); if (!all.length) return; if (!await ask("Clear the whole board for everyone in the room?", "Clear it")) return; for (const o of all) await Sync.put(room, keyOf(o), {kind: o.kind, deleted: true}); sel = null; render(); }
  async function uploadAndPlace(f, at){
    try {
      const meta = await PX.upload(f);
      await addImage(meta, at);
    } catch (e){ toast(e.message); }
  }
  async function addImage(f, at){
    let w = 320, h = 240;
    try { const u = await Sync.thumbURL(room, f.id, 1200); const im = await loadImg(u); const k = Math.min(1, 420 / Math.max(im.width, im.height)); w = im.width * k; h = im.height * k; } catch {}
    const c = at || center();
    sel = await put({kind: "img", file: f.id, x: c.x - w / 2, y: c.y - h / 2, w, h}); tool = "select"; toolbar(); render();
  }
  const loadImg = u => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
  function imgFor(id){
    let e = imgs.get(id);
    if (!e){ e = {img: null}; imgs.set(id, e); Sync.thumbURL(room, id, 2600).then(loadImg).then(i => { e.img = i; render(); }).catch(() => { imgs.delete(id); }); }
    return e.img;
  }

  /* ---- drawing */
  function pathOf(pts){
    ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
    if (pts.length === 2){ ctx.lineTo(pts[0] + .1, pts[1]); return; }
    for (let i = 2; i < pts.length - 2; i += 2){ const mx = (pts[i] + pts[i + 2]) / 2, my = (pts[i + 1] + pts[i + 3]) / 2; ctx.quadraticCurveTo(pts[i], pts[i + 1], mx, my); }
    ctx.lineTo(pts[pts.length - 2], pts[pts.length - 1]);
  }
  function textLines(o){ return String(o.text || "").split("\n"); }
  function textBox_(o){
    ctx.font = `${o.fs || 20}px "EB Garamond", Georgia, serif`;
    const lines = textLines(o), lh = (o.fs || 20) * 1.25;
    const w = Math.max(...lines.map(l => ctx.measureText(l).width), 10);
    return {x: o.x + (o.tx || 0), y: o.y + (o.ty || 0), w, h: lh * lines.length, lh};
  }
  function drawObj(o){
    ctx.save(); ctx.translate(o.tx || 0, o.ty || 0);
    if (o.kind === "path" && o.pts?.length){
      ctx.strokeStyle = o.color; ctx.lineWidth = o.w; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.globalAlpha = o.alpha || 1;
      pathOf(o.pts); ctx.stroke();
    } else if (o.kind === "text"){
      ctx.translate(-(o.tx || 0), -(o.ty || 0));
      const b = textBox_(o); ctx.fillStyle = o.color; ctx.textBaseline = "top";
      textLines(o).forEach((l, i) => ctx.fillText(l, b.x, b.y + i * b.lh));
    } else if (o.kind === "cover"){ ctx.globalAlpha = PX.isDM() ? .55 : 1; ctx.fillStyle = "#0b090d"; ctx.fillRect(o.x, o.y, o.w, o.h); if (PX.isDM()){ ctx.strokeStyle = "#c8323f"; ctx.lineWidth = 2 / view.z; ctx.strokeRect(o.x, o.y, o.w, o.h); }
    } else if (o.kind === "tok"){ drawTok(o);
    } else if (o.kind === "area"){ ctx.translate(-(o.tx || 0), -(o.ty || 0)); Area.draw(ctx, o, FT(), G(), view.z);
    } else if (o.kind === "img"){
      if (o.hid) ctx.globalAlpha = .5; if (o.r){ ctx.translate(o.x + o.w / 2, o.y + o.h / 2); ctx.rotate(o.r); ctx.translate(-o.x - o.w / 2, -o.y - o.h / 2); }
      const file = Fog.srcOf(room, o), im = imgFor(file) || shown.get(o.id)?.im; if (im && imgs.get(file)?.img){ const was = shown.get(o.id); if (was?.file !== file){ shown.set(o.id, {file, im}); if (was && !room.get("f:" + was.file)?.size && !room.get("dmf:" + was.file)?.size){ imgs.delete(was.file); Sync.forget(room, was.file); } } }
      if (im) ctx.drawImage(im, o.x, o.y, o.w, o.h);
      else { ctx.fillStyle = "rgba(255,255,255,.06)"; ctx.fillRect(o.x, o.y, o.w, o.h); ctx.strokeStyle = "rgba(255,255,255,.25)"; ctx.strokeRect(o.x, o.y, o.w, o.h); }
    }
    ctx.restore();
  }
  // a hero's token shows the picture on their sheet, so it changes along with it
  const drawTok = o => { const x = Tok.info(room, o), file = x.h ? x.pic : o.file; Tok.draw(ctx, o, x, file ? imgFor(file) : null, view.z); };
  function drawGrid(W, H){ const g = G(); if (!g || g * view.z < 6) return; ctx.strokeStyle = paper ? "rgba(40,20,10,.4)" : "rgba(255,255,255,.26)"; ctx.lineWidth = 1 / view.z; const a = toWorld(0, 0), b = toWorld(W, H); ctx.beginPath(); for (let x = Math.ceil(a.x / g) * g; x < b.x; x += g){ ctx.moveTo(x, a.y); ctx.lineTo(x, b.y); } for (let y = Math.ceil(a.y / g) * g; y < b.y; y += g){ ctx.moveTo(a.x, y); ctx.lineTo(b.x, y); } ctx.stroke(); }
  function drawSel(o){
    if (o.kind === "area"){ if (o.sh !== "sphere" && can(o)){ const p = Area.tip(o, FT()), k = 8 / view.z; ctx.fillStyle = "#ffd76a"; ctx.strokeStyle = "#1b1006"; ctx.lineWidth = 2 / view.z; ctx.beginPath(); ctx.arc(p.x, p.y, k, 0, 7); ctx.fill(); ctx.stroke(); } ctx.save(); ctx.strokeStyle = "#ffd76a"; ctx.lineWidth = 1.5 / view.z; ctx.setLineDash([6 / view.z, 5 / view.z]); Area.path(ctx, o, FT()); ctx.stroke(); ctx.restore(); return; }
    const b = boundsOf(o); ctx.save(); ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.rotate(o.r || 0); ctx.strokeStyle = "#ffd76a"; ctx.lineWidth = 2 / view.z; ctx.setLineDash([6 / view.z, 4 / view.z]); ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h); ctx.setLineDash([]);
    if (boxed(o) && !o.lock && can(o)){ const k = 7 / view.z; ctx.fillStyle = "#ffd76a"; ctx.fillRect(b.w / 2 - k, b.h / 2 - k, k * 2, k * 2); if (o.kind === "img"){ ctx.beginPath(); ctx.moveTo(0, -b.h / 2); ctx.lineTo(0, -b.h / 2 - 26 / view.z); ctx.stroke(); ctx.beginPath(); ctx.arc(0, -b.h / 2 - 26 / view.z, k, 0, 7); ctx.fill(); } }
    ctx.restore();
  }
  function boundsOf(o){
    if (boxed(o)) return {x: o.x + (o.tx || 0), y: o.y + (o.ty || 0), w: o.w, h: o.h}; if (o.kind === "text") return textBox_(o); if (o.kind === "area") return Area.bounds(o, FT());
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < (o.pts || []).length; i += 2){ x0 = Math.min(x0, o.pts[i]); x1 = Math.max(x1, o.pts[i]); y0 = Math.min(y0, o.pts[i + 1]); y1 = Math.max(y1, o.pts[i + 1]); } return {x: x0 + (o.tx || 0), y: y0 + (o.ty || 0), w: x1 - x0, h: y1 - y0};
  }
  // the pointer, turned the way the thing is turned: which handle is it on?
  function handleAt(o, p){ if (o?.kind === "area" && o.sh !== "sphere" && can(o)){ const q = Area.tip(o, FT()); return Math.hypot(p.x - q.x, p.y - q.y) < 15 / view.z ? "aim" : ""; } if (!o || !boxed(o) || o.lock || !can(o)) return ""; const b = boundsOf(o), a = -(o.r || 0), dx = p.x - b.x - b.w / 2, dy = p.y - b.y - b.h / 2, x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a), t = 15 / view.z;
    if (Math.hypot(x - b.w / 2, y - b.h / 2) < t) return "size"; if (o.kind === "img" && Math.hypot(x, y + b.h / 2 + 26 / view.z) < t) return "turn"; return ""; }
  let selKey = "";
  function selBar(){
    const bar = $("#boardSel"), o = sel && find(sel); if (!bar) return; opts(); const hits = o?.kind === "area" ? Area.caught(o, FT(), G(), objs().filter(t => t.kind === "tok")) : [], key = o ? [o.id, o.lock, o.hid, o.fg, o.vis, o.kind, o.name, PX.isDM(), Fog.on(room, bid), hits.map(t => t.id)].join("|") : ""; if (key === selKey) return; selKey = key; bar.hidden = !o; if (!o) return bar.replaceChildren();
    const b = (t, title, fn, cls = "") => el("button", {class: "btn small " + cls, title, onclick: fn}, t), zs = objs().map(x => x.z || 0), free = can(o), open = free && !o.lock, who = o.kind === "tok" && (o.hero || o.cmb);
    bar.replaceChildren(...[el("b", {}, o.name || {img: o.map ? "Map" : "Picture", tok: "Piece", text: "Text", path: "Drawing", cover: "Cover", area: "Spell area"}[o.kind]),
      o.kind === "area" ? el("span", {class: "bd-hits"}, hits.length ? "Reaches " + hits.map(t => Tok.info(room, t).name || "a piece").join(", ") : "Reaches nobody") : null, o.kind === "area" && PX.isDM() && hits.length ? b("💥 Deal damage…", "Roll saves and damage for everybody in it", () => Area.strike(room, o, hits), "primary") : null,
      !free ? null : b(o.lock ? "🔒 Unlock" : "🔓 Lock", "Locked things can't be moved by accident", () => save(o, {lock: o.lock ? 0 : 1})), open ? b("To front", "On top of the others", () => save(o, {z: Date.now()})) : null, open ? b("To back", "Under the others", () => save(o, {z: Math.min(...zs) - 1})) : null,
      o.kind === "tok" && !who && free ? b("Name", "Change its name", async () => { const n = await askText("Name this piece", o.name || ""); if (n != null) save(o, {name: n}); }) : null, o.kind === "tok" && open ? el("select", {class: "field bd-size", "aria-label": "Size", title: "Size", onchange: e => { const w = +e.target.value * (G() || 70); save(o, {w, h: w}); }}, ...[[.5, "Tiny"], [1, "Medium or small"], [2, "Large"], [3, "Huge"], [4, "Gargantuan"]].map(([v, t]) => el("option", {value: v, selected: Math.abs(o.w / (G() || 70) - v) < .3}, t))) : null, open && o.kind !== "cover" && !o.hero && !o.map && (!o.cmb || PX.isDM()) ? b("Copy", "Make another", async () => { const c = {...o}; for (const k of ["id", "hid", "mod", "by", "z"]) delete c[k]; const g = G() || 24, m = (o.name || "").match(/^(.*?)(\d+)$/); if (m) c.name = m[1] + (+m[2] + 1); if (o.cmb){ const e = DM.fight(room).list.find(x => x.id === o.cmb), mon = e?.ref && Bestiary.find(e.ref, room); delete c.cmb; if (mon){ const [nid] = await DM.addN(mon, 1, !!e.hide, false); c.cmb = nid; c.name = DM.fight(room).list.find(x => x.id === nid)?.n || c.name; } } sel = await put({...c, tx: (o.tx || 0) + g, ty: (o.ty || 0) + g}, undefined, !!o.hid); render(); }) : null,
      PX.isDM() && o.kind !== "cover" ? b(o.hid ? "👁 Reveal" : "Hide", o.hid ? "Let the players see it" : "Only you will see it", async () => { await relocate(o, !o.hid, {fg: 0, vis: o.hid && Fog.on(room, bid) ? 1 : 0}); DM.tell(room, DM.fight(room)); }) : null, o.fg ? el("span", {class: "bd-hits"}, "In the fog: players don't see it") : null,
      open ? b("Remove", "Take it off the board (Delete)", () => remove(o), "danger") : null].filter(Boolean));
  }
  const remove = async o => { if (!can(o)) return toast("Only whoever plays it, or the Dungeon Master, can take it away."); if (o.lock) return toast("It's locked. Unlock it first."); sel = null; await Sync.put(room, keyOf(o), {kind: o.kind, deleted: true}); if (PX.isDM()){ for (const p of ["dmt:", "dmsrc:"]) if (PX.get(room, p + o.id)) await PX.del(room, p + o.id); if (o.cmb || o.hero) DM.tell(room, DM.fight(room)); } render(); };
  function snapshot(){ const was = sel; sel = null; render(); canvas.toBlob(b => download(safeName(info().name || "whiteboard") + ".png", b, "image/png")); sel = was; }
  function render(){
    if (!visible() || !room) return; if (view.fresh && objs().length){ view.fresh = 0; return fit(); }
    const dpr = Math.min(devicePixelRatio || 1, 2), W = wrap.clientWidth, H = wrap.clientHeight;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)){ canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    // dot grid
    const step = 40 * view.z; if (step > 12){ ctx.fillStyle = paper ? "rgba(90,60,30,.18)" : "rgba(255,255,255,.07)";
      for (let x = view.x % step; x < W; x += step) for (let y = view.y % step; y < H; y += step) ctx.fillRect(x - 1, y - 1, 2, 2); }
    ctx.setTransform(dpr * view.z, 0, 0, dpr * view.z, dpr * view.x, dpr * view.y);
    const live = o => act && act.id === o.id ? {...o, ...act.ch} : o, dm = PX.isDM(), foggy = Fog.on(room, bid), above = o => o.kind === "tok" || !!(o.own && !o.dm), list = objs(); let grid = false, lit = false, named = false; const names = () => { named = true; for (const o of list) if (o.kind === "tok") Tok.label(ctx, live(o), Tok.info(room, o), view.z); }; if (foggy && !dm) list.sort((a, b) => above(a) - above(b));
    for (const o of list){ if (!grid && !(o.map || (o.kind === "img" && o.lock))){ grid = true; drawGrid(W, H); } if (foggy && !lit && (dm ? rank(o) : above(o))){ lit = true; Fog.draw(ctx, room, bid, dm ? .6 : 1); } if (o.kind === "cover" && !named) names(); drawObj(live(o)); }
    if (!named) names();
    if (!grid) drawGrid(W, H); if (foggy && !lit) Fog.draw(ctx, room, bid, dm ? .6 : 1);
    if (hover) Area.draw(ctx, {...Area.now, ...hover}, FT(), G(), view.z); if (lasso){ ctx.save(); ctx.strokeStyle = "#ffd76a"; ctx.lineWidth = 2 / view.z; ctx.setLineDash([6 / view.z, 4 / view.z]); ctx.beginPath(); for (const p of lasso) ctx.lineTo(p.x, p.y); ctx.closePath(); ctx.stroke(); ctx.restore(); }
    if (drawing) drawObj(drawing);
    const so = sel && list.find(o => o.id === sel); if (sel && !so) sel = null; if (so) drawSel(live(so)); selBar(); card(so && live(so)); turnRing(list.map(live));
    if (ruler){ const {a, b} = ruler, g = G() || 70, sq = G() ? Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / g : Math.hypot(b.x - a.x, b.y - a.y) / g, t = Math.round(sq) * 5 + " ft"; ctx.strokeStyle = "#ffd76a"; ctx.lineWidth = 3 / view.z; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.font = `700 ${18 / view.z}px system-ui,sans-serif`; ctx.fillStyle = "rgba(8,5,8,.85)"; ctx.fillRect(b.x + 10 / view.z, b.y - 28 / view.z, ctx.measureText(t).width + 14 / view.z, 25 / view.z); ctx.fillStyle = "#ffd76a"; ctx.textBaseline = "top"; ctx.fillText(t, b.x + 17 / view.z, b.y - 25 / view.z); }
    hint.hidden = objs().length > 0;
  }
  /* ---- the card for the chosen token, and the ring around the one whose turn it is */
  function card(o){
    const box = $("#tokCard"); if (!box) return; if (!o || o.kind !== "tok" || cardOff === o.id){ if (box.firstChild) box.replaceChildren(); cardKey = ""; if (!o) cardOff = ""; return; } if (cardOff) cardOff = "";
    { const b = boundsOf(o), W = canvas.clientWidth; box.classList.toggle("left", W > 660 && (b.x + b.w) * view.z + view.x > W - 316); } // never on top of the token it's about
    const key = [o.id, o.cmb, o.hero, o.name, o.hid, PX.isDM(), PX.rev(room, "cs", "cl", "wp", "cc", "dme", "dmt", "dmm", "dmx", "ini"), !!SRD.monsters, !!SRD.items].join("|"); if (key === cardKey) return; if (PX.busy){ setTimeout(render, 90); return; } cardKey = key;
    const acts = []; if (PX.isDM() && Tok.info(room, o).turn) acts.push(el("button", {class: "btn small primary", onclick: () => DM.next()}, "Next turn ›"));
    PX.keep(box, () => { const n = Tok.card(room, find(o.id) || o, () => { cardOff = o.id; cardKey = ""; box.replaceChildren(); }, acts); box.replaceChildren(n || ""); });
  }
  function turnRing(list){
    const r = $("#tokTurn"), o = list.find(o => o.kind === "tok" && Tok.info(room, o).turn); r.hidden = !o; if (!o){ lastTurn = ""; return; } const b = boundsOf(o), pad = b.w * view.z < 34 ? 2 : 5; r.style.cssText = `left:${b.x * view.z + view.x - pad}px;top:${b.y * view.z + view.y - pad}px;width:${b.w * view.z + pad * 2}px;height:${b.h * view.z + pad * 2}px`; r.classList.toggle("small", b.w * view.z < 34);
    // a new turn, off the screen: the Dungeon Master's view goes there
    if (lastTurn !== o.id){ const was = lastTurn; lastTurn = o.id; if (was && PX.isDM() && !act && !panning) look(o); }
  }
  // bring something into view, if it isn't already
  function look(o, always){ const b = boundsOf(o), X = (b.x + b.w / 2) * view.z + view.x, Y = (b.y + b.h / 2) * view.z + view.y, W = canvas.clientWidth, H = canvas.clientHeight; if (!always && X > 40 && Y > 40 && X < W - 40 && Y < H - 40) return; view.x += W / 2 - X; view.y += H / 2 - Y; render(); }
  // somebody in the turn order was clicked: show their token
  function findTok(cmb, pc){ if (!visible()) return; const o = objs().find(o => o.kind === "tok" && (pc ? o.hero === pc : o.cmb === cmb)); if (!o) return; tool = "select"; sel = o.id; toolbar(); look(o); render(); }
  const middle = o => { const b = o.kind === "area" ? {x: o.x + (o.tx || 0), y: o.y + (o.ty || 0), w: 0, h: 0} : boundsOf(o); return {x: b.x + b.w / 2, y: b.y + b.h / 2}; };
  // where a spell area starts: a corner or the middle of a square, whichever is nearer
  const pin = p => { const g = G(); return g ? {x: Math.round(p.x / g * 2) * g / 2, y: Math.round(p.y / g * 2) * g / 2} : {x: round(p.x), y: round(p.y)}; };

  function hit(p, skipLocked){
    const list = objs();
    for (let i = list.length - 1; i >= 0; i--){
      const o = list[i], tx = o.tx || 0, ty = o.ty || 0, tol = 8 / view.z;
      if (skipLocked && o.lock) continue;
      if (boxed(o)){ const a = -(o.r || 0), dx = p.x - o.x - tx - o.w / 2, dy = p.y - o.y - ty - o.h / 2; if (Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= o.w / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= o.h / 2 && (o.kind !== "cover" || PX.isDM())) return o; }
      if (o.kind === "area" && Area.has(o, FT(), p.x, p.y)) return o;
      if (o.kind === "text"){ const b = textBox_(o); if (p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol) return o; }
      if (o.kind === "path"){
        const pts = o.pts, r = o.w / 2 + tol;
        for (let j = 0; j < pts.length - 2; j += 2){
          const ax = pts[j] + tx, ay = pts[j + 1] + ty, bx = pts[j + 2] + tx, by = pts[j + 3] + ty;
          const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / L));
          if (Math.hypot(p.x - ax - t * dx, p.y - ay - t * dy) <= r) return o;
        }
        if (pts.length === 2 && Math.hypot(p.x - pts[0] - tx, p.y - pts[1] - ty) <= r) return o;
      }
    }
    return null;
  }
  function pos(e){ const r = canvas.getBoundingClientRect(); return {sx: e.clientX - r.left, sy: e.clientY - r.top}; }
  function down(e){
    canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, pos(e));
    if (pointers.size === 2){ if (fogging) Fog.commit(room, bid); fogging = lasso = hover = null; drawing = act = ruler = panning = null; const [a, b] = [...pointers.values()]; pinch = {d: Math.hypot(a.sx - b.sx, a.sy - b.sy), cx: (a.sx + b.sx) / 2, cy: (a.sy + b.sy) / 2}; render(); return; }
    const {sx, sy} = pos(e), p = toWorld(sx, sy);
    if (tool === "hand" || e.button === 1){ panning = {sx, sy, vx: view.x, vy: view.y}; canvas.style.cursor = "grabbing"; return; }
    if (tool === "pen" || tool === "marker"){ drawing = {kind: "path", pts: [round(p.x), round(p.y)], color, w: tool === "marker" ? size * 4 : size, alpha: tool === "marker" ? .35 : 1}; return; }
    if (tool === "eraser"){ erasing = new Set(); eraseAt(p); return; }
    if (tool === "ruler"){ const g = G(), m = g ? {x: (Math.floor(p.x / g) + .5) * g, y: (Math.floor(p.y / g) + .5) * g} : p; ruler = {a: m, b: m}; render(); return; }
    if (tool === "area"){ hover = {...pin(p), a: hover?.a || 0}; aiming = true; render(); return; }
    if (tool === "fog"){ if (!Fog.on(room, bid)) return toast("Choose how the fog starts first, in the bar above."); if (fogs.how === "brush"){ fogging = Fog.brush(room, bid, fogs.cover, fogs.r * (G() || 70) / 2); fogging?.(p); render(); } else lasso = [p]; return; }
    if (tool === "select"){
      const cur = sel && find(sel), h = handleAt(cur, p); if (h){ act = {id: cur.id, o: cur, h, ch: {}}; return; }
      const o = hit(p, true) || hit(p); sel = o ? o.id : null;
      if (o && !o.lock && can(o)) act = {id: o.id, o, h: "move", p, ch: {}}; else panning = {sx, sy, vx: view.x, vy: view.y};
      render(); return;
    }
    if (tool === "text"){ e.preventDefault(); pointers.delete(e.pointerId); const o = hit(p); openText(o && o.kind === "text" ? o : null, p, sx, sy); }
  }
  function move(e){
    if (tool === "area" && !pointers.size && e.pointerType === "mouse"){ const {sx, sy} = pos(e); hover = {...pin(toWorld(sx, sy)), a: Area.now.a || 0}; render(); return; }
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, pos(e));
    if (pinch && pointers.size === 2){
      const [a, b] = [...pointers.values()], d = Math.hypot(a.sx - b.sx, a.sy - b.sy), cx = (a.sx + b.sx) / 2, cy = (a.sy + b.sy) / 2;
      view.x += cx - pinch.cx; view.y += cy - pinch.cy; zoomAt(cx, cy, d / pinch.d); pinch = {d, cx, cy}; return;
    }
    const {sx, sy} = pos(e), p = toWorld(sx, sy);
    if (panning){ view.x = panning.vx + sx - panning.sx; view.y = panning.vy + sy - panning.sy; render(); return; }
    if (ruler){ const g = G(); ruler.b = g ? {x: (Math.floor(p.x / g) + .5) * g, y: (Math.floor(p.y / g) + .5) * g} : p; render(); return; }
    if (aiming){ if (Area.now.sh === "sphere") hover = pin(p); else if (Math.hypot(p.x - hover.x, p.y - hover.y) * view.z > 8) hover = {...hover, a: angle(hover, p, e)}; render(); return; }
    if (fogging){ fogging(p); render(); return; }
    if (lasso){ if (fogs.how === "box"){ const a = lasso[0], g = G(), lo = v => g ? Math.floor(v / g) * g : v, hi = v => g ? Math.ceil(v / g) * g : v, x0 = lo(Math.min(a.x, p.x)), x1 = hi(Math.max(a.x, p.x)), y0 = lo(Math.min(a.y, p.y)), y1 = hi(Math.max(a.y, p.y)); lasso = [a, {x: x0, y: y0}, {x: x1, y: y0}, {x: x1, y: y1}, {x: x0, y: y1}]; lasso.box = 1; } else lasso.push(p); render(); return; }
    if (act){ const o = act.o, b = boundsOf(o), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      if (act.h === "move") act.ch = {tx: (o.tx || 0) + p.x - act.p.x, ty: (o.ty || 0) + p.y - act.p.y};
      else if (act.h === "aim") act.ch = {a: angle({x: o.x + (o.tx || 0), y: o.y + (o.ty || 0)}, p, e)};
      else if (act.h === "turn"){ let a = Math.atan2(p.y - cy, p.x - cx) + Math.PI / 2; if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; act.ch = {r: a}; }
      else { // the corner opposite the one you drag stays where it is
        const a = o.r || 0, fx = cx - (b.w / 2) * Math.cos(a) + (b.h / 2) * Math.sin(a), fy = cy - (b.w / 2) * Math.sin(a) - (b.h / 2) * Math.cos(a), dx = p.x - fx, dy = p.y - fy; let w = Math.max(12, dx * Math.cos(a) + dy * Math.sin(a)), h = Math.max(12, -dx * Math.sin(a) + dy * Math.cos(a));
        if (o.kind !== "cover" && !e.altKey){ const k = Math.max(w / o.w, h / o.h); w = o.w * k; h = o.h * k; } if (o.kind === "tok" && G()) w = h = Math.max(G() / 2, Math.round(w / G()) * G());
        const nx = fx + (w / 2) * Math.cos(a) - (h / 2) * Math.sin(a), ny = fy + (w / 2) * Math.sin(a) + (h / 2) * Math.cos(a); act.ch = {w, h, x: nx - w / 2 - (o.tx || 0), y: ny - h / 2 - (o.ty || 0)}; }
      render(); return; }
    if (drawing){ const pts = drawing.pts, lx = pts[pts.length - 2], ly = pts[pts.length - 1]; if (Math.hypot(p.x - lx, p.y - ly) * view.z > 1.5){ pts.push(round(p.x), round(p.y)); render(); } return; }
    if (erasing){ eraseAt(p); return; }
  }
  async function up(e){
    pointers.delete(e.pointerId);
    if (pinch){ if (pointers.size < 2) pinch = null; return; }
    if (panning){ panning = null; canvas.style.cursor = cursorFor(); return; }
    if (ruler){ ruler = null; render(); return; }
    if (aiming){ aiming = false; const d = {kind: "area", ...Area.now, ...hover}; hover = null; Area.now.a = d.a || 0; tool = "select"; toolbar(); canvas.style.cursor = cursorFor(); for (const k of Object.keys(d)) if (d[k] === "") delete d[k]; sel = await put(d); render(); return; }
    if (fogging){ fogging = null; await Fog.commit(room, bid); return; }
    if (lasso){ const pts = lasso.box ? lasso.slice(1) : lasso; lasso = null; if (pts.length > 3) await Fog.shape(room, bid, fogs.cover, pts); render(); return; }
    if (act){ const a = act; let ch = a.ch; if (!Object.keys(ch).length || (a.h === "move" && Math.hypot(ch.tx - (a.o.tx || 0), ch.ty - (a.o.ty || 0)) * view.z < 2)){ act = null; render(); return; }
      if (a.h === "move" && a.o.kind === "area"){ const q = pin({x: a.o.x + ch.tx, y: a.o.y + ch.ty}); ch = {tx: q.x - a.o.x, ty: q.y - a.o.y}; }
      if (a.h === "move" && a.o.kind === "tok" && G()) ch = {tx: snap(a.o.x + ch.tx) - a.o.x, ty: snap(a.o.y + ch.ty) - a.o.y};
      await save(a.o, ch); if (act === a) act = null; render(); return; }
    if (drawing){ const d = drawing; drawing = null; if (d.pts.length >= 2) await put(d); else render(); return; }
    if (erasing){ erasing = null; return; }
  }
  const angle = (o, p, e) => { const a = Math.atan2(p.y - o.y, p.x - o.x); return e.shiftKey ? Math.round(a / (Math.PI / 12)) * Math.PI / 12 : Math.round(a * 1000) / 1000; };
  const round = v => Math.round(v * 10) / 10;
  function eraseAt(p){ const o = hit(p, true); if (o && can(o) && !erasing.has(o.id)){ erasing.add(o.id); Sync.put(room, keyOf(o), {kind: o.kind, deleted: true}).then(render); } }
  function openText(existing, p, sx, sy){
    commitText();
    const ta = el("textarea", {class:"board-text", placeholder:"Type, then click away", style:`left:${sx}px;top:${sy}px;color:${existing?.color || color};font-size:${Math.max(14, (existing?.fs || 18 + size * 2) * view.z)}px`});
    if (existing){ const b = textBox_(existing); ta.value = existing.text; ta.style.left = (b.x * view.z + view.x) + "px"; ta.style.top = (b.y * view.z + view.y) + "px"; }
    wrap.append(ta); ta.focus(); setTimeout(() => ta.focus(), 0);
    textBox = {ta, existing, p};
    ta.addEventListener("keydown", e => { if (e.key === "Escape"){ textBox = null; ta.remove(); } if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) commitText(); });
    ta.addEventListener("blur", () => setTimeout(commitText, 100));
  }
  async function commitText(){
    if (!textBox) return; const {ta, existing, p} = textBox; textBox = null; const text = ta.value.replace(/\s+$/, ""); ta.remove();
    if (existing){ if (text !== existing.text) await Sync.put(room, "w:" + existing.id, text ? {...existing, text, id: undefined} : {kind: "text", deleted: true}); render(); return; }
    if (text) await put({kind: "text", x: round(p.x), y: round(p.y), text, color, fs: 18 + size * 2});
  }
  function fit(){
    const list = objs(); if (!list.length){ view.x = 0; view.y = 0; view.z = 1; render(); return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const o of list){
      const b = boundsOf(o);
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
    const W = canvas.clientWidth, H = canvas.clientHeight, pad = 30;
    view.z = Math.min(1.25, Math.max(.15, Math.min((W - pad * 2) / Math.max(1, x1 - x0), (H - pad * 2) / Math.max(1, y1 - y0))));
    view.x = (W - (x1 - x0) * view.z) / 2 - x0 * view.z; view.y = (H - (y1 - y0) * view.z) / 2 - y0 * view.z; render();
  }
  return {
    mount(r){ if (room !== r){ room = r; imgs.clear(); shown.clear(); mine.length = 0; sel = act = null; selKey = ""; bid = localStorage.getItem("sl.board:" + r.id) || ""; if (bid && !PX.get(r, "wb:" + bid)) bid = ""; view.x = view.y = 0; view.z = 1; view.fresh = 1; } if (!built && r.feature("board")) build(); else if (built) toolbar(); render(); Fog.settle(r, bid); },
    show(){ if (!built && room) build(); setTimeout(render, 0); },
    render(){ if (!act && !drawing) render(); },
    addImage(f){ if (!built) build(); setTimeout(() => addImage(f), 30); },
    addMap(file, cell, fog){ if (!built) build(); setTimeout(() => addMap(file, cell, fog).catch(e => toast(e.message, 5000)), 60); },
    open, fit, bring, find: findTok, things, middle, relocate, change, state: () => ({bid, sel, tool, view, objs: objs()}),
  };
})();
