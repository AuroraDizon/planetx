"use strict";
/* The whiteboards: strokes, text, pictures, maps and playing pieces, each one its own record so
   several people can draw and move things at once. A campaign can have as many boards as it likes
   ("wb:<id>"; things say which board they're on in b, and the first board has none).
   Things the Dungeon Master hides are kept as "dmw:<id>", which players are never sent. */
const Board = (() => {
  let bid = "", sel = null, act = null, ruler = null;
  let room = null, built = false, wrap, canvas, ctx, hint;
  let tool = "select", color = "#e8c07a", size = 4, paper = localStorage.getItem("sl.boardPaper") === "1";
  const view = {x: 0, y: 0, z: 1};
  let drawing = null, panning = null, erasing = null, textBox = null;
  const pointers = new Map(); let pinch = null;
  const imgs = new Map(); const mine = [];

  const objs = () => { const out = []; if (!room) return out; for (const [k, v] of room.recs) if ((k.startsWith("w:") || k.startsWith("dmw:")) && v.d && !v.d.deleted && (v.d.b || "") === bid){ if (k[0] === "d"){ if (PX.isDM()) out.push({id: k.slice(4), hid: 1, ...v.d}); } else out.push({id: k.slice(2), ...v.d}); }
    return out.sort((a, b) => (a.kind === "cover") - (b.kind === "cover") || (a.z || 0) - (b.z || 0)); };
  const keyOf = o => (o.hid ? "dmw:" : "w:") + o.id;
  const info = () => PX.get(room, "wb:" + (bid || "main")) || {name: "Main board"};
  const boards = () => [{id: "", name: "Main board", ...PX.get(room, "wb:main")}, ...PX.items(room, "wb").filter(b => b.id !== "main").sort((a, b) => (a.name || "").localeCompare(b.name || ""))].map(b => b.id === "main" ? {...b, id: ""} : b);
  const G = () => info().grid || 0; // the size of a square, 0 for no grid
  const save = (o, ch) => { const cur = room.get(keyOf(o)) || {}; const d = {...cur, ...ch}; delete d.mod; delete d.by; delete d.id; delete d.hid; return Sync.put(room, keyOf(o), d).then(render); };
  const find = id => objs().find(o => o.id === id);
  const boxed = o => o.kind === "img" || o.kind === "tok" || o.kind === "cover";
  function open(id){ bid = id; sel = null; mine.length = 0; localStorage.setItem("sl.board:" + room.id, id); toolbar(); setTimeout(fit, 0); }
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
  function pieces(){
    modal("Add a piece", body => {
      let name = "", ring = RINGS[0], n = 1, hide = false; const heroes = Hero.all(room);
      const rings = el("div", {class: "ring-row"}), drawR = () => rings.replaceChildren(...RINGS.map(c => el("button", {class: "ring" + (c === ring ? " on" : ""), style: "background:" + c, "aria-label": "Ring colour", onclick: () => { ring = c; drawR(); }})));
      const add = async o => { closeModal(); const c = center(), g = G() || 70, w = g * n; await put({kind: "tok", x: snap(c.x - w / 2), y: snap(c.y - w / 2), w, h: w, ring, ...o}, undefined, hide); };
      drawR();
      body.append(...(heroes.length ? [el("label", {class: "lab"}, "Heroes"), el("div", {class: "pick-list tokp"}, ...heroes.map(h => el("button", {class: "pick-row", onclick: () => add({name: h.name, file: h.pic || "", hero: h.id, ring: "#d4a843"})}, Hero.portrait(h), el("b", {}, h.name || "Hero"))))] : []),
        el("label", {class: "lab"}, "Or make one"), el("div", {class: "setrow start wrap"}, el("input", {class: "field", placeholder: "Name (Goblin 1)", oninput: e => name = e.target.value}), el("select", {class: "field", style: "width:auto", onchange: e => n = +e.target.value}, ...[[1, "Medium or small"], [2, "Large"], [3, "Huge"], [4, "Gargantuan"]].map(([v, t]) => el("option", {value: v}, t)))), rings,
        PX.isDM() ? el("label", {class: "check"}, el("input", {type: "checkbox", onchange: e => hide = e.target.checked}), " Hidden: only I see it until I reveal it") : null,
        el("div", {class: "setrow start wrap"}, el("button", {class: "btn primary", onclick: () => add({name})}, "Add with its first letter"), el("button", {class: "btn", onclick: () => PX.pickPicture("Picture for the piece", id => add({name, file: id}))}, "Choose a picture…")));
    });
  }
  const snap = v => G() ? Math.round(v / G()) * G() : round(v);
  function bringMap(){
    modal("Put a map on the board", body => body.append(el("p", {class: "note"}, "It goes underneath everything and locks in place, so pieces move over it. Unlock it any time with the 🔒 button."),
      el("div", {class: "setrow start wrap"}, el("button", {class: "btn primary", onclick: () => PX.pickPicture("Map picture", id => { closeModal(); addMap(id); })}, icon("image"), "Import a map picture…")),
      el("label", {class: "lab"}, "Maps made here"), Maps.picker(async id => { closeModal(); try { toast("Drawing the map…"); const f = await Maps.flat(id); addMap(f.id, f.cell); } catch (e){ toast(e.message, 5000); } })));
  }
  async function addMap(file, cell){
    let w = 1600, h = 1200; try { const im = await loadImg(await Sync.fileURL(room, file)); w = im.width; h = im.height; } catch {}
    const low = Math.min(0, ...objs().map(o => o.z || 0)) - 1; const id = await put({kind: "img", map: 1, file, x: 0, y: 0, w, h, z: low, lock: 1}); if (cell) await PX.patch(room, "wb:" + (bid || "main"), {grid: cell}); setTimeout(fit, 100); return id;
  }
  const toWorld = (sx, sy) => ({x: (sx - view.x) / view.z, y: (sy - view.y) / view.z});
  const visible = () => built && !$("#boardView").hidden && $("#boardView").offsetParent !== null;

  function tb(t, title, inner){ return el("button", {"aria-pressed": tool === t, title, "aria-label": title, "data-tool": t, onclick: () => { tool = t; if (t !== "select") sel = null; commitText(); toolbar(); canvas.style.cursor = cursorFor(); render(); }}, inner); }
  function cursorFor(){ return {select: "default", pen: "crosshair", marker: "crosshair", ruler: "crosshair", cover: "crosshair", eraser: "cell", text: "text", hand: "grab"}[tool]; }
  function toolbar(){
    const bar = $("#boardTools");
    bar.replaceChildren(
      el("button", {class: "bd-name", title: "Other whiteboards", onclick: boardMenu}, (info().name || "Board") + " ▾"),
      tb("select", "Select, move, resize and turn things", icon("move")), tb("pen", "Pen", icon("pen")), tb("marker", "Highlighter", el("span", {style:"font-weight:700;opacity:.7"}, "H")),
      tb("text", "Text: click where it goes", icon("text")), tb("eraser", "Eraser: touch what to remove", icon("eraser")),
      tb("ruler", "Ruler: drag to measure", "📏"), PX.isDM() ? tb("cover", "Cover up part of the map: drag a box, erase it to reveal", "▦") : null, tb("hand", "Pan around (or hold Space)", icon("hand")),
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
      PX.isDM() ? el("button", {title:"Clear the whole board", onclick: clearAll}, icon("trash")) : "", PX.popBtn("board") || "");
  }
  function build(){
    const v = $("#boardView");
    canvas = el("canvas"); hint = el("div", {class:"board-hint"}, "Paste or drop pictures here · scroll to zoom");
    wrap = el("div", {class:"board-wrap" + (paper ? " paper-bg" : ""), tabindex: 0}, canvas, hint);
    v.replaceChildren(el("div", {class:"board-tools", id:"boardTools"}), wrap, el("div", {class: "board-sel", id: "boardSel", hidden: true}));
    ctx = canvas.getContext("2d");
    toolbar(); canvas.style.cursor = cursorFor();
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
      const d = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[e.key]; if (d && !o.lock){ e.preventDefault(); const g = G() || 5; save(o, {tx: (o.tx || 0) + d[0] * g, ty: (o.ty || 0) + d[1] * g}); } });
    addEventListener("keyup", e => { if (e.code === "Space" && spaceHeld){ spaceHeld = false; tool = prevTool; canvas.style.cursor = cursorFor(); } });
    built = true;
  }
  const center = () => toWorld(canvas.clientWidth / 2, canvas.clientHeight / 2);
  function zoomAt(sx, sy, f){ const z = Math.min(6, Math.max(.15, view.z * f)); const w = toWorld(sx, sy); view.z = z; view.x = sx - w.x * z; view.y = sy - w.y * z; render(); }

  async function put(o, id = randHex(8), hide = false){
    o = {...o, z: o.z || Date.now(), author: Me.name}; if (bid) o.b = bid;
    await Sync.put(room, (hide ? "dmw:" : "w:") + id, o);
    if (o.author === Me.name && !o.deleted && !mine.includes(id)) mine.push(id);
    render(); return id;
  }
  async function undo(){ while (mine.length){ const id = mine.pop(); const cur = room.get("w:" + id); if (cur && !cur.deleted){ await Sync.put(room, "w:" + id, {...cur, deleted: true}); render(); return; } } toast("Nothing of yours to undo here."); }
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
    if (room.get("dmf:" + f.id)) await PX.publish(f.id); sel = await put({kind: "img", file: f.id, x: c.x - w / 2, y: c.y - h / 2, w, h}); tool = "select"; toolbar(); render();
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
    } else if (o.kind === "img"){
      if (o.hid) ctx.globalAlpha = .5; if (o.r){ ctx.translate(o.x + o.w / 2, o.y + o.h / 2); ctx.rotate(o.r); ctx.translate(-o.x - o.w / 2, -o.y - o.h / 2); }
      const im = imgFor(o.file);
      if (im) ctx.drawImage(im, o.x, o.y, o.w, o.h);
      else { ctx.fillStyle = "rgba(255,255,255,.06)"; ctx.fillRect(o.x, o.y, o.w, o.h); ctx.strokeStyle = "rgba(255,255,255,.25)"; ctx.strokeRect(o.x, o.y, o.w, o.h); }
    }
    ctx.restore();
  }
  function drawTok(o){
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2, q = o.w * .46, im = o.file ? imgFor(o.file) : null, hero = o.hero && Hero.live(o.hero, room), down = hero && hero.hp === 0;
    if (o.hid) ctx.globalAlpha = .5;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = o.w * .1 * view.z; ctx.shadowOffsetY = o.w * .04 * view.z; ctx.fillStyle = o.ring || "#d2202c"; ctx.beginPath(); ctx.arc(cx, cy, q, 0, 7); ctx.fill(); ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, q * .87, 0, 7); ctx.clip(); ctx.fillStyle = "#1c1318"; ctx.fillRect(o.x, o.y, o.w, o.h);
    if (im){ const m = Math.min(im.width, im.height), t = Math.max(0, (im.height - m) * .15); ctx.drawImage(im, (im.width - m) / 2, t, m, m, cx - q, cy - q, q * 2, q * 2); }
    else { ctx.fillStyle = "#fdf8f6"; ctx.font = `700 ${o.w * .46}px "EB Garamond",Georgia,serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; const num = (o.name || "").match(/\d+$/); ctx.fillText((o.name || "?").trim().charAt(0).toUpperCase() + (num ? num[0] : ""), cx, cy + o.w * .03); }
    if (down){ ctx.fillStyle = "rgba(90,0,8,.62)"; ctx.fillRect(o.x, o.y, o.w, o.h); } ctx.restore();
    if (o.name && o.w * view.z > 34){ const fs = Math.max(11 / view.z, o.w * .16); ctx.font = `600 ${fs}px system-ui,sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "top"; const w = ctx.measureText(o.name).width + fs * .8; ctx.fillStyle = "rgba(8,5,8,.78)"; ctx.fillRect(cx - w / 2, o.y + o.h, w, fs * 1.4); ctx.fillStyle = "#fff"; ctx.fillText(o.name, cx, o.y + o.h + fs * .2); }
    ctx.textAlign = "left";
  }
  function drawGrid(W, H){ const g = G(); if (!g || g * view.z < 6) return; ctx.strokeStyle = paper ? "rgba(40,20,10,.4)" : "rgba(255,255,255,.26)"; ctx.lineWidth = 1 / view.z; const a = toWorld(0, 0), b = toWorld(W, H); ctx.beginPath(); for (let x = Math.ceil(a.x / g) * g; x < b.x; x += g){ ctx.moveTo(x, a.y); ctx.lineTo(x, b.y); } for (let y = Math.ceil(a.y / g) * g; y < b.y; y += g){ ctx.moveTo(a.x, y); ctx.lineTo(b.x, y); } ctx.stroke(); }
  function drawSel(o){
    const b = boundsOf(o); ctx.save(); ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.rotate(o.r || 0); ctx.strokeStyle = "#ffd76a"; ctx.lineWidth = 2 / view.z; ctx.setLineDash([6 / view.z, 4 / view.z]); ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h); ctx.setLineDash([]);
    if (boxed(o) && !o.lock){ const k = 7 / view.z; ctx.fillStyle = "#ffd76a"; ctx.fillRect(b.w / 2 - k, b.h / 2 - k, k * 2, k * 2); if (o.kind === "img"){ ctx.beginPath(); ctx.moveTo(0, -b.h / 2); ctx.lineTo(0, -b.h / 2 - 26 / view.z); ctx.stroke(); ctx.beginPath(); ctx.arc(0, -b.h / 2 - 26 / view.z, k, 0, 7); ctx.fill(); } }
    ctx.restore();
  }
  function boundsOf(o){
    if (boxed(o)) return {x: o.x + (o.tx || 0), y: o.y + (o.ty || 0), w: o.w, h: o.h}; if (o.kind === "text") return textBox_(o);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < (o.pts || []).length; i += 2){ x0 = Math.min(x0, o.pts[i]); x1 = Math.max(x1, o.pts[i]); y0 = Math.min(y0, o.pts[i + 1]); y1 = Math.max(y1, o.pts[i + 1]); } return {x: x0 + (o.tx || 0), y: y0 + (o.ty || 0), w: x1 - x0, h: y1 - y0};
  }
  // the pointer, turned the way the thing is turned: which handle is it on?
  function handleAt(o, p){ if (!o || !boxed(o) || o.lock) return ""; const b = boundsOf(o), a = -(o.r || 0), dx = p.x - b.x - b.w / 2, dy = p.y - b.y - b.h / 2, x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a), t = 15 / view.z;
    if (Math.hypot(x - b.w / 2, y - b.h / 2) < t) return "size"; if (o.kind === "img" && Math.hypot(x, y + b.h / 2 + 26 / view.z) < t) return "turn"; return ""; }
  let selKey = "";
  function selBar(){
    const bar = $("#boardSel"), o = sel && find(sel); if (!bar) return; const key = o ? [o.id, o.lock, o.hid, o.kind, o.name, PX.isDM()].join("|") : ""; if (key === selKey) return; selKey = key; bar.hidden = !o; if (!o) return bar.replaceChildren();
    const b = (t, title, fn, cls = "") => el("button", {class: "btn small " + cls, title, onclick: fn}, t), zs = objs().map(x => x.z || 0), can = !o.lock;
    bar.replaceChildren(...[el("b", {}, o.name || {img: o.map ? "Map" : "Picture", tok: "Piece", text: "Text", path: "Drawing", cover: "Cover"}[o.kind]),
      b(o.lock ? "🔒 Unlock" : "🔓 Lock", "Locked things can't be moved by accident", () => save(o, {lock: o.lock ? 0 : 1})), can ? b("To front", "On top of the others", () => save(o, {z: Date.now()})) : null, can ? b("To back", "Under the others", () => save(o, {z: Math.min(...zs) - 1})) : null,
      o.kind === "tok" ? b("Name", "Change its name", async () => { const n = await askText("Name this piece", o.name || ""); if (n != null) save(o, {name: n}); }) : null, can && o.kind !== "cover" ? b("Copy", "Make another", async () => { const c = {...o}; for (const k of ["id", "hid", "mod", "by", "z"]) delete c[k]; const g = G() || 24, m = (o.name || "").match(/^(.*?)(\d+)$/); if (m) c.name = m[1] + (+m[2] + 1); sel = await put({...c, tx: (o.tx || 0) + g, ty: (o.ty || 0) + g}, undefined, !!o.hid); render(); }) : null,
      PX.isDM() && o.kind !== "cover" ? b(o.hid ? "👁 Reveal" : "Hide", o.hid ? "Let the players see it" : "Only you will see it", async () => { const d = {...o}; for (const k of ["id", "hid", "mod", "by"]) delete d[k]; if (o.hid && d.file) await PX.publish(d.file); await Sync.put(room, (o.hid ? "w:" : "dmw:") + o.id, d); await Sync.put(room, keyOf(o), {kind: o.kind, deleted: true}); render(); }) : null,
      can ? b("Remove", "Take it off the board (Delete)", () => remove(o), "danger") : null].filter(Boolean));
  }
  const remove = async o => { if (o.lock) return toast("It's locked. Unlock it first."); sel = null; await Sync.put(room, keyOf(o), {kind: o.kind, deleted: true}); render(); };
  function snapshot(){ const was = sel; sel = null; render(); canvas.toBlob(b => download(safeName(info().name || "whiteboard") + ".png", b, "image/png")); sel = was; }
  function render(){
    if (!visible() || !room) return;
    const dpr = Math.min(devicePixelRatio || 1, 2), W = wrap.clientWidth, H = wrap.clientHeight;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)){ canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    // dot grid
    const step = 40 * view.z; if (step > 12){ ctx.fillStyle = paper ? "rgba(90,60,30,.18)" : "rgba(255,255,255,.07)";
      for (let x = view.x % step; x < W; x += step) for (let y = view.y % step; y < H; y += step) ctx.fillRect(x - 1, y - 1, 2, 2); }
    ctx.setTransform(dpr * view.z, 0, 0, dpr * view.z, dpr * view.x, dpr * view.y);
    const live = o => act && act.id === o.id ? {...o, ...act.ch} : o, list = objs(); let grid = false;
    for (const o of list){ if (!grid && !(o.map || (o.kind === "img" && o.lock))){ grid = true; drawGrid(W, H); } drawObj(live(o)); }
    if (!grid) drawGrid(W, H);
    if (drawing) drawObj(drawing);
    const so = sel && list.find(o => o.id === sel); if (sel && !so) sel = null; if (so) drawSel(live(so)); selBar();
    if (ruler){ const {a, b} = ruler, g = G() || 70, sq = G() ? Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / g : Math.hypot(b.x - a.x, b.y - a.y) / g, t = Math.round(sq) * 5 + " ft"; ctx.strokeStyle = "#ffd76a"; ctx.lineWidth = 3 / view.z; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.font = `700 ${18 / view.z}px system-ui,sans-serif`; ctx.fillStyle = "rgba(8,5,8,.85)"; ctx.fillRect(b.x + 10 / view.z, b.y - 28 / view.z, ctx.measureText(t).width + 14 / view.z, 25 / view.z); ctx.fillStyle = "#ffd76a"; ctx.textBaseline = "top"; ctx.fillText(t, b.x + 17 / view.z, b.y - 25 / view.z); }
    hint.hidden = objs().length > 0;
  }
  function hit(p, skipLocked){
    const list = objs();
    for (let i = list.length - 1; i >= 0; i--){
      const o = list[i], tx = o.tx || 0, ty = o.ty || 0, tol = 8 / view.z;
      if (skipLocked && o.lock) continue;
      if (boxed(o)){ const a = -(o.r || 0), dx = p.x - o.x - tx - o.w / 2, dy = p.y - o.y - ty - o.h / 2; if (Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= o.w / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= o.h / 2 && (o.kind !== "cover" || PX.isDM())) return o; }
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
    if (pointers.size === 2){ drawing = act = ruler = panning = null; const [a, b] = [...pointers.values()]; pinch = {d: Math.hypot(a.sx - b.sx, a.sy - b.sy), cx: (a.sx + b.sx) / 2, cy: (a.sy + b.sy) / 2}; render(); return; }
    const {sx, sy} = pos(e), p = toWorld(sx, sy);
    if (tool === "hand" || e.button === 1){ panning = {sx, sy, vx: view.x, vy: view.y}; canvas.style.cursor = "grabbing"; return; }
    if (tool === "pen" || tool === "marker"){ drawing = {kind: "path", pts: [round(p.x), round(p.y)], color, w: tool === "marker" ? size * 4 : size, alpha: tool === "marker" ? .35 : 1}; return; }
    if (tool === "eraser"){ erasing = new Set(); eraseAt(p); return; }
    if (tool === "ruler"){ const g = G(), m = g ? {x: (Math.floor(p.x / g) + .5) * g, y: (Math.floor(p.y / g) + .5) * g} : p; ruler = {a: m, b: m}; render(); return; }
    if (tool === "cover"){ act = {kind: "cover", a: p}; drawing = {kind: "cover", x: p.x, y: p.y, w: 1, h: 1}; return; }
    if (tool === "select"){
      const cur = sel && find(sel), h = handleAt(cur, p); if (h){ act = {id: cur.id, o: cur, h, ch: {}}; return; }
      const o = hit(p, true) || hit(p); sel = o ? o.id : null;
      if (o && !o.lock) act = {id: o.id, o, h: "move", p, ch: {}}; else panning = {sx, sy, vx: view.x, vy: view.y};
      render(); return;
    }
    if (tool === "text"){ e.preventDefault(); pointers.delete(e.pointerId); const o = hit(p); openText(o && o.kind === "text" ? o : null, p, sx, sy); }
  }
  function move(e){
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, pos(e));
    if (pinch && pointers.size === 2){
      const [a, b] = [...pointers.values()], d = Math.hypot(a.sx - b.sx, a.sy - b.sy), cx = (a.sx + b.sx) / 2, cy = (a.sy + b.sy) / 2;
      view.x += cx - pinch.cx; view.y += cy - pinch.cy; zoomAt(cx, cy, d / pinch.d); pinch = {d, cx, cy}; return;
    }
    const {sx, sy} = pos(e), p = toWorld(sx, sy);
    if (panning){ view.x = panning.vx + sx - panning.sx; view.y = panning.vy + sy - panning.sy; render(); return; }
    if (ruler){ const g = G(); ruler.b = g ? {x: (Math.floor(p.x / g) + .5) * g, y: (Math.floor(p.y / g) + .5) * g} : p; render(); return; }
    if (act?.kind === "cover"){ const a = act.a; Object.assign(drawing, {x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), w: Math.abs(p.x - a.x), h: Math.abs(p.y - a.y)}); render(); return; }
    if (act){ const o = act.o, b = boundsOf(o), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      if (act.h === "move") act.ch = {tx: (o.tx || 0) + p.x - act.p.x, ty: (o.ty || 0) + p.y - act.p.y};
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
    if (act?.kind === "cover"){ act = null; const d = drawing; drawing = null; if (d.w > 8 && d.h > 8) await put(d); else render(); return; }
    if (act){ const a = act; let ch = a.ch; if (!Object.keys(ch).length || (a.h === "move" && Math.hypot(ch.tx - (a.o.tx || 0), ch.ty - (a.o.ty || 0)) * view.z < 2)){ act = null; render(); return; }
      if (a.h === "move" && a.o.kind === "tok" && G()) ch = {tx: snap(a.o.x + ch.tx) - a.o.x, ty: snap(a.o.y + ch.ty) - a.o.y};
      await save(a.o, ch); if (act === a) act = null; render(); return; }
    if (drawing){ const d = drawing; drawing = null; if (d.pts.length >= 2) await put(d); else render(); return; }
    if (erasing){ erasing = null; return; }
  }
  const round = v => Math.round(v * 10) / 10;
  function eraseAt(p){ const o = hit(p, true); if (o && !erasing.has(o.id)){ erasing.add(o.id); Sync.put(room, keyOf(o), {kind: o.kind, deleted: true}).then(render); } }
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
    view.z = Math.min(4, Math.max(.15, Math.min((W - pad * 2) / Math.max(1, x1 - x0), (H - pad * 2) / Math.max(1, y1 - y0))));
    view.x = (W - (x1 - x0) * view.z) / 2 - x0 * view.z; view.y = (H - (y1 - y0) * view.z) / 2 - y0 * view.z; render();
  }
  return {
    mount(r){ if (room !== r){ room = r; imgs.clear(); mine.length = 0; sel = act = null; selKey = ""; bid = localStorage.getItem("sl.board:" + r.id) || ""; if (bid && !PX.get(r, "wb:" + bid)) bid = ""; view.x = view.y = 0; view.z = 1; view.fresh = 1; } if (!built && r.feature("board")) build(); else if (built) toolbar(); render(); },
    show(){ if (!built && room) build(); setTimeout(() => { if (view.fresh && visible()){ view.fresh = 0; fit(); } else render(); }, 0); },
    render(){ if (!act && !drawing) render(); },
    addImage(f){ if (!built) build(); setTimeout(() => addImage(f), 30); },
    addMap(file, cell){ if (!built) build(); setTimeout(() => addMap(file, cell), 60); },
    open, fit, state: () => ({bid, sel, tool, view, objs: objs()}),
  };
})();
