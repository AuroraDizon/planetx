"use strict";
/* Maps: draw your own, for a whole continent or one dungeon room.

   A map is made of layers: the sea (or the dark), land painted with a rough brush that grows its own
   coastline, ground textures painted onto the land, rivers, roads and walls, stamps (mountains, trees,
   towns, furniture, or your own pictures), names, a grid, and fog that hides what the players haven't
   found. Everything can be changed later: the layers are saved in one file with the campaign
   ("dmp:<id>" for the Dungeon Master's maps, which players are never sent; "mp:<id>" for players').
   Showing a map sends the players a flat picture with the fog already painted on ("ms:now"), so what's
   under the fog never leaves the Dungeon Master's computer. */
const Maps = (() => {
  const SIZES = {tiny: ["Tiny (one room)", 800, 600], small: ["Small (a building)", 1200, 900], square: ["Square", 1500, 1500], medium: ["Medium (a town, a region)", 1800, 1350], tall: ["Tall", 1350, 1800], wide: ["Wide", 2200, 1240], bigsquare: ["Large square", 2400, 2400], large: ["Large (a whole world)", 2600, 1900],
    long: ["Long strip (a road, a river, a chase)", 3600, 1000], tower: ["Tall strip (a tower, a cliff)", 1000, 3600], huge: ["Huge", 3600, 2700], giant: ["Giant (needs a fast computer)", 4800, 3300], custom: ["Your own size…", 0, 0]};
  const SIDE = [300, 6000], AREA = 16e6; // a map is several layers of this size in memory
  const okSize = (w, h) => { w = Math.round(w); h = Math.round(h); if (!(w >= SIDE[0] && h >= SIDE[0])) throw new Error(`Each side needs at least ${SIDE[0]} dots.`); if (w > SIDE[1] || h > SIDE[1] || w * h > AREA) throw new Error("That's too big to draw on. Try fewer squares, or smaller squares."); return [w, h]; };
  const STARTS = {
    world: {name: "A land with a sea around it", hint: "Continents, islands and kingdoms", sea: "water", land: "grass", size: "large"},
    region: {name: "All land", hint: "A forest, a valley, a battlefield", sea: "water", land: "grass", full: 1, size: "medium"},
    dungeon: {name: "Dungeon or building", hint: "Paint rooms out of the darkness", sea: "void", land: "stone", size: "medium", cell: 60, dungeon: 1},
    parchment: {name: "Old parchment", hint: "Brown ink on paper", sea: "parchment", land: "parchment", sepia: 1, size: "medium"},
    picture: {name: "From a picture", hint: "A map you drew or made somewhere else"},
  };
  const LINES = {river: ["River", 14], road: ["Road", 7], trail: ["Trail (dashes)", 4], wall: ["Wall", 10], border: ["Border", 5], pencil: ["Pencil", 3]};
  const HINT = {
    land: "Paint land. The coastline draws itself when you let go.", sea: "Rub land away.", paint: "Paint the ground on the land.", smooth: "Rub painted ground back to the land underneath.",
    line: "Rivers, roads, walls and borders.", stamp: "Click to place, or drag to scatter.", label: "Click where the name goes.", move: "Click something to move, resize, turn or remove it.",
    fog: "Cover up the map for the players.", clear: "Uncover what the players have found.", hand: "Drag to move around. Two fingers or the wheel zoom.",
  };
  let doc = null, L = {}, view = {x: 0, y: 0, z: 1}, cv, cx, wrap, root, room = null;
  let tool = "land", tex = "forest", stampId = "mountain", own = "", line = "river", bsize = 90, rough = .5, strength = .8, color = "#c8323f", stSize = 110, scatter = 1, font = "fancy", cat = "Land";
  let sel = null, act = null, undoS = [], redoS = [], dirty = false, saving = false, raf = 0, spaceHeld = false; const pts = new Map(); let pinch = null, ownImgs = new Map();
  let folder = null, q = "";

  const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const g2 = c => c.getContext("2d", {willReadFrequently: false});
  const pre = () => PX.isDM() ? "dmp" : "mp";
  const loadImg = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("That picture didn't open.")); i.src = u; });
  const toWorld = (x, y) => ({x: (x - view.x) / view.z, y: (y - view.y) / view.z});

  /* ---------------------------------------------------------------- the ground: sea, land, coast */
  function layers(w, h){ return {land: mk(w, h), paint: mk(w, h), fog: mk(w, h), ground: mk(w, h), coast: mk(w >> 1, h >> 1), tmp: mk(w, h), bg: null}; }
  const fill = (g, id, x, y, w, h) => { g.fillStyle = g.createPattern(MapArt.tile(id), "repeat"); g.fillRect(x, y, w, h); };
  /* the shore: rings of lighter water outside the land, then an inked edge. Drawn by stamping the land's own shape in a circle, which grows it evenly on every side */
  function coast(d, l){
    const W = l.coast.width, H = l.coast.height, c = g2(l.coast), a = mk(W, H), g = g2(a), full = d.full && !d.cut; c.clearRect(0, 0, W, H); if (full) return;
    const grow = (r, col, inner) => { const n = Math.max(12, Math.min(28, r * 2 | 0)); g.globalCompositeOperation = "source-over"; g.clearRect(0, 0, W, H); for (let i = 0; i < n; i++){ const t = i / n * 6.2832; g.drawImage(l.land, Math.cos(t) * r, Math.sin(t) * r, W, H); } g.globalCompositeOperation = "source-in"; g.fillStyle = col; g.fillRect(0, 0, W, H);
      if (inner != null){ g.globalCompositeOperation = "destination-out"; const b = mk(W, H), k = g2(b), m = Math.max(12, inner * 2 | 0); for (let i = 0; i < m; i++){ const t = i / m * 6.2832; k.drawImage(l.land, Math.cos(t) * inner, Math.sin(t) * inner, W, H); } k.drawImage(l.land, 0, 0, W, H); g.drawImage(b, 0, 0); } c.drawImage(a, 0, 0); };
    if (d.dungeon){ grow(9, "rgba(120,108,100,.55)", 0); grow(3, "#17120f", 0); }
    else if (d.sepia){ grow(15, "rgba(90,55,28,.28)", 13.500); grow(9, "rgba(90,55,28,.42)", 7.500); grow(1.6, "#4a2f1b", 0); }
    else { grow(24, "rgba(255,255,255,.10)", 0); grow(15, "rgba(255,255,255,.13)", 0); grow(17, "rgba(240,250,255,.30)", 15.500); grow(7, "rgba(240,250,255,.42)", 5); grow(1.7, "#2c1c12", 0); }
  }
  /* wide, slow patches of light and dark over everything, so the repeating textures don't look tiled */
  let mot = null;
  function mottle(){ if (mot) return mot; const N = 128, n = MapArt.fractal(N, 5, 42), c = mk(N, N), g = g2(c), im = g.createImageData(N, N); for (let i = 0; i < N * N; i++){ const v = n[i] * 1.07 > .5 ? 255 : 0; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = Math.min(150, Math.abs(n[i] * 1.07 - .5) * 560); } g.putImageData(im, 0, 0); return mot = c; }
  function compose(d, l, r){
    const W = d.w, H = d.h; let [x, y, w, h] = r || [0, 0, W, H]; x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y)); w = Math.min(W - x, Math.ceil(w)); h = Math.min(H - y, Math.ceil(h)); if (w <= 0 || h <= 0) return;
    const g = g2(l.ground), t = g2(l.tmp); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); t.save(); t.beginPath(); t.rect(x, y, w, h); t.clip();
    if (l.bg){ g.drawImage(l.bg, 0, 0, W, H); t.clearRect(x, y, w, h); t.drawImage(l.paint, 0, 0); }
    else {
      fill(g, d.sea, x, y, w, h); g.drawImage(l.coast, 0, 0, W, H);
      t.globalCompositeOperation = "source-over"; fill(t, d.land, x, y, w, h); t.drawImage(l.paint, 0, 0);
      if (!d.dungeon && !d.sepia && !(d.full && !d.cut)){ t.globalAlpha = .22; t.globalCompositeOperation = "source-atop"; t.fillStyle = "#4a3115"; t.globalAlpha = 1; }
      t.globalCompositeOperation = "destination-in"; t.drawImage(l.land, 0, 0);
    }
    g.drawImage(l.tmp, 0, 0); if (!l.bg){ g.globalCompositeOperation = "soft-light"; g.drawImage(mottle(), 0, 0, W, H); } t.restore(); g.restore();
  }

  /* ---------------------------------------------------------------- lines, stamps, names */
  const FONT = {fancy: '"IM Fell English SC","EB Garamond",Georgia,serif', book: '"EB Garamond",Georgia,serif', plain: "system-ui,sans-serif"};
  function trace(g, p){ g.moveTo(p[0], p[1]); for (let i = 2; i < p.length - 2; i += 2) g.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2); g.lineTo(p[p.length - 2], p[p.length - 1]); }
  /* how each kind of line is inked, from the bottom up. Every line of a kind gets its edge before any of
     them gets its water (or paving, or stone), so where two rivers meet they run into each other. */
  const LINE_ORDER = ["river", "road", "trail", "border", "pencil", "wall"];
  function inks(o, d){
    const w = o.w, ink = d.sepia ? "#4a2f1b" : "#2c1c12";
    if (o.k === "river") return d.sepia ? [[ink, w], ["#e2cfa6", w - 2.6]] : [["#34464f", w + 2.6], ["#5a9aba", w], ["rgba(255,255,255,.22)", w * .3]];
    if (o.k === "road") return [[ink, w + 2.4], [d.sepia ? "#d9bf8c" : "#d8bd88", w]];
    if (o.k === "trail") return [[d.sepia ? ink : "#4a2c17", w, [w * 2.4, w * 2.2]]];
    if (o.k === "wall") return [["#1d1713", w + 3, null, 1], ["#6b625a", w], ["rgba(255,255,255,.14)", w * .35]];
    if (o.k === "border") return [[o.c, w, [w * 3, w * 1.6, .1, w * 1.6]]];
    return [[o.c, w]];
  }
  const boxy = p => { for (let i = 2; i < p.length; i += 2) if (Math.abs(p[i] - p[i - 2]) > 1 && Math.abs(p[i + 1] - p[i - 1]) > 1) return false; return true; };
  function drawLines(g, objs, d){
    for (const k of LINE_ORDER){
      const xs = objs.filter(o => o.t === "p" && o.k === k); if (!xs.length) continue; const all = xs.map(o => inks(o, d));
      for (let n = 0; n < all[0].length; n++){
        const same = new Map(); xs.forEach((o, i) => { const sq = k === "wall" && boxy(o.p), key = JSON.stringify([all[i][n], sq]); if (!same.has(key)) same.set(key, {ink: all[i][n], sq, os: []}); same.get(key).os.push(o); });
        for (const {ink: [c, w, dash, shade], sq, os} of same.values()){ // lines that look the same are one stroke, so see-through ink doesn't pile up either
          g.save(); g.lineCap = sq ? "square" : "round"; g.lineJoin = sq ? "miter" : "round"; g.strokeStyle = c; g.lineWidth = Math.max(.5, w); g.setLineDash(dash || []); if (shade){ g.shadowColor = "rgba(0,0,0,.45)"; g.shadowBlur = 8; g.shadowOffsetY = 3; }
          g.beginPath(); for (const o of os) trace(g, o.p); g.stroke(); g.restore();
        }
      }
    }
  }
  const drawAll = (g, d, z, more) => { drawLines(g, more ? [...d.objs, more] : d.objs, d); for (const o of sorted(d)) if (o.t !== "p") drawObj(g, o, d, z); };
  function stampBox(o){ return o.t === "i" ? {w: o.s, h: o.s * (o.ar || 1), ax: .5, ay: .5} : {w: o.s * MapArt.W, h: o.s * MapArt.H, ax: MapArt.AX / MapArt.W, ay: MapArt.AY / MapArt.H}; }
  function ownPic(id){ let e = ownImgs.get(id); if (!e){ e = {}; ownImgs.set(id, e); e.p = Sync.thumbURL(room || R(), id, 1200).then(loadImg).then(i => { e.i = i; paint(); }).catch(() => {}); } return e.i; }
  function drawObj(g, o, d, z = 1){
    if (o.t === "p") return drawLines(g, [o], d);
    g.save(); g.translate(o.x, o.y); if (o.r) g.rotate(o.r);
    if (o.t === "l"){
      g.font = `${o.f === "book" ? "italic 600" : o.f === "plain" ? "600" : "400"} ${o.s}px ${FONT[o.f] || FONT.fancy}`; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round"; const col = o.c || "#fff8ea", dark = lum(col) > .5;
      const put = (t, x, y) => { g.strokeStyle = dark ? "rgba(28,16,10,.88)" : "rgba(255,248,232,.88)"; g.lineWidth = o.s * .17; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y); };
      const sp = (o.sp || 0) * o.s; if (!o.b && !sp) put(o.x_ || o.txt, 0, 0);
      else { const ch = [...o.txt], ws = ch.map(c => g.measureText(c).width + sp), T = ws.reduce((a, b) => a + b, 0); let at = -T / 2; ch.forEach((c, i) => { const m = at + ws[i] / 2; at += ws[i]; if (o.b){ const R = T / (o.b * 1.6), a = m / R; g.save(); g.translate(Math.sin(a) * R, R - Math.cos(a) * R); g.rotate(a); put(c, 0, 0); g.restore(); } else put(c, m, 0); }); }
    } else { if (o.fl) g.scale(-1, 1); const b = stampBox(o), im = o.t === "i" ? ownPic(o.file) : MapArt.stamp(o.id, o.n || 0, o.s * Math.max(.5, z) * 1.25, d.sepia); if (im) g.drawImage(im, -b.w * b.ax, -b.h * b.ay, b.w, b.h); }
    g.restore();
  }
  const lum = c => { const n = parseInt(String(c).slice(1), 16); return ((n >> 16) * .3 + (n >> 8 & 255) * .59 + (n & 255) * .11) / 255; };
  const rank = o => o.t === "p" ? 0 : o.t === "l" ? 3 : 1;
  const sorted = d => d.objs.map((o, i) => [o, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || (a[0].t === "p" ? LINE_ORDER.indexOf(a[0].k) - LINE_ORDER.indexOf(b[0].k) : 0) || (a[0].lay || 0) - (b[0].lay || 0) || (rank(a[0]) === 1 && !d.dungeon ? a[0].y - b[0].y : a[1] - b[1])).map(x => x[0]);
  function drawGrid(g, d){
    const c = d.cell; if (!d.grid || !c) return; g.save(); g.strokeStyle = d.sepia ? "rgba(74,47,27,.35)" : "rgba(20,12,8,.42)"; g.lineWidth = 1.4; g.beginPath();
    if (d.grid === "hex"){ const r = c / Math.sqrt(3), hh = r * 1.5; for (let j = -1; j * hh < d.h + c; j++) for (let i = -1; i * c < d.w + c; i++){ const X = i * c + (j & 1 ? c / 2 : 0), Y = j * hh; for (let k = 0; k < 3; k++){ const a = Math.PI / 6 + k * Math.PI / 3, b = a + Math.PI / 3; g.moveTo(X + Math.cos(a) * r, Y + Math.sin(a) * r); g.lineTo(X + Math.cos(b) * r, Y + Math.sin(b) * r); } } }
    else { for (let x = 0; x <= d.w; x += c){ g.moveTo(x, 0); g.lineTo(x, d.h); } for (let y = 0; y <= d.h; y += c){ g.moveTo(0, y); g.lineTo(d.w, y); } }
    g.stroke(); g.restore();
  }
  function frame(g, d){ if (!d.frame) return; const c = d.sepia ? "#4a2f1b" : "#2c1c12"; g.save(); g.strokeStyle = c; g.lineWidth = 16; g.strokeRect(8, 8, d.w - 16, d.h - 16); g.strokeStyle = "#d9b45a"; g.lineWidth = 3; g.strokeRect(9, 9, d.w - 18, d.h - 18); g.strokeRect(20, 20, d.w - 40, d.h - 40); g.restore(); }
  function fogTex(l){ const c = mk(l.fog.width, l.fog.height), g = g2(c); g.drawImage(l.fog, 0, 0); g.globalCompositeOperation = "source-in"; fill(g, "void", 0, 0, c.width, c.height); g.globalCompositeOperation = "source-atop"; g.globalAlpha = .5; g.fillStyle = "#17141c"; g.fillRect(0, 0, c.width, c.height); return c; }
  /* the finished picture. fog: true paints the fog on solid, the way players get it */
  async function flatten(d, l, {fog = false, max = 0} = {}){
    await Promise.all(d.objs.filter(o => o.t === "i").map(o => (ownPic(o.file), ownImgs.get(o.file).p)));
    const k = max ? Math.min(1, max / Math.max(d.w, d.h)) : 1, c = mk(Math.round(d.w * k), Math.round(d.h * k)), g = g2(c); g.imageSmoothingQuality = "high"; g.scale(k, k);
    g.drawImage(l.ground, 0, 0); drawAll(g, d, 1); drawGrid(g, d); frame(g, d); if (fog && d.fogOn) g.drawImage(fogTex(l), 0, 0); return c;
  }
  const blobOf = (c, type = "image/webp", ql = .9) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("The picture couldn't be made.")), type, ql));

  /* ---------------------------------------------------------------- drawing on the screen */
  function paint(){ if (!raf && doc && cv?.isConnected) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }
  function draw(){
    if (!doc || !cv) return; const dpr = Math.min(devicePixelRatio || 1, 2), W = wrap.clientWidth, H = wrap.clientHeight; if (!W) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)){ cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, W, H); cx.setTransform(dpr * view.z, 0, 0, dpr * view.z, dpr * view.x, dpr * view.y); cx.imageSmoothingQuality = "high";
    cx.save(); cx.shadowColor = "rgba(0,0,0,.6)"; cx.shadowBlur = 24; cx.fillStyle = "#222"; cx.fillRect(0, 0, doc.w, doc.h); cx.restore(); cx.save(); cx.beginPath(); cx.rect(0, 0, doc.w, doc.h); cx.clip();
    cx.drawImage(L.ground, 0, 0); drawAll(cx, doc, view.z * dpr, act?.line); drawGrid(cx, doc); frame(cx, doc);
    if (doc.fogOn || tool === "fog"){ cx.globalAlpha = .62; cx.drawImage(L.fog, 0, 0); cx.globalAlpha = 1; } cx.restore();
    if (sel && doc.objs.includes(sel)){ const b = bounds(sel); cx.save(); cx.translate(b.cx, b.cy); cx.rotate(b.r); cx.strokeStyle = "#ffd76a"; cx.lineWidth = 2 / view.z; cx.setLineDash([6 / view.z, 4 / view.z]); cx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h); cx.setLineDash([]); cx.fillStyle = "#ffd76a"; const k = 7 / view.z; if (sel.t !== "p"){ cx.fillRect(b.w / 2 - k, b.h / 2 - k, 2 * k, 2 * k); cx.beginPath(); cx.moveTo(0, -b.h / 2); cx.lineTo(0, -b.h / 2 - 26 / view.z); cx.stroke(); cx.beginPath(); cx.arc(0, -b.h / 2 - 26 / view.z, k, 0, 7); cx.fill(); } cx.restore(); }
    if (act?.at || hover){ const p = act?.at || hover, brush = ["land", "sea", "paint", "smooth", "fog", "clear"].includes(tool); if (brush){ cx.strokeStyle = "rgba(255,255,255,.9)"; cx.lineWidth = 1.5 / view.z; cx.beginPath(); cx.arc(p.x, p.y, bsize / 2, 0, 7); cx.stroke(); } else if (tool === "stamp" && !act){ cx.globalAlpha = .55; drawObj(cx, {...ghost(), x: p.x, y: p.y}, doc, view.z * dpr); cx.globalAlpha = 1; } }
  }
  let hover = null;
  const ghost = () => own ? {t: "i", file: own, s: stSize, ar: ownPic(own) ? ownPic(own).height / ownPic(own).width : 1} : {t: "s", id: stampId, n: 0, s: stSize};
  function bounds(o){
    if (o.t === "p"){ let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < o.p.length; i += 2){ x0 = Math.min(x0, o.p[i]); x1 = Math.max(x1, o.p[i]); y0 = Math.min(y0, o.p[i + 1]); y1 = Math.max(y1, o.p[i + 1]); } return {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0 + o.w, h: y1 - y0 + o.w, r: 0}; }
    if (o.t === "l"){ cx.save(); cx.font = `600 ${o.s}px ${FONT[o.f] || FONT.fancy}`; const w = cx.measureText(o.txt).width + (o.sp || 0) * o.s * o.txt.length; cx.restore(); return {cx: o.x, cy: o.y, w: w + o.s * .4, h: o.s * 1.4, r: o.r || 0}; }
    const b = stampBox(o), r = o.r || 0, dx = o.t === "i" ? 0 : (.5 - b.ax) * b.w * (o.fl ? -1 : 1), dy = o.t === "i" ? 0 : (.5 - b.ay) * b.h; return {cx: o.x + dx * Math.cos(r) - dy * Math.sin(r), cy: o.y + dx * Math.sin(r) + dy * Math.cos(r), w: b.w * .84, h: b.h * .84, r};
  }
  const local = (b, p) => { const a = -b.r, dx = p.x - b.cx, dy = p.y - b.cy; return {x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a)}; };
  function pick(p){ const xs = sorted(doc).reverse(), t = 6 / view.z; for (const o of xs){ if (o.t === "p"){ for (let i = 0; i < o.p.length - 2; i += 2){ const ax = o.p[i], ay = o.p[i + 1], dx = o.p[i + 2] - ax, dy = o.p[i + 3] - ay, u = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(p.x - ax - u * dx, p.y - ay - u * dy) < o.w / 2 + t) return o; } continue; } const b = bounds(o), q = local(b, p); if (Math.abs(q.x) < b.w / 2 + t && Math.abs(q.y) < b.h / 2 + t) return o; } return null; }

  /* ---------------------------------------------------------------- undo: pieces of a layer, or the list of things */
  const copyObjs = () => JSON.stringify(doc.objs);
  function push(u){ undoS.push(u); if (undoS.length > 40) undoS.shift(); redoS = []; dirty = true; bar(); }
  function swap(from, to){
    const u = from.pop(); if (!u) return; sel = null;
    if (u.objs != null){ to.push({objs: copyObjs()}); doc.objs = JSON.parse(u.objs); }
    else { const g = g2(L[u.layer]), now = g.getImageData(u.x, u.y, u.px.width, u.px.height); to.push({...u, px: now}); g.putImageData(u.px, u.x, u.y); if (u.layer === "land") coast(doc, L); compose(doc, L, u.layer === "paint" ? [u.x, u.y, u.px.width, u.px.height] : null); }
    dirty = true; bar(); paint();
  }
  const withObjs = fn => { const was = copyObjs(); fn(); push({objs: was}); paint(); };

  /* ---------------------------------------------------------------- brushes */
  const layerOf = t => ({land: "land", sea: "land", paint: "paint", smooth: "paint", fog: "fog", clear: "fog"})[t];
  let tip = null, tipKey = "";
  /* a brush tip: for land a blob with a ragged edge, for the ground a soft speckled one */
  function brushTip(){
    const key = [layerOf(tool), bsize, rough, Math.random() * 6 | 0].join(); if (tip && tipKey === key) return tip; tipKey = key; const s = Math.ceil(bsize * 1.3), c = mk(s, s), g = g2(c), m = s / 2, r = bsize / 2;
    if (layerOf(tool) === "land"){ g.fillStyle = "#000"; g.beginPath(); const n = Math.max(12, bsize / 5 | 0), ph = Math.random() * 9; for (let i = 0; i <= n; i++){ const a = i / n * 6.2832, k = 1 + rough * .28 * (Math.sin(a * 3 + ph) * .4 + Math.sin(a * 7 + ph * 2) * .3 + (Math.random() - .5) * .8 * (i % n ? 1 : 0)); g.lineTo(m + Math.cos(a) * r * k, m + Math.sin(a) * r * k); } g.fill(); }
    else { const k = g.createRadialGradient(m, m, r * .15, m, m, r); k.addColorStop(0, "rgba(0,0,0,1)"); k.addColorStop(.6, "rgba(0,0,0,.75)"); k.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = k; g.fillRect(0, 0, s, s); if (tool === "paint" || tool === "smooth"){ g.globalCompositeOperation = "destination-out"; for (let i = 0; i < 40 * rough; i++){ g.globalAlpha = Math.random() * .6; g.beginPath(); const a = Math.random() * 6.3, d = r * Math.sqrt(Math.random()); g.arc(m + Math.cos(a) * d, m + Math.sin(a) * d, Math.random() * bsize * .07 + 1, 0, 7); g.fill(); } } }
    return tip = c;
  }
  let patch = null;
  function dab(x, y){
    const g = g2(L[layerOf(tool)]), t = brushTip(), s = t.width, X = Math.round(x - s / 2), Y = Math.round(y - s / 2); g.save();
    if (tool === "sea" || tool === "smooth" || tool === "clear"){ g.globalCompositeOperation = "destination-out"; g.globalAlpha = tool === "sea" ? 1 : tool === "clear" ? .9 : strength; g.drawImage(t, X, Y); }
    else if (tool === "land" || tool === "fog") { g.globalAlpha = tool === "fog" ? .9 : 1; g.drawImage(t, X, Y); }
    else { if (!patch || patch.width !== s) patch = mk(s, s); const p = g2(patch); p.globalCompositeOperation = "copy"; p.drawImage(t, 0, 0); p.globalCompositeOperation = "source-in"; p.save(); p.translate(-X, -Y); p.fillStyle = p.createPattern(MapArt.tile(tex), "repeat"); p.fillRect(X, Y, s, s); p.restore(); g.globalAlpha = strength * .6; g.drawImage(patch, X, Y); }
    g.restore(); const r = act.rect; r[0] = Math.min(r[0], X); r[1] = Math.min(r[1], Y); r[2] = Math.max(r[2], X + s); r[3] = Math.max(r[3], Y + s);
    if (tool !== "fog" && tool !== "clear") compose(doc, L, [X, Y, s, s]);
  }
  function brushTo(p){ const l = act.last, d = Math.hypot(p.x - l.x, p.y - l.y), st = Math.max(2, bsize * (layerOf(tool) === "land" ? .22 : .16)); if (d < st) return; for (let t = st; t <= d; t += st) dab(l.x + (p.x - l.x) * t / d, l.y + (p.y - l.y) * t / d); act.last = p; }
  function endBrush(){
    const a = act, lay = layerOf(tool); let [x, y, X, Y] = a.rect; x = Math.max(0, x); y = Math.max(0, y); X = Math.min(doc.w, X); Y = Math.min(doc.h, Y); if (X <= x || Y <= y) return;
    if (lay === "land"){ if (tool === "sea") doc.cut = 1; coast(doc, L); compose(doc, L); } if (lay === "fog") doc.fogOn = 1;
    push({layer: lay, x, y, px: g2(a.before).getImageData(x, y, X - x, Y - y)}); if (lay === "fog") reshow();
  }
  let before = null;
  function drop(p){
    const n = scatter > 1 ? scatter : 1, plant = MapArt.STAMPS[stampId]?.[1] === "Plants";
    for (let i = 0; i < n; i++){ const a = Math.random() * 6.3, d = n > 1 ? Math.sqrt(Math.random()) * stSize * (.35 + n * .16) : 0, k = own || n === 1 && !plant ? 1 : .86 + Math.random() * .28, snapOn = doc.dungeon && doc.grid === "square"; let x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d * .7; if (snapOn && n === 1){ const c = doc.cell / 2; x = Math.round(x / c) * c; y = Math.round(y / c) * c; }
      doc.objs.push({...ghost(), n: Math.random() * 1000 | 0, s: Math.round(stSize * k), x: Math.round(x), y: Math.round(y), ...(!own && plant && Math.random() > .5 ? {fl: 1} : {})}); }
  }

  const pos = e => { const r = cv.getBoundingClientRect(); return {x: e.clientX - r.left, y: e.clientY - r.top}; };
  function down(e){
    cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, pos(e));
    if (pts.size === 2){ if (act?.rect){ if (act.rect[2] > act.rect[0]) endBrush(); } act = null; const [a, b] = [...pts.values()]; pinch = {d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}; return; }
    const s = pos(e), p = toWorld(s.x, s.y);
    if (tool === "hand" || e.button === 1 || spaceHeld){ act = {pan: s, vx: view.x, vy: view.y}; return; }
    if (e.button === 2) return;
    if (layerOf(tool)){ if (!before || before.width !== doc.w || before.height !== doc.h) before = mk(doc.w, doc.h); const g = g2(before); g.globalCompositeOperation = "copy"; g.drawImage(L[layerOf(tool)], 0, 0); act = {rect: [1e9, 1e9, -1e9, -1e9], last: p, at: p, before}; dab(p.x, p.y); return paint(); }
    if (tool === "line"){ const q = straight[line] ? snapEnd(p, e) : p; act = {ruler: !!straight[line], line: {t: "p", k: line, p: [Math.round(q.x), Math.round(q.y)], w: +lineW(), c: color}}; return; }
    if (tool === "stamp"){ act = {drop: p, was: copyObjs()}; drop(p); return paint(); }
    if (tool === "label") return addLabel(p);
    if (tool === "move"){ if (sel && doc.objs.includes(sel) && sel.t !== "p"){ const b = bounds(sel), q = local(b, p), t = 15 / view.z; if (Math.hypot(q.x - b.w / 2, q.y - b.h / 2) < t){ act = {size: Math.hypot(p.x - sel.x, p.y - sel.y) || 1, s: sel.s, was: copyObjs()}; return; } if (Math.hypot(q.x, q.y + b.h / 2 + 26 / view.z) < t){ act = {turn: Math.atan2(p.y - sel.y, p.x - sel.x) - (sel.r || 0), was: copyObjs()}; return; } }
      sel = pick(p); act = sel ? {drag: p, o: {...sel, p: sel.p && [...sel.p]}, was: copyObjs()} : {pan: s, vx: view.x, vy: view.y}; opts(); paint(); }
  }
  const straight = {wall: true}; // drag from one end to the other; everything else follows the hand
  /* where a line's end really goes: onto the end of a line of the same kind if it's close, else onto the grid */
  function snapEnd(p, e, free){
    if (e.altKey) return p; const near = 14 / view.z; let best = null, bd = near;
    for (const o of doc.objs) if (o.t === "p" && o.k === line) for (const i of [0, o.p.length - 2]){ const d = Math.hypot(o.p[i] - p.x, o.p[i + 1] - p.y); if (d < bd){ bd = d; best = {x: o.p[i], y: o.p[i + 1]}; } }
    if (best) return best; if (free || !(doc.dungeon || doc.grid === "square") || !doc.cell) return p; const c = doc.cell / 2; return {x: Math.round(p.x / c) * c, y: Math.round(p.y / c) * c};
  }
  /* a river that stops at another one runs into its middle; the same for roads and trails */
  function flowInto(l){
    if (!["river", "road", "trail"].includes(l.k)) return; const n = l.p.length;
    for (const at of [0, n - 2]){ const x = l.p[at], y = l.p[at + 1]; let best = null, bd = 1e9;
      for (const o of doc.objs) if (o.t === "p" && o.k === l.k) for (let i = 0; i < o.p.length - 2; i += 2){ const ax = o.p[i], ay = o.p[i + 1], dx = o.p[i + 2] - ax, dy = o.p[i + 3] - ay, u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), qx = ax + u * dx, qy = ay + u * dy, d = Math.hypot(x - qx, y - qy); if (d < bd && d < (o.w + l.w) / 2 + 10){ bd = d; best = [qx, qy]; } }
      if (best){ const add = best.map(Math.round); if (at) l.p.push(...add); else l.p.unshift(...add); } }
  }
  const widths = {}; const lineW = () => widths[line] || LINES[line][1];
  function moved(e){
    const s = pos(e), p = toWorld(s.x, s.y); if (!pts.has(e.pointerId)){ if (e.pointerType !== "touch"){ hover = p; paint(); } return; } pts.set(e.pointerId, s);
    if (pinch && pts.size === 2){ const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2; view.x += x - pinch.x; view.y += y - pinch.y; zoom(x, y, d / pinch.d); pinch = {d, x, y}; return; }
    if (!act) return; hover = null;
    if (act.pan){ view.x = act.vx + s.x - act.pan.x; view.y = act.vy + s.y - act.pan.y; }
    else if (act.rect){ act.at = p; brushTo(p); }
    else if (act.line){ const l = act.line.p, n = l.length;
      if (act.ruler){ let q = snapEnd(p, e); if (e.shiftKey){ const dx = p.x - l[0], dy = p.y - l[1], t = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, r = Math.abs(dx * Math.cos(t) + dy * Math.sin(t)); q = {x: l[0] + Math.cos(t) * r, y: l[1] + Math.sin(t) * r}; } l.splice(2, 2, Math.round(q.x), Math.round(q.y)); }
      else if (Math.hypot(p.x - l[n - 2], p.y - l[n - 1]) > 7 / Math.max(.4, view.z)) l.push(Math.round(p.x), Math.round(p.y)); }
    else if (act.drop){ if (Math.hypot(p.x - act.drop.x, p.y - act.drop.y) > stSize * (scatter > 1 ? .9 : .55)){ act.drop = p; drop(p); } }
    else if (act.drag){ const dx = p.x - act.drag.x, dy = p.y - act.drag.y; act.did = act.did || Math.hypot(dx, dy) * view.z > 3; if (act.did){ if (sel.t === "p") sel.p = act.o.p.map((v, i) => Math.round(v + (i % 2 ? dy : dx))); else { sel.x = Math.round(act.o.x + dx); sel.y = Math.round(act.o.y + dy); } } }
    else if (act.size){ sel.s = Math.max(10, Math.round(act.s * Math.hypot(p.x - sel.x, p.y - sel.y) / act.size)); act.did = 1; }
    else if (act.turn != null){ let a = Math.atan2(p.y - sel.y, p.x - sel.x) - act.turn; if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; sel.r = Math.round(a * 1000) / 1000; act.did = 1; }
    paint();
  }
  function upp(e){
    if (!pts.delete(e.pointerId)) return; if (pinch){ if (pts.size < 2) pinch = null; return; } const a = act; act = null; if (!a) return; act = a;
    if (a.rect) endBrush(); else if (a.line){ if (a.line.p.length > 2 && !(a.ruler && a.line.p[0] === a.line.p[2] && a.line.p[1] === a.line.p[3])){ const l = a.line; act = null; if (!a.ruler) flowInto(l); withObjs(() => doc.objs.push(l)); } } else if (a.was && (a.drop || a.did)) push({objs: a.was});
    act = null; paint();
  }
  function zoom(x, y, f){ const w = toWorld(x, y); view.z = Math.min(5, Math.max(.08, view.z * f)); view.x = x - w.x * view.z; view.y = y - w.y * view.z; paint(); }
  function fit(){ if (!doc || !wrap?.clientWidth) return; const W = wrap.clientWidth, H = wrap.clientHeight; view.z = Math.min((W - 24) / doc.w, (H - 24) / doc.h); view.x = (W - doc.w * view.z) / 2; view.y = (H - doc.h * view.z) / 2; paint(); }
  function labelForm(title, o, done){
    modal(title, body => { const t = el("input", {class: "field", value: o.txt || "", maxlength: 80, placeholder: "The Sunken Coast"}); let f = o.f || font, c = o.c || "#fff8ea", b = o.b || 0, sp = o.sp || 0, s = o.s || Math.round(38 / Math.max(.35, Math.min(1.5, view.z)));
      const go = () => { if (!t.value.trim()) return closeModal(); font = f; closeModal(); done({txt: t.value.trim(), f, c, b, sp, s}); }; t.addEventListener("keydown", e => e.key === "Enter" && go());
      const rng = (lab, v, min, max, step, fn) => el("div", {}, el("label", {class: "lab"}, lab), el("input", {type: "range", min, max, step, value: v, "aria-label": lab, style: "width:100%", oninput: e => fn(+e.target.value)}));
      body.append(t, el("div", {class: "setrow start wrap"}, el("select", {class: "field", style: "width:auto", "aria-label": "Lettering", onchange: e => f = e.target.value}, ...[["fancy", "Storybook"], ["book", "Italic"], ["plain", "Plain"]].map(([v, n]) => el("option", {value: v, selected: v === f}, n))), el("label", {}, "Colour ", el("input", {type: "color", value: c, oninput: e => c = e.target.value}))),
        rng("Size", s, 12, 200, 1, v => s = v), rng("Curve", b, -1, 1, .05, v => b = v), rng("Space between letters", sp, 0, 1, .05, v => sp = v), el("div", {class: "setrow", style: "justify-content:flex-end;margin-top:10px"}, el("button", {class: "btn primary", onclick: go}, "OK"))); setTimeout(() => t.focus(), 40); });
  }
  const addLabel = p => { pts.clear(); labelForm("Name a place", {}, o => withObjs(() => doc.objs.push({t: "l", x: Math.round(p.x), y: Math.round(p.y), ...o}))); };

  /* ---------------------------------------------------------------- saving, opening, showing */
  async function pack(){
    const png = async c => { const b = await blobOf(c, "image/png"); return b64(await b.arrayBuffer()); }, {id, pre: _p, rec, ...d} = doc;
    return JSON.stringify({v: 1, ...d, land_: L.bg ? "" : await png(L.land), paint_: await png(L.paint), fog_: await png(L.fog)});
  }
  async function save(quiet){
    if (!doc || saving) return; saving = true; bar(); const d = doc, secret = d.pre === "dmp";
    try {
      const body = await pack(), old = PX.get(room, d.pre + ":" + d.id) || {}, th = await blobOf(await flatten(d, L, {max: 520}), "image/webp", .82), ex = {hidden: true, ...(secret ? {secret: true} : {})};
      const f = await Sync.upload(room, new File([body], "map.json", {type: "application/json"}), null, ex), t = await Sync.upload(room, new File([th], "map.webp", {type: "image/webp"}), null, ex);
      await Sync.put(room, d.pre + ":" + d.id, {name: d.name, folder: d.folder || "", by: old.by_ || PX.uid(), by_: old.by_ || PX.uid(), file: f.id, thumb: t.id, w: d.w, h: d.h, cell: d.grid === "square" ? d.cell : 0, at: Date.now()});
      for (const x of [old.file, old.thumb]) if (x) await Sync.put(room, (secret ? "dmf:" : "f:") + x, {id: x, deleted: true}).catch(() => {});
      dirty = false; if (!quiet) toast("Saved.");
    } catch (e){ toast("The map wasn't saved: " + e.message, 6000); } finally { saving = false; bar(); }
  }
  async function unpack(r, p, id){
    const m = PX.get(r, p + ":" + id); if (!m) throw new Error("That map isn't here any more."); room = r;
    const j = JSON.parse(new TextDecoder().decode(await Sync.fileData(r, m.file))), {land_, paint_, fog_, ...d} = j; d.id = id; d.pre = p; d.name = m.name; d.folder = m.folder || ""; const l = layers(d.w, d.h);
    for (const [k, v] of [["land", land_], ["paint", paint_], ["fog", fog_]]) if (v) g2(l[k]).drawImage(await loadImg("data:image/png;base64," + v), 0, 0);
    if (d.bg) l.bg = await loadImg(await Sync.fileURL(r, d.bg)); coast(d, l); compose(d, l); return {d, l};
  }
  async function begin(start, name, size, picture){
    room = R(); const s = STARTS[start]; let [, w, h, cell] = Array.isArray(size) ? ["", ...size] : SIZES[size || s.size || "medium"], bg = null; if (!picture) [w, h] = okSize(w, h);
    if (picture){ bg = await loadImg(await Sync.fileURL(room, picture)); const k = Math.min(1, 2800 / Math.max(bg.width, bg.height)); w = Math.round(bg.width * k); h = Math.round(bg.height * k); }
    const d = {id: randHex(8), pre: pre(), name, folder: folder || "", w, h, sea: s.sea || "water", land: s.land || "grass", objs: [], grid: s.cell || cell ? "square" : "", cell: cell || s.cell || 70, frame: 0, ...(s.full ? {full: 1} : {}), ...(s.sepia ? {sepia: 1} : {}), ...(s.dungeon ? {dungeon: 1} : {}), ...(picture ? {bg: picture} : {})};
    L = layers(w, h); L.bg = bg; stSize = Math.round(Math.max(w, h) / 16 / 5) * 5; bsize = Math.round(w / 14); if (s.full || bg){ const g = g2(L.land); g.fillStyle = "#000"; g.fillRect(0, 0, w, h); } coast(d, L); compose(d, L); edit(d); if (bg) tool = "stamp"; else if (s.full){ tool = "paint"; } else tool = "land"; if (s.dungeon){ cat = "Dungeon"; stampId = "table"; line = "wall"; bsize = 120; rough = .1; } dirty = true; build();
  }
  function edit(d){ doc = d; sel = act = null; undoS = []; redoS = []; dirty = false; hover = null; document.fonts?.load?.('20px "IM Fell English SC"').catch(() => {}); }
  async function openMap(p, id){ try { toast("Opening the map…"); const {d, l} = await unpack(R(), p, id); L = l; edit(d); build(); } catch (e){ toast(e.message, 5000); } }
  async function close(){ if (dirty){ const r = await new Promise(ok => modal("Save this map?", b => b.append(el("p", {}, "You changed it since it was last saved."), el("div", {class: "setrow", style: "justify-content:flex-end"}, el("button", {class: "btn danger", onclick: () => { closeModal(); ok("no"); }}, "Don't save"), el("button", {class: "btn", onclick: () => { closeModal(); ok(""); }}, "Keep drawing"), el("button", {class: "btn primary", onclick: () => { closeModal(); ok("yes"); }}, "Save"))))); if (!r) return; if (r === "yes"){ await save(true); if (dirty) return; } } doc = null; L = {}; before = null; PX.redraw("maps"); }
  async function showNow(d, l){ const f = await PX.upload(new File([await blobOf(await flatten(d, l, {fog: true, max: 2400}))], "map.webp", {type: "image/webp"})); const old = PX.get(R(), "ms:now"); await Sync.put(R(), "ms:now", {file: f.id, name: d.name, map: d.id, at: Date.now()}); if (old?.file) Sync.put(R(), "f:" + old.file, {id: old.file, deleted: true}).catch(() => {}); }
  const isShown = () => doc && PX.get(R(), "ms:now")?.map === doc.id;
  let rt = 0; function reshow(){ if (!PX.isDM() || !isShown()) return; clearTimeout(rt); rt = setTimeout(() => doc && showNow(doc, L).catch(e => toast(e.message)), 1200); }
  /* a picture of a map by its id, for the whiteboard */
  // raw: the Dungeon Master gets the map without its fog, as a secret picture, and the fog beside it
  async function flat(key, raw = false){ const [p, id] = key.split(":"), {d, l} = doc && doc.id === id ? {d: doc, l: L} : await unpack(R(), p, id); const c = await flatten(d, l, {fog: !raw, max: 2600}), f = await PX.upload(new File([await blobOf(c)], "map.webp", {type: "image/webp"}), {max: 2600, secret: raw}); return {id: f.id, fog: raw && d.fogOn ? l.fog : null, cell: d.grid === "square" ? Math.round(d.cell * c.width / d.w) : 0}; }
  async function sendToPlayers(){ try { await showNow(doc, L); toast("The players see this map now, in their Maps tab.", 5000); bar(); } catch (e){ toast(e.message, 5000); } }

  /* ---------------------------------------------------------------- the maker's screen */
  const TOOLS = [["land", "Land", "🏝"], ["sea", "Erase land", "🌊"], ["paint", "Ground", "🖌"], ["smooth", "Erase ground", "🧽"], ["line", "Rivers, roads, walls", "〰"], ["stamp", "Stamps", "⛰"], ["label", "Names", "Aa"], ["move", "Change things", "✥"], ["fog", "Fog", "🌫"], ["clear", "Clear fog", "☀"], ["hand", "Move around", "✋"]];
  function build(){
    root = PX.tabs.maps.view; if (!doc) return; cv = el("canvas", {tabindex: 0, "aria-label": "Map"}); cx = cv.getContext("2d"); wrap = el("div", {class: "map-wrap"}, cv);
    root.replaceChildren(el("div", {class: "map-bar", id: "mapBar"}), el("div", {class: "map-main"}, el("div", {class: "map-tools", id: "mapTools"}), wrap, el("div", {class: "map-opts", id: "mapOpts", "data-scroll": "mo"}))); 
    cv.addEventListener("pointerdown", down); cv.addEventListener("pointermove", moved); cv.addEventListener("pointerup", upp); cv.addEventListener("pointercancel", upp); cv.addEventListener("pointerleave", () => { hover = null; paint(); }); cv.addEventListener("contextmenu", e => e.preventDefault());
    cv.addEventListener("wheel", e => { e.preventDefault(); if (e.ctrlKey || !e.shiftKey) zoom(e.offsetX, e.offsetY, Math.exp(-e.deltaY * .0015)); else { bsize = Math.max(6, Math.min(500, bsize - Math.sign(e.deltaY || e.deltaX) * 8)); opts(); paint(); } }, {passive: false});
    new ResizeObserver(() => { if (!view.set && wrap.clientWidth){ view.set = 1; fit(); } else paint(); }).observe(wrap); view.set = 0; bar(); tools(); opts(); setTimeout(fit, 30);
  }
  function setTool(t){ tool = t; if (t !== "move") sel = null; cv.style.cursor = t === "hand" ? "grab" : t === "move" ? "default" : "crosshair"; tools(); opts(); paint(); }
  function tools(){ $("#mapTools")?.replaceChildren(...TOOLS.filter(t => (PX.isDM() || !["fog", "clear"].includes(t[0])) && !(L.bg && ["land", "sea"].includes(t[0]))).map(([t, n, g]) => el("button", {title: n, "aria-label": n, "aria-pressed": t === tool, onclick: () => setTool(t)}, el("span", {}, g), el("small", {}, n)))); }
  function bar(){
    const b = $("#mapBar"); if (!b || !doc) return; const dm = PX.isDM(), shown = isShown();
    b.replaceChildren(el("button", {class: "btn small", onclick: close}, "‹ All maps"), el("button", {class: "btn ghost map-name", title: "Rename", onclick: async () => { const n = await askText("Name of the map", doc.name); if (n){ doc.name = n; dirty = true; bar(); } }}, doc.name, dirty ? " •" : ""),
      el("button", {class: "btn icon", title: "Undo (Ctrl+Z)", "aria-label": "Undo", disabled: !undoS.length, onclick: () => swap(undoS, redoS)}, icon("undo")), el("button", {class: "btn icon flip", title: "Redo (Ctrl+Y)", "aria-label": "Redo", disabled: !redoS.length, onclick: () => swap(redoS, undoS)}, icon("undo")), el("button", {class: "btn icon", title: "Fit the whole map", "aria-label": "Fit the whole map", onclick: fit}, "⤢"),
      el("button", {class: "btn small primary", disabled: saving, onclick: () => save()}, saving ? "Saving…" : "Save"), dm ? el("button", {class: "btn small" + (shown ? " on" : ""), title: "Players see this map, with the fog covering what they haven't found", onclick: sendToPlayers}, shown ? "Update players' map" : "Show players") : "",
      el("button", {class: "btn small", onclick: async () => { try { toast("Putting it on the whiteboard…"); const f = await flat(doc.pre + ":" + doc.id, dm); PX.go("board"); Board.addMap(f.id, f.cell, f.fog); } catch (e){ toast(e.message, 5000); } }}, "To the whiteboard"),
      el("button", {class: "btn small", title: "Save as a picture on this device", onclick: async () => download(safeName(doc.name) + ".png", await blobOf(await flatten(doc, L), "image/png"), "image/png")}, "⤓ Picture"), el("button", {class: "btn small", onclick: settings}, "⚙"), PX.popBtn("maps") || "");
  }
  const slider = (lab, v, min, max, step, fn) => el("label", {class: "map-sl"}, el("span", {}, lab), el("input", {type: "range", min, max, step, value: v, "aria-label": lab, oninput: e => { fn(+e.target.value); paint(); }}));
  const swatches = (cur, on) => el("div", {class: "tex-grid"}, ...Object.entries(MapArt.TEX).map(([k, [n]]) => { const c = mk(56, 56); g2(c).drawImage(MapArt.tile(k), 0, 0, 130, 130, 0, 0, 56, 56); return el("button", {class: "tex" + (k === cur ? " on" : ""), title: n, "aria-label": n, onclick: () => on(k)}, c, el("small", {}, n)); }));
  function opts(){
    const o = $("#mapOpts"); if (!o || !doc) return; const top = o.scrollTop, brush = slider("Brush size", bsize, 8, 400, 2, v => bsize = v); let body = [];
    if (tool === "land" || tool === "sea") body = [brush, slider("Rough edge", rough, 0, 1, .05, v => { rough = v; tipKey = ""; })];
    if (tool === "paint" || tool === "smooth") body = [brush, slider("Strength", strength, .1, 1, .05, v => strength = v), ...(tool === "paint" ? [swatches(tex, k => { tex = k; opts(); })] : [])];
    if (tool === "line") body = [el("div", {class: "seg wrap"}, ...Object.entries(LINES).map(([k, [n]]) => el("button", {class: "btn small" + (k === line ? " on" : ""), onclick: () => { line = k; opts(); }}, n))), slider("Width", lineW(), 1, 60, 1, v => widths[line] = v), line === "pencil" || line === "border" ? el("label", {class: "map-sl"}, el("span", {}, "Colour"), el("input", {type: "color", value: color, oninput: e => color = e.target.value})) : null, el("div", {class: "seg"}, ...[[true, "Straight"], [false, "Freehand"]].map(([v, n]) => el("button", {"aria-pressed": !!straight[line] === v, onclick: () => { straight[line] = v; opts(); }}, n))), straight[line] ? el("p", {class: "note"}, "Drag from one end to the other, at any angle. Ends catch on each other" + (doc.dungeon || doc.grid === "square" ? " and on the grid" : "") + ". Hold Alt to place them freely, or Shift for exact diagonals.") : ["river", "road"].includes(line) ? el("p", {class: "note"}, `End ${line === "river" ? "a river" : "a road"} on another one and they join.`) : null];
    if (tool === "stamp") body = [slider("Size", stSize, 20, 500, 5, v => stSize = v), slider("How many at once", scatter, 1, 12, 1, v => scatter = v), el("div", {class: "seg wrap"}, ...[...new Set(Object.values(MapArt.STAMPS).map(s => s[1])), "My own"].map(c => el("button", {class: "btn small" + (c === cat ? " on" : ""), onclick: () => { cat = c; opts(); }}, c))),
      el("div", {class: "stamp-grid"}, ...(cat === "My own" ? [...(JSON.parse(localStorage.getItem("sl.stamps") || "[]")).filter(id => (R().get("f:" + id) || R().get("dmf:" + id))).map(id => el("button", {class: "stamp" + (own === id ? " on" : ""), "aria-label": "Your stamp", onclick: () => { own = id; opts(); }}, PX.pic(id, {alt: ""}, 160))), el("button", {class: "stamp add", onclick: () => PX.pickPicture("Use a drawing as a stamp", id => { const xs = JSON.parse(localStorage.getItem("sl.stamps") || "[]").filter(x => x !== id); localStorage.setItem("sl.stamps", JSON.stringify([id, ...xs].slice(0, 60))); own = id; opts(); }, {secret: PX.isDM()})}, "+", el("small", {}, "Add a drawing"))]
        : Object.entries(MapArt.STAMPS).filter(([, s]) => s[1] === cat).map(([k, s]) => { const im = MapArt.stamp(k, 0, 72, doc.sepia), c = mk(im.width, im.height); g2(c).drawImage(im, 0, 0); return el("button", {class: "stamp" + (!own && k === stampId ? " on" : ""), title: s[0], "aria-label": s[0], onclick: () => { own = ""; stampId = k; opts(); }}, c, el("small", {}, s[0])); })))];
    if (tool === "move" && sel) body = [el("div", {class: "setrow start wrap"}, sel.t === "l" ? el("button", {class: "btn small", onclick: () => labelForm("Change the name", sel, o2 => withObjs(() => Object.assign(sel, o2)))}, "Edit…") : null, sel.t === "s" || sel.t === "i" ? el("button", {class: "btn small", onclick: () => withObjs(() => { sel.fl = sel.fl ? 0 : 1; })}, "Flip") : null, sel.t !== "p" ? el("button", {class: "btn small", onclick: () => withObjs(() => { sel.lay = (sel.lay || 0) + 1; })}, "Forward") : null, sel.t !== "p" ? el("button", {class: "btn small", onclick: () => withObjs(() => { sel.lay = (sel.lay || 0) - 1; })}, "Back") : null, el("button", {class: "btn small", onclick: () => withObjs(() => { const c = JSON.parse(JSON.stringify(sel)); if (c.p) c.p = c.p.map(v => v + 30); else { c.x += 40; c.y += 30; } doc.objs.push(c); sel = c; })}, "Copy"), el("button", {class: "btn small danger", onclick: removeSel}, "Remove"))];
    if (tool === "fog" || tool === "clear") body = [brush, el("div", {class: "setrow start wrap"}, el("button", {class: "btn small", onclick: () => fogAll(true)}, "Cover the whole map"), el("button", {class: "btn small", onclick: () => fogAll(false)}, "Clear it all")), el("p", {class: "note"}, isShown() ? "The players' map follows as you uncover it." : "Players see the fog as solid darkness once you press Show players.")];
    o.replaceChildren(el("p", {class: "note"}, HINT[tool]), ...body.filter(Boolean)); o.scrollTop = top;
  }
  function removeSel(){ if (!sel) return; withObjs(() => { doc.objs = doc.objs.filter(x => x !== sel); sel = null; }); opts(); }
  function fogAll(on){ const g = g2(L.fog), px = g.getImageData(0, 0, doc.w, doc.h); g.globalCompositeOperation = "source-over"; g.clearRect(0, 0, doc.w, doc.h); if (on){ g.fillStyle = "#000"; g.fillRect(0, 0, doc.w, doc.h); } doc.fogOn = on ? 1 : 0; push({layer: "fog", x: 0, y: 0, px}); paint(); reshow(); }
  /* a size in squares, for a new map or one that's already drawn */
  function sizeForm(w, h, cell, on){
    const f = (l, v, attrs) => { const i = el("input", {type: "number", class: "field", value: v, "aria-label": l, style: "width:90px", oninput: () => tell(), ...attrs}); return [el("div", {}, el("label", {class: "lab"}, l), i), i]; }, note = el("p", {class: "note"});
    const [a, ai] = f("Squares across", Math.round(w / cell), {min: 3, max: 200}), [b, bi] = f("Squares down", Math.round(h / cell), {min: 3, max: 200}), [c, ci] = f("Dots per square", cell, {min: 20, max: 200});
    const get = () => okSize(+ai.value * +ci.value, +bi.value * +ci.value), tell = () => { try { const [x, y] = get(); note.textContent = `${x} by ${y} dots.` + (x * y > 9e6 ? " That's a big one: drawing may feel slow on an older computer." : ""); on([x, y, +ci.value]); } catch (e){ note.textContent = e.message; on(null); } }; tell();
    return el("div", {}, el("div", {class: "setrow start wrap"}, a, b, c), note);
  }
  function resize(){
    let to = null, mid = true; modal("Change the map's size", b => b.append(el("p", {class: "note"}, "Everything you've drawn stays the same size. A bigger map gets more room around it; a smaller one is cut at the edges."), sizeForm(doc.w, doc.h, doc.cell || 70, x => to = x),
      el("div", {class: "seg"}, ...[[true, "Keep it in the middle"], [false, "Keep it at the top left"]].map(([v, n]) => el("button", {"aria-pressed": v === mid, onclick: e => { mid = v; for (const x of e.target.parentNode.children) x.setAttribute("aria-pressed", x === e.target); }}, n))),
      el("div", {class: "setrow end"}, el("button", {class: "btn primary", onclick: () => { if (!to) return; const [w, h, cell] = to; closeModal(); setSize(w, h, mid, cell); }}, "Change it")))); }
  function setSize(w, h, mid, cell){
    const c = doc.cell || 1, snap = v => doc.grid === "square" ? Math.round(v / c) * c : Math.round(v), dx = mid ? snap((w - doc.w) / 2) : 0, dy = mid ? snap((h - doc.h) / 2) : 0, l = layers(w, h), old = L;
    for (const k of ["land", "paint", "fog"]){ const g = g2(l[k]); if (k === "land" && doc.full || k === "fog" && doc.fogOn){ g.fillStyle = "#000"; g.fillRect(0, 0, w, h); g.clearRect(dx, dy, doc.w, doc.h); } g.drawImage(old[k], dx, dy); }
    for (const o of doc.objs) if (o.t === "p") o.p = o.p.map((v, i) => v + (i % 2 ? dy : dx)); else { o.x += dx; o.y += dy; }
    doc.w = w; doc.h = h; if (cell) doc.cell = cell; L = l; undoS = []; redoS = []; sel = null; before = null; dirty = true; coast(doc, L); compose(doc, L); bar(); opts(); fit(); toast(`The map is ${w} by ${h} now.`);
  }
  function settings(){
    modal("Map settings", body => { const re = () => { dirty = true; coast(doc, L); compose(doc, L); bar(); paint(); };
      body.append(el("label", {class: "lab"}, "Grid"), el("div", {class: "seg"}, ...[["", "None"], ["square", "Squares"], ["hex", "Hexes"]].map(([v, n]) => el("button", {class: "btn small" + ((doc.grid || "") === v ? " on" : ""), onclick: () => { doc.grid = v; dirty = true; paint(); settings(); }}, n))), slider("Size of a square", doc.cell, 20, 200, 1, v => { doc.cell = v; dirty = true; }),
        el("label", {class: "check"}, el("input", {type: "checkbox", checked: !!doc.frame, onchange: e => { doc.frame = e.target.checked ? 1 : 0; dirty = true; paint(); }}), " A frame around the map"), el("label", {class: "check"}, el("input", {type: "checkbox", checked: !!doc.sepia, onchange: e => { doc.sepia = e.target.checked ? 1 : 0; re(); }}), " Brown ink, like an old map"), el("label", {class: "check"}, el("input", {type: "checkbox", checked: !!doc.dungeon, onchange: e => { doc.dungeon = e.target.checked ? 1 : 0; re(); }}), " Dungeon edges instead of a coastline"),
        L.bg ? null : el("div", {class: "setrow start wrap"}, el("button", {class: "btn small", onclick: resize}, "Change the map's size…"), el("span", {class: "note"}, `Now ${doc.w} by ${doc.h} dots`)), L.bg ? null : el("label", {class: "lab"}, "The land"), L.bg ? null : swatches(doc.land, k => { doc.land = k; re(); settings(); }), L.bg ? null : el("label", {class: "lab"}, "Around the land"), L.bg ? null : swatches(doc.sea, k => { doc.sea = k; re(); settings(); }), el("label", {class: "lab"}, "Folder"), PX.field("mfold", doc.folder, v => { doc.folder = v.trim().slice(0, 60); dirty = true; bar(); }, {placeholder: "Kingdom of Aldermoor", maxlength: 60})); }, {wide: true});
  }
  addEventListener("keydown", e => {
    if (!doc || !PX.shown("maps") || e.target.closest?.("input,textarea,select,[contenteditable]") || $("#overlay").firstChild) return; const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z"){ e.preventDefault(); e.shiftKey ? swap(redoS, undoS) : swap(undoS, redoS); } else if ((e.ctrlKey || e.metaKey) && k === "y"){ e.preventDefault(); swap(redoS, undoS); } else if ((e.ctrlKey || e.metaKey) && k === "s"){ e.preventDefault(); save(); }
    else if (k === "[" || k === "]"){ bsize = Math.max(8, Math.min(400, bsize * (k === "[" ? .85 : 1.18) | 0)); opts(); paint(); } else if ((k === "delete" || k === "backspace") && sel){ e.preventDefault(); removeSel(); } else if (k === " "){ e.preventDefault(); spaceHeld = true; }
  });
  addEventListener("keyup", e => { if (e.key === " ") spaceHeld = false; });
  addEventListener("beforeunload", e => { if (doc && dirty){ e.preventDefault(); e.returnValue = ""; } });
  setInterval(() => { if (doc && dirty && !act && !saving && PX.get(room, doc.pre + ":" + doc.id)) save(true); }, 90000);

  /* ---------------------------------------------------------------- the list of maps */
  const list = (r = R()) => [...PX.items(r, "mp").map(m => ({...m, pre: "mp"})), ...(PX.isDM() ? PX.items(r, "dmp").map(m => ({...m, pre: "dmp"})) : [])].sort((a, b) => (b.at || 0) - (a.at || 0));
  function newMap(){
    modal("New map", body => { let k = "world", size = "", name = ""; const n = el("input", {class: "field", placeholder: "Name of the map", maxlength: 80, oninput: e => name = e.target.value}), box = el("div", {class: "map-starts"}), sz = el("select", {class: "field", style: "width:auto", "aria-label": "Size", onchange: e => { size = e.target.value; ownBox.replaceChildren(...(size === "custom" ? [sizeForm(1800, 1200, 60, x => own2 = x)] : [])); }}), ownBox = el("div"); let own2 = null;
      const drawK = () => { box.replaceChildren(...Object.entries(STARTS).map(([id, s]) => { const c = mk(120, 64), g = g2(c); if (s.sea){ fill(g, s.sea, 0, 0, 120, 64); g.fillStyle = g.createPattern(MapArt.tile(s.land), "repeat"); g.strokeStyle = s.sepia ? "#4a2f1b" : "#1d1410"; g.lineWidth = 2; g.beginPath(); if (s.full) g.rect(-5, -5, 140, 80); else if (s.dungeon) for (const r of [[14, 12, 40, 26], [70, 26, 36, 28], [54, 30, 16, 9]]) g.rect(...r); else g.ellipse(60, 33, 40, 21, .2, 0, 7); g.fill(); g.stroke(); } else { g.fillStyle = "#3a2830"; g.fillRect(0, 0, 120, 64); g.strokeStyle = "#ffe3da"; g.lineWidth = 2.5; g.strokeRect(40, 16, 40, 32); g.beginPath(); g.moveTo(43, 44); g.lineTo(54, 30); g.lineTo(62, 38); g.lineTo(68, 33); g.lineTo(77, 44); g.moveTo(71, 24); g.arc(69, 24, 2.5, 0, 7); g.stroke(); } return el("button", {class: "map-start" + (id === k ? " on" : ""), onclick: () => { k = id; drawK(); }}, c, el("b", {}, s.name), el("small", {}, s.hint)); })); sz.hidden = k === "picture"; sz.replaceChildren(...Object.entries(SIZES).map(([v, s]) => el("option", {value: v, selected: v === (STARTS[k].size)}, s[1] ? `${s[0]} · ${s[1]} × ${s[2]}` : s[0]))); size = ""; ownBox.replaceChildren(); };
      drawK(); body.append(n, box, ownBox, el("div", {class: "setrow"}, sz, el("button", {class: "btn primary", onclick: () => { const nm = name.trim() || "Untitled map"; if (size === "custom" && k !== "picture"){ if (!own2) return toast("Check the size first."); size = own2; } closeModal(); if (k === "picture") PX.pickPicture("The map picture", id => begin(k, nm, "", id).catch(e => toast(e.message, 5000)), {secret: PX.isDM()}); else begin(k, nm, size).catch(e => toast(e.message, 5000)); }}, "Start drawing"))); setTimeout(() => n.focus(), 40); }, {wide: true});
  }
  async function menu(m){ const room = R(), k = m.pre + ":" + m.id, put = ch => PX.patch(room, k, ch);
    modal(m.name, body => body.append(el("div", {class: "menu-col"}, el("button", {class: "btn", onclick: () => { closeModal(); openMap(m.pre, m.id); }}, "Open"), el("button", {class: "btn", onclick: async () => { const n = await askText("Rename map", m.name); if (n) put({name: n}); }}, "Rename…"), el("button", {class: "btn", onclick: async () => { const n = await askText("Move to a folder", m.folder || "", "Folder (empty for none)"); if (n != null) put({folder: n}); }}, "Move to a folder…"),
      el("button", {class: "btn", onclick: async () => { closeModal(); try { const {d, l} = await unpack(room, m.pre, m.id); d.id = randHex(8); d.name = m.name + " copy"; L = l; edit(d); dirty = true; build(); } catch (e){ toast(e.message, 5000); } }}, "Make a copy"), el("button", {class: "btn danger", onclick: async () => { if (await ask(`Delete the map “${m.name}”?`, "Delete it")){ const p = m.pre === "dmp" ? "dmf:" : "f:"; await PX.del(room, k); for (const x of [m.file, m.thumb]) if (x) await Sync.put(room, p + x, {id: x, deleted: true}); } }}, "Delete")))); }
  const card = (m, on) => el("div", {class: "map-card"}, el("button", {class: "map-open", onclick: on || (() => openMap(m.pre, m.id))}, m.thumb ? PX.pic(m.thumb, {alt: ""}, 520) : null, el("b", {}, m.name), el("small", {}, m.pre === "dmp" ? "Only you" : "Everyone")), on ? null : el("button", {class: "btn icon map-more", title: "More", "aria-label": "More", onclick: () => menu(m)}, "⋯"));
  function render(v, r){
    if (doc){ if (room !== r || (!PX.isDM() && doc.pre === "dmp")){ if (dirty && room !== r) toast("Your map is still open in the other campaign."); if (room === r) doc = null; } else { if (!$("#mapBar")) build(); else bar(); return; } }
    const now = PX.get(r, "ms:now"), all = list(r), folders = [...new Set(all.map(m => m.folder).filter(Boolean))].sort(); if (folder && !folders.includes(folder)) folder = null;
    const xs = all.filter(m => folder == null ? q ? 1 : !m.folder : m.folder === folder).filter(m => !q || m.name.toLowerCase().includes(q));
    v.replaceChildren(PX.head("maps", "Maps", el("button", {class: "btn primary", onclick: newMap}, "+ New map")),
      el("div", {class: "px-scroll", "data-scroll": "maps"},
        now ? el("section", {class: "px-card map-now"}, el("div", {class: "setrow"}, el("h3", {}, now.name || "The map on the table"), PX.isDM() ? el("button", {class: "btn small", onclick: () => PX.del(r, "ms:now")}, "Take it away") : null), el("button", {class: "map-big", title: "See it bigger", onclick: () => PX.look(now.file, now.name)}, fileImg(r, now.file, {alt: now.name || "Map"}))) : PX.isDM() ? null : el("p", {class: "note"}, "When the Dungeon Master shows a map, it appears here. You can draw your own too."),
        el("div", {class: "setrow start wrap"}, el("input", {class: "field", "data-f": "mapq", placeholder: "Search maps", value: q, style: "max-width:220px", oninput: e => { q = e.target.value.toLowerCase(); PX.redraw("maps"); }}), ...(folders.length ? [["", "All"], ...folders.map(f => [f, "📁 " + f])].map(([f, n]) => el("button", {class: "btn small" + ((folder || "") === f ? " on" : ""), onclick: () => { folder = f || null; PX.redraw("maps"); }}, n)) : [])),
        el("div", {class: "map-list"}, ...xs.map(m => card(m))), all.length ? null : PX.empty("No maps yet. Draw a continent, a dungeon or a tavern, or start from a picture.")));
  }
  function picker(fn){ const xs = list(); return xs.length ? el("div", {class: "map-list small"}, ...xs.map(m => card(m, () => fn(m.pre + ":" + m.id)))) : el("p", {class: "note"}, "None yet. Draw one in the Maps tab."); }
  PX.tab({id: "maps", name: "Maps", icon: "map", prefixes: ["mp", "dmp", "ms"], render, key: () => (doc ? "e" + doc.id : "l")});
  return {picker, flat, open: openMap, begin, list, save, busy: () => !!doc && dirty, get doc(){ return doc; }, get L(){ return L; }, setTool, set: o => { ({tex = tex, stampId = stampId, bsize = bsize, line = line, stSize = stSize, scatter = scatter} = o); own = ""; opts(); }, flatten: o => flatten(doc, L, o), view: () => view};
})();
