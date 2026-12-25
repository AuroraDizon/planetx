"use strict";
/* Fog of war on the whiteboard. The Dungeon Master paints it; players can't see what's behind it because
   it isn't sent to them:

     fg:<board>    where the fog lies (a small picture: painted = covered). Everyone gets this one.
     dmsrc:<id>    the real picture of a map that has fog on it. Players' own record of that map ("w:<id>")
                   only has a copy with the fog painted in, made again whenever the fog changes.
     dmw:<id>      a piece standing in the fog (with fg: 1) is kept here, and becomes "w:<id>" once the fog
                   over it is gone. Heroes, companions and whatever players put down always stay visible.

   All of that is done by the Dungeon Master's app, in settle(), after the fog or a piece has changed. */
const Fog = (() => {
  const SIDE = 900, INK = "#0b090d"; // the longest side of the fog picture
  const known = new Map(); // room and board → the fog as it is, unpacked
  const undoS = []; let smoke = null, wait = 0, running = false, again = false;
  const keyOf = bid => "fg:" + (bid || "main");
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  const pen = c => c.getContext("2d", {willReadFrequently: true});
  const load = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
  const on = (room, bid) => !!PX.get(room, keyOf(bid))?.on;

  /* the fog of a board: {x, y, w, h, c}. Null when there's none, undefined while it's still unpacking */
  function get(room, bid){
    const f = PX.get(room, keyOf(bid)); if (!f?.on) return null; const k = room.id + "|" + bid, s = known.get(k);
    if (s?.mask === f.mask || s?.busy) return s; if (s?.next === f.mask) return s.c ? s : undefined;
    const keep = s || {}; keep.next = f.mask; known.set(k, keep);
    load(f.mask).then(i => { if (keep.next !== f.mask || keep.busy) return; const c = canvas(i.width, i.height); pen(c).drawImage(i, 0, 0); Object.assign(keep, {x: f.x, y: f.y, w: f.w, h: f.h, base: f.base, c, mask: f.mask, next: "", px: null, look: null}); Board.render(); }, () => {});
    return keep.c ? keep : undefined;
  }
  // is this spot covered? undefined: don't know yet
  function at(room, bid, x, y){
    const s = get(room, bid); if (!s) return s === undefined ? undefined : false;
    const i = Math.floor((x - s.x) / s.w * s.c.width), j = Math.floor((y - s.y) / s.h * s.c.height); if (i < 0 || j < 0 || i >= s.c.width || j >= s.c.height) return false;
    s.px ||= pen(s.c).getImageData(0, 0, s.c.width, s.c.height).data; return s.px[(j * s.c.width + i) * 4 + 3] > 110;
  }

  /* ---- how it looks: slow dark smoke */
  function texture(){
    if (smoke) return smoke; const n = 256, c = canvas(n, n), g = c.getContext("2d"), px = g.createImageData(n, n), layers = [4, 8, 16, 32].map(q => ({q, v: Array.from({length: q * q}, Math.random)}));
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++){ let t = 0, k = .5; for (const {q, v} of layers){ const u = x / n * q, w = y / n * q, a = Math.floor(u), b = Math.floor(w), s = z => z * z * (3 - 2 * z), fu = s(u - a), fw = s(w - b), p = (i, j) => v[(j % q) * q + i % q]; t += k * ((p(a, b) * (1 - fu) + p(a + 1, b) * fu) * (1 - fw) + (p(a, b + 1) * (1 - fu) + p(a + 1, b + 1) * fu) * fw); k /= 2; }
      const e = Math.max(0, t - .3) * 48, i = (y * n + x) * 4; px.data[i] = 9 + e; px.data[i + 1] = 8 + e * .94; px.data[i + 2] = 12 + e * 1.12; px.data[i + 3] = 255; }
    g.putImageData(px, 0, 0); return smoke = c;
  }
  function draw(ctx, room, bid, alpha){
    const s = get(room, bid); if (!s) return;
    if (!s.look){ const c = s.pic ||= canvas(s.c.width, s.c.height); if (c.width !== s.c.width || c.height !== s.c.height){ c.width = s.c.width; c.height = s.c.height; } const g = c.getContext("2d"); g.globalCompositeOperation = "copy"; g.drawImage(s.c, 0, 0); g.globalCompositeOperation = "source-in"; g.fillStyle = g.createPattern(texture(), "repeat"); g.fillRect(0, 0, c.width, c.height); s.look = c; }
    ctx.save(); ctx.globalAlpha = alpha; ctx.imageSmoothingEnabled = true; ctx.drawImage(s.look, s.x, s.y, s.w, s.h); ctx.restore();
  }

  /* ---- painting it (the Dungeon Master) */
  const touched = s => { s.px = null; s.look = null; };
  function remember(s){ undoS.push({s, c: (() => { const c = canvas(s.c.width, s.c.height); pen(c).drawImage(s.c, 0, 0); return c; })()}); if (undoS.length > 12) undoS.shift(); }
  // begin a stroke; returns what to do with each point
  function brush(room, bid, cover, r){
    const s = get(room, bid); if (!s) return null; remember(s); s.busy = 1; const g = pen(s.c), k = s.c.width / s.w, R = Math.max(1.5, r * k); let last = null;
    const dab = (x, y) => { const z = g.createRadialGradient(x, y, 0, x, y, R); z.addColorStop(0, "#000"); z.addColorStop(.82, "#000"); z.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = z; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill(); };
    return p => { const x = (p.x - s.x) * k, y = (p.y - s.y) * k; g.globalCompositeOperation = cover ? "source-over" : "destination-out"; if (!last) dab(x, y); else { const d = Math.hypot(x - last.x, y - last.y), n = Math.max(1, Math.ceil(d / (R * .3))); for (let i = 1; i <= n; i++) dab(last.x + (x - last.x) * i / n, last.y + (y - last.y) * i / n); } last = {x, y}; g.globalCompositeOperation = "source-over"; touched(s); };
  }
  // a whole shape at once: points on the board
  async function shape(room, bid, cover, pts){
    const s = get(room, bid); if (!s || pts.length < 3) return; remember(s); const g = pen(s.c), k = s.c.width / s.w; g.globalCompositeOperation = cover ? "source-over" : "destination-out"; g.fillStyle = "#000"; g.beginPath(); for (const p of pts) g.lineTo((p.x - s.x) * k, (p.y - s.y) * k); g.closePath(); g.fill(); g.globalCompositeOperation = "source-over"; touched(s); await commit(room, bid);
  }
  async function fill(room, bid, cover){ const s = get(room, bid); if (!s) return; remember(s); const g = pen(s.c); g.clearRect(0, 0, s.c.width, s.c.height); if (cover){ g.fillStyle = "#000"; g.fillRect(0, 0, s.c.width, s.c.height); } touched(s); await commit(room, bid, {base: cover ? 1 : 0}); }
  async function undo(room, bid){ const s = get(room, bid); let u; while ((u = undoS.pop())) if (u.s === s && u.c.width === s.c.width && u.c.height === s.c.height){ const g = pen(s.c); g.clearRect(0, 0, s.c.width, s.c.height); g.drawImage(u.c, 0, 0); touched(s); return commit(room, bid); } toast("Nothing to undo in the fog."); }
  async function commit(room, bid, more = {}){
    const s = known.get(room.id + "|" + bid); if (!s?.c) return; s.busy = 1; s.mask = s.c.toDataURL("image/png"); s.next = ""; Object.assign(s, more); Board.render();
    await Sync.put(room, keyOf(bid), {on: 1, x: s.x, y: s.y, w: s.w, h: s.h, base: s.base ? 1 : 0, mask: s.mask}); s.busy = 0; await settle(room, bid);
  }
  /* Turn it on, or make room for a bigger map. all: cover the new part. pic: a picture of fog to lay over
     "box", for maps that were painted with fog in the Maps tab. */
  async function lay(room, bid, box, {all, pic} = {}){
    const old = on(room, bid) ? get(room, bid) : null; if (old === undefined){ await new Promise(r => setTimeout(r, 150)); return lay(room, bid, box, {all, pic}); }
    const x = Math.floor(Math.min(box.x, old?.x ?? box.x)), y = Math.floor(Math.min(box.y, old?.y ?? box.y)), w = Math.ceil(Math.max(box.x + box.w, old ? old.x + old.w : -Infinity)) - x, h = Math.ceil(Math.max(box.y + box.h, old ? old.y + old.h : -Infinity)) - y;
    if (old && !pic && x === old.x && y === old.y && w === old.w && h === old.h) return;
    const k = Math.min(1, SIDE / Math.max(w, h)), c = canvas(w * k, h * k), g = pen(c), base = pic ? 0 : all ?? old?.base; if (base){ g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height); }
    const to = (b, im) => { const r = [(b.x - x) * k, (b.y - y) * k, b.w * k, b.h * k]; g.clearRect(...r); if (im) g.drawImage(im, ...r); }; if (old) to(old, old.c); if (pic && pic !== true) to(box, pic);
    known.set(room.id + "|" + bid, {...(old || {}), x, y, w, h, c, base, px: null, look: null, pic: null}); await commit(room, bid);
  }
  // off: the fog is kept, in case it's wanted back
  async function off(room, bid){ await PX.patch(room, keyOf(bid), {on: 0}); await settle(room, bid); }
  async function back(room, bid){ await PX.patch(room, keyOf(bid), {on: 1}); for (let i = 0; i < 20 && !get(room, bid); i++) await new Promise(r => setTimeout(r, 100)); await settle(room, bid); }
  const kept = (room, bid) => { const f = PX.get(room, keyOf(bid)); return !!f && !f.on && !!f.mask; };

  /* ---- what players get */
  const srcOf = (room, o) => PX.isDM() && PX.get(room, "dmsrc:" + o.id)?.file || o.file;
  const isMap = (room, o) => o.kind === "img" && (o.map || o.lock || !!PX.get(room, "dmsrc:" + o.id));
  function hides(room, bid, o){
    if (o.kind === "cover" || o.vis || isMap(room, o)) return false; if (o.hero){ const h = Hero.get(o.hero, room); if (h && (!h.npc || h.comp)) return false; }
    if (!(o.dm || (!o.own && (o.kind === "tok" || o.kind === "img")))) return false; if (!on(room, bid)) return false;
    const p = Board.middle(o); return at(room, bid, p.x, p.y);
  }
  // the map as players may see it: the fog painted into the picture itself. Returns the file to put in its public record
  async function flat(room, bid, o){
    const file = srcOf(room, o), s = get(room, bid); if (s === undefined){ await new Promise(r => setTimeout(r, 150)); return flat(room, bid, o); }
    const was = PX.get(room, "dmsrc:" + o.id), X = o.x + (o.tx || 0), Y = o.y + (o.ty || 0), sig = hash([file, X, Y, o.w, o.h, o.r || 0, s.x, s.y, s.w, s.h, s.mask].join("|")); if (was?.sig === sig && was.flat) return was.flat;
    const im = await load(await Sync.thumbURL(room, file, 2600)), c = canvas(im.width, im.height), g = c.getContext("2d"); g.drawImage(im, 0, 0);
    const hard = canvas(s.c.width, s.c.height), hg = pen(hard); hg.drawImage(s.c, 0, 0); const px = hg.getImageData(0, 0, hard.width, hard.height); for (let i = 0; i < px.data.length; i += 4){ px.data[i] = 11; px.data[i + 1] = 9; px.data[i + 2] = 13; px.data[i + 3] = px.data[i + 3] > 110 ? 255 : 0; } hg.putImageData(px, 0, 0);
    g.scale(im.width / o.w, im.height / o.h); g.translate(o.w / 2, o.h / 2); g.rotate(-(o.r || 0)); g.translate(-X - o.w / 2, -Y - o.h / 2); g.imageSmoothingEnabled = false; g.drawImage(hard, s.x, s.y, s.w, s.h);
    const b = await new Promise(r => c.toBlob(r, "image/webp", .86)), f = await Sync.upload(room, new File([b], "map.webp", {type: "image/webp"}), null, {hidden: true});
    await Sync.put(room, "dmsrc:" + o.id, {file, flat: f.id, sig}); if (was?.flat) setTimeout(() => Sync.drop(room, was.flat), 45000); await tuck(room, file, o.id); return f.id;
  }
  function hash(t){ let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < t.length; i++){ const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36) + t.length; }
  // the real picture goes to the Dungeon Master's records, unless something else shows it to players anyway
  async function tuck(room, file, id){
    const f = PX.get(room, "f:" + file); if (!f) return; for (const [k, v] of room.recs) if (v.d && !v.d.deleted && k !== "f:" + file && !k.startsWith("dm") && k !== "w:" + id && JSON.stringify(v.d).includes(file)) return;
    const d = {...f, secret: true}; delete d.mod; delete d.by; await Sync.put(room, "dmf:" + file, d); await PX.del(room, "f:" + file);
  }
  /* Put everything where it belongs. Pieces first, at once; the maps' pictures after a moment without painting */
  async function settle(room, bid){
    if (!PX.isDM() || room !== R()) return; if (running){ again = true; return; } running = true;
    try {
      if (on(room, bid) && get(room, bid) === undefined){ await new Promise(r => setTimeout(r, 200)); again = true; return; }
      let moved = 0; for (const o of Board.things(room, bid)){ if (isMap(room, o)) continue; const want = hides(room, bid, o); if (!o.hid && want){ await Board.relocate(o, true, {fg: 1}); moved++; } else if (o.hid && o.fg && !want){ await Board.relocate(o, false, {fg: 0}); moved++; } }
      if (moved) await DM.tell(room, DM.fight(room)); clearTimeout(wait); wait = setTimeout(() => maps(room, bid).catch(e => toast("The players' map didn't update: " + e.message, 6000)), on(room, bid) ? 700 : 0);
    } finally { running = false; if (again){ again = false; setTimeout(() => settle(room, bid), 0); } }
  }
  let baking = null;
  async function maps(room, bid){
    if (baking) return baking.then(() => maps(room, bid)); let done; baking = new Promise(r => { done = r; });
    try { for (const o of Board.things(room, bid)){ if (o.hid || !isMap(room, o)) continue;
      if (on(room, bid)){ const f = await flat(room, bid, o); if (f !== o.file) await Board.change(o, {file: f}); }
      else { const s = PX.get(room, "dmsrc:" + o.id); if (!s) continue; await PX.publish(s.file); await Board.change(o, {file: s.file}); await PX.del(room, "dmsrc:" + o.id); if (s.flat) setTimeout(() => Sync.drop(room, s.flat), 45000); } }
    } finally { baking = null; done(); Board.render(); }
  }
  return {on, get, at, draw, brush, shape, fill, undo, commit, lay, off, back, kept, srcOf, isMap, hides, flat, settle, INK, busy: () => !!baking || running};
})();
