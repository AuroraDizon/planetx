/* The 3D dice: real polyhedra thrown across the screen with physics.

   The numbers are decided first (dice.js, with the browser's secure random numbers). The throw is
   then worked out ahead of time, and the die is turned inside its own shape, by one of the
   rotations that leave that shape looking the same, so that the face that ends up on top carries
   the number that was rolled. Then the throw is played back.

   Built into web/vendor/dice3d.js with tools/build-dice.sh (three.js and cannon-es, both MIT). */
import {WebGLRenderer, Scene, PerspectiveCamera, DirectionalLight, PointLight, AmbientLight, Mesh, PlaneGeometry, ShadowMaterial, MeshPhysicalMaterial, BufferGeometry,
  Float32BufferAttribute, CanvasTexture, Vector3, Quaternion, Matrix4, PCFShadowMap, PMREMGenerator, SRGBColorSpace, NoToneMapping, Points, PointsMaterial, AdditiveBlending, Group} from "three";
import {RoomEnvironment} from "three/examples/jsm/environments/RoomEnvironment.js";
import {World, Body, Plane, Sphere, ConvexPolyhedron, Vec3, Material, ContactMaterial, NaiveBroadphase} from "cannon-es";

/* ================================================================ shapes */
const PHI = (1 + Math.sqrt(5)) / 2;
const VERTS = {
  4: [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]],
  6: [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [x, y, z]))),
  8: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
  10: (() => { const p = 1.05, h = p * (1 - Math.cos(Math.PI / 5)) / (1 + Math.cos(Math.PI / 5)), v = [[0, 0, p], [0, 0, -p]]; for (let i = 0; i < 10; i++) v.push([Math.cos(i * Math.PI / 5), Math.sin(i * Math.PI / 5), i % 2 ? h : -h]); return v; })(),
  12: (() => { const v = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [x, y, z]))), a = 1 / PHI, b = PHI; for (const s of [-1, 1]) for (const t of [-1, 1]) v.push([0, s * a, t * b], [s * a, t * b, 0], [s * b, 0, t * a]); return v; })(),
  20: (() => { const v = []; for (const s of [-1, 1]) for (const t of [-1, 1]) v.push([0, s, t * PHI], [s, t * PHI, 0], [s * PHI, 0, t]); return v; })(),
};
const SIZE = {4: 1.15, 6: 1.02, 8: 1.06, 10: 1.02, 12: 1.05, 20: 1.16};
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

function hull(raw, radius){
  const len = Math.hypot(...raw[raw.length - 1]), vs = raw.map(v => new Vector3(...v).multiplyScalar(radius / len)), faces = [];
  for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) for (let k = j + 1; k < vs.length; k++){
    const n = new Vector3().crossVectors(vs[j].clone().sub(vs[i]), vs[k].clone().sub(vs[i])); if (n.length() < 1e-6) continue; n.normalize();
    let d = n.dot(vs[i]); if (d < 0){ n.negate(); d = -d; }
    if (vs.some(v => n.dot(v) > d + 1e-4) || faces.some(f => f.n.dot(n) > .9999)) continue;
    const idx = vs.map((v, x) => x).filter(x => Math.abs(n.dot(vs[x]) - d) < 1e-3 * radius);
    const c = idx.reduce((a, x) => a.add(vs[x]), new Vector3()).divideScalar(idx.length), u = vs[idx[0]].clone().sub(c).normalize(), w = new Vector3().crossVectors(n, u);
    idx.sort((a, b) => Math.atan2(vs[a].clone().sub(c).dot(w), vs[a].clone().sub(c).dot(u)) - Math.atan2(vs[b].clone().sub(c).dot(w), vs[b].clone().sub(c).dot(u)));
    faces.push({n, d, idx, c});
  }
  return {vs, faces};
}
// every rotation that maps the shape onto itself, with where each face (or for a d4, each corner) goes
function symmetries({vs, faces}, corners){
  const a = vs[0], b = vs.find(v => v !== a && Math.abs(v.clone().normalize().dot(a.clone().normalize())) < .99), out = [];
  const frame = (p, q) => { const x = p.clone().normalize(), z = new Vector3().crossVectors(p, q).normalize(), y = new Vector3().crossVectors(z, x); return new Matrix4().makeBasis(x, y, z); };
  const F0 = frame(a, b).invert(), near = (p, q) => p.distanceTo(q) < 1e-3;
  for (const p of vs) for (const q of vs){
    if (p === q || Math.abs(p.length() - a.length()) > 1e-3 || Math.abs(q.length() - b.length()) > 1e-3 || Math.abs(p.dot(q) - a.dot(b)) > 1e-3) continue;
    const m = frame(p, q).multiply(F0);
    if (!vs.every(v => { const w = v.clone().applyMatrix4(m); return vs.some(o => near(o, w)); })) continue;
    out.push({q: new Quaternion().setFromRotationMatrix(m), to: (corners ? vs : faces).map(f => { const w = (corners ? f : f.n).clone().applyMatrix4(m); return (corners ? vs : faces).findIndex(o => near(corners ? o : o.n, w)); })});
  }
  return out;
}
// numbers on faces: opposite sides add up, neighbours aren't close in value
function numbering(sides, faces){
  const n = faces.length, opp = faces.map(f => faces.findIndex(g => g.n.dot(f.n) < -.999)), adj = faces.map(f => faces.map((g, i) => f !== g && f.idx.filter(x => g.idx.includes(x)).length >= 2 ? i : -1).filter(i => i >= 0));
  const r = rng(sides * 7 + 3); let best = null, score = -1;
  for (let t = 0; t < 400; t++){
    const lab = new Array(n), lows = Array.from({length: n / 2}, (_, i) => i + 1).sort(() => r() - .5); let k = 0;
    for (let i = 0; i < n; i++) if (lab[i] === undefined){ const v = lows[k++], flip = r() < .5; lab[i] = flip ? n + 1 - v : v; lab[opp[i]] = n + 1 - lab[i]; }
    let s = 0; for (let i = 0; i < n; i++) s += Math.min(...adj[i].map(j => Math.abs(lab[i] - lab[j])));
    if (s > score){ score = s; best = lab; }
  }
  return best;
}
const shapes = {};
function shape(sides){
  if (shapes[sides]) return shapes[sides];
  const h = hull(VERTS[sides], SIZE[sides]), corners = sides === 4;
  return shapes[sides] = {...h, sides, corners, sym: symmetries(h, corners), labels: corners ? [1, 2, 3, 4] : numbering(sides, h.faces), geo: geometry(h, sides), inner: Math.min(...h.faces.map(f => f.d))};
}
/* faces pulled in a little, with rounded strips along the edges and caps on the corners */
function geometry({vs, faces}, sides){
  const pos = [], nor = [], uv = [], grid = Math.ceil(Math.sqrt(faces.length + 1)), inset = sides === 4 ? .86 : sides === 6 ? .88 : .9;
  const cell = i => [(i % grid + .5) / grid, 1 - (Math.floor(i / grid) + .5) / grid], edgeUV = cell(faces.length);
  const P = faces.map(f => f.idx.map(x => vs[x].clone().sub(f.c).multiplyScalar(inset).add(f.c)));
  const put = (p, n, t) => { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(t[0], t[1]); };
  const tri = (a, b, c, na, nb, nc, ta, tb, tc) => { const g = new Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)); if (g.dot(na) < 0){ put(a, na, ta); put(c, nc, tc); put(b, nb, tb); } else { put(a, na, ta); put(b, nb, tb); put(c, nc, tc); } };
  faces.forEach((f, fi) => {
    // which way is up for the number on this face
    let up; const first = vs[f.idx[0]];
    if (sides === 6 || sides === 12) up = sides === 6 ? vs[f.idx[0]].clone().add(vs[f.idx[1]]).multiplyScalar(.5).sub(f.c) : first.clone().sub(f.c);
    else if (sides === 10) up = f.c.clone().sub(vs[f.idx.find(x => x < 2)]); else up = first.clone().sub(f.c);
    up.addScaledVector(f.n, -up.dot(f.n)).normalize(); const right = new Vector3().crossVectors(up, f.n);
    f.R = Math.max(...f.idx.map(x => vs[x].distanceTo(f.c)));
    const [cu, cv] = cell(fi), k = .47 / grid / f.R, T = p => { const d = p.clone().sub(f.c); return [cu + d.dot(right) * k, cv + d.dot(up) * k]; };
    f.poly = f.idx.map(x => { const d = vs[x].clone().sub(f.c).multiplyScalar(inset); return [d.dot(right) / f.R, d.dot(up) / f.R, x]; });
    f.inR = Math.min(...f.idx.map((x, i) => { const a = vs[x], b = vs[f.idx[(i + 1) % f.idx.length]], ab = b.clone().sub(a), t = f.c.clone().sub(a).dot(ab) / ab.lengthSq(); return a.clone().addScaledVector(ab, t).distanceTo(f.c); })) / f.R;
    for (let i = 1; i < P[fi].length - 1; i++) tri(P[fi][0], P[fi][i], P[fi][i + 1], f.n, f.n, f.n, T(P[fi][0]), T(P[fi][i]), T(P[fi][i + 1]));
  });
  for (let a = 0; a < faces.length; a++) for (let b = a + 1; b < faces.length; b++){
    const sh = faces[a].idx.filter(x => faces[b].idx.includes(x)); if (sh.length < 2) continue;
    const at = (f, x) => P[f][faces[f].idx.indexOf(x)], [x, y] = sh, na = faces[a].n, nb = faces[b].n;
    // four strips so the edge catches the light like a rounded one
    const N = 4, L = i => { const t = i / N, n = na.clone().lerp(nb, t).normalize(); const mk = v => { const p = at(a, v).clone().lerp(at(b, v), t), bulge = Math.sin(t * Math.PI) * .16 * at(a, v).distanceTo(at(b, v)); return p.addScaledVector(n, bulge); }; return [mk(x), mk(y), n]; };
    for (let i = 0; i < N; i++){ const [p, q, n] = L(i), [r, s, m] = L(i + 1); tri(p, q, r, n, n, m, edgeUV, edgeUV, edgeUV); tri(q, s, r, n, m, m, edgeUV, edgeUV, edgeUV); }
  }
  vs.forEach((v, x) => { const fs = faces.map((f, i) => i).filter(i => faces[i].idx.includes(x)), n = v.clone().normalize(), pts = fs.map(i => P[i][faces[i].idx.indexOf(x)]), c = pts.reduce((s, p) => s.add(p), new Vector3()).divideScalar(pts.length).addScaledVector(n, .03 * v.length());
    const u = pts[0].clone().sub(c).normalize(), w = new Vector3().crossVectors(n, u), o = fs.map((f, i) => ({f, p: pts[i], a: Math.atan2(pts[i].clone().sub(c).dot(w), pts[i].clone().sub(c).dot(u))})).sort((a, b) => a.a - b.a);
    o.forEach((q, i) => { const r = o[(i + 1) % o.length]; tri(c, q.p, r.p, n, faces[q.f].n, faces[r.f].n, edgeUV, edgeUV, edgeUV); }); });
  const g = new BufferGeometry(); g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new Float32BufferAttribute(uv, 2)); g.grid = grid;
  return g;
}

/* ================================================================ looks */
export const SKINS = {
  crimson: {name: "Crimson ink", face: ["#c9141f", "#8a0813"], edge: "#5a030b", ink: "#fff6f0", line: "#4c0009", scribble: 1, rough: .42, coat: .55},
  void:    {name: "Planet X", face: ["#1b1a2e", "#07070f"], edge: "#8d1226", ink: "#f2f4ff", line: "#c4243c", stars: 1, rough: .25, coat: 1},
  gold:    {name: "Obsidian and gold", face: ["#17140f", "#050403"], edge: "#d4a843", ink: "#f1cf74", line: "#d4a843", frame: 1, rough: .28, coat: .9, metal: .35},
  bone:    {name: "Old bone", face: ["#f1e6cc", "#cfbb93"], edge: "#a98d5e", ink: "#3a1d12", line: "#8c7145", scribble: .6, rough: .62, coat: .12},
  emerald: {name: "Emerald", face: ["#12a06a", "#04452f"], edge: "#7df0bb", ink: "#eafff4", line: "#02301f", swirl: 1, rough: .16, coat: 1},
  frost:   {name: "Frost", face: ["#a7e0f7", "#3f86b8"], edge: "#f4fdff", ink: "#0a2b45", line: "#eafaff", swirl: 1, rough: .14, coat: 1},
  amethyst:{name: "Amethyst", face: ["#8f4be0", "#3a1270"], edge: "#dcb8ff", ink: "#fff3ff", line: "#250650", swirl: 1, rough: .16, coat: 1},
  ember:   {name: "Ember", face: ["#2a0d06", "#0a0302"], edge: "#ff7a1f", ink: "#ffd08a", line: "#ff5a10", cracks: 1, rough: .5, coat: .4},
  silver:  {name: "Silver", face: ["#d8dce4", "#878d9b"], edge: "#ffffff", ink: "#15161c", line: "#565b69", frame: 1, rough: .28, coat: .6, metal: .75},
};
const mats = new Map();
function material(sides, skin, style){
  const key = sides + skin + style; if (mats.has(key)) return mats.get(key);
  const S = SKINS[skin] || SKINS.crimson, sh = shape(sides), g = sh.geo.grid, C = Math.min(420, Math.floor(2048 / g)), c = document.createElement("canvas"), b = document.createElement("canvas"); c.width = c.height = b.width = b.height = C * g;
  const x = c.getContext("2d"), y = b.getContext("2d"), r = rng(sides * 31 + key.length); x.fillStyle = S.edge; x.fillRect(0, 0, c.width, c.height); y.fillStyle = "#808080"; y.fillRect(0, 0, c.width, c.height);
  sh.faces.forEach((f, i) => {
    const ox = i % g * C, oy = Math.floor(i / g) * C, R = C * .47, pt = p => [C / 2 + p[0] * R, C / 2 - p[1] * R];
    for (const q of [x, y]){ q.save(); q.translate(ox, oy); q.beginPath(); q.rect(0, 0, C, C); q.clip(); }
    const path = (q, k = 1, jit = 0) => { q.beginPath(); f.poly.forEach((p, j) => { const [a, e] = pt([p[0] * k, p[1] * k]), A = a + (r() - .5) * jit, E = e + (r() - .5) * jit; j ? q.lineTo(A, E) : q.moveTo(A, E); }); q.closePath(); };
    const gr = x.createRadialGradient(C * .42, C * .38, C * .04, C / 2, C / 2, R); gr.addColorStop(0, S.face[0]); gr.addColorStop(1, S.face[1]); x.fillStyle = gr; x.fillRect(0, 0, C, C);
    if (S.stars) for (let k = 0; k < 46; k++){ x.globalAlpha = .25 + r() * .75; x.fillStyle = r() < .12 ? "#ff8da0" : "#fff"; x.beginPath(); x.arc(r() * C, r() * C, r() ** 4 * C * .011 + C * .0025, 0, 7); x.fill(); } x.globalAlpha = 1;
    if (S.swirl) for (let k = 0; k < 9; k++){ x.globalAlpha = .1 + r() * .16; x.strokeStyle = r() < .5 ? "#fff" : S.edge; x.lineWidth = C * (.01 + r() * .05); x.beginPath(); x.moveTo(r() * C, r() * C); x.bezierCurveTo(r() * C, r() * C, r() * C, r() * C, r() * C, r() * C); x.stroke(); } x.globalAlpha = 1;
    if (S.cracks) for (let k = 0; k < 7; k++){ let a = r() * C, e = r() * C, t = r() * 6.3; x.strokeStyle = S.line; x.shadowColor = S.line; x.shadowBlur = C * .04; x.lineWidth = C * .008; x.beginPath(); x.moveTo(a, e); for (let j = 0; j < 6; j++){ t += (r() - .5) * 1.6; a += Math.cos(t) * C * .09; e += Math.sin(t) * C * .09; x.lineTo(a, e); } x.stroke(); x.shadowBlur = 0; }
    if (S.scribble){ // loose pen strokes round the rim, as if inked by hand
      x.strokeStyle = S.line; x.lineJoin = x.lineCap = "round";
      for (let k = 0; k < 11; k++){ x.globalAlpha = (.24 + r() * .4) * S.scribble; x.lineWidth = C * (.004 + r() * .012); path(x, .99 - r() * .13, C * .04); x.stroke(); }
      x.globalAlpha = .16 * S.scribble; for (let k = 0; k < 26; k++){ const a = r() * 6.3, q = .62 + r() * .3; x.lineWidth = C * .006; x.beginPath(); x.moveTo(C / 2 + Math.cos(a) * R * q, C / 2 + Math.sin(a) * R * q); x.lineTo(C / 2 + Math.cos(a + .25) * R * (q + .1), C / 2 + Math.sin(a + .25) * R * (q + .1)); x.stroke(); }
      x.globalAlpha = 1; path(x, 1.0); x.strokeStyle = S.line; x.lineWidth = C * .018; x.stroke();
    }
    if (S.frame){ path(x, .88); x.strokeStyle = S.line; x.lineWidth = C * .012; x.stroke(); path(x, .82); x.lineWidth = C * .004; x.stroke(); path(y, .88); y.strokeStyle = "#c0c0c0"; y.lineWidth = C * .014; y.stroke(); }
    const write = (t, cx, cy, size, rot) => { for (const q of [x, y]){ q.save(); q.translate(cx, cy); q.rotate(rot); q.font = `700 ${size}px "Planet Dice","IM Fell English SC","EB Garamond",Georgia,serif`; q.textAlign = "center"; q.textBaseline = "alphabetic";
      const mt = q.measureText(t), dy = (mt.actualBoundingBoxAscent - mt.actualBoundingBoxDescent) / 2;
      if (q === x){ if (S.cracks || S.stars){ q.shadowColor = S.line; q.shadowBlur = size * .22; } q.fillStyle = S.ink; } else q.fillStyle = "#141414";
      q.fillText(t, 0, dy); if (q === x && S.scribble === 1){ q.lineWidth = size * .018; q.strokeStyle = S.ink; q.strokeText(t, size * .012, dy + size * .008); }
      if (/^[69]$/.test(t)){ q.fillRect(-size * .2, dy + size * .1, size * .4, size * .065); }
      q.restore(); } };
    if (sh.corners) for (const p of f.poly){ const a = Math.atan2(p[0], p[1]); write(String(sh.labels[p[2]]), C / 2 + p[0] * R * .56, C / 2 - p[1] * R * .56, C * .2, a); }
    else { const v = sh.labels[i], t = style === "tens" ? String((v % 10) * 10).padStart(2, "0") : style === "ones" ? String(v % 10) : String(v); const cy = sides === 10 ? C * .47 : C / 2 + (sides === 20 || sides === 8 ? C * .015 : 0); write(t, C / 2, cy, C * f.inR * (t.length > 1 ? sides === 20 ? .82 : .84 : 1.02), 0); }
    x.restore(); y.restore();
  });
  const map = new CanvasTexture(c), bump = new CanvasTexture(b); map.colorSpace = SRGBColorSpace; map.anisotropy = bump.anisotropy = 8;
  const m = new MeshPhysicalMaterial({map, bumpMap: bump, bumpScale: 1.6, roughness: S.rough, metalness: S.metal || .02, clearcoat: S.coat * .55, clearcoatRoughness: .18, specularIntensity: S.metal ? 1 : .35, envMapIntensity: S.metal ? .5 : .16, transparent: true});
  mats.set(key, m); return m;
}

/* ================================================================ the stage */
let R3, scene, cam, sun, floor, canvas, env, W = 0, H = 0;
function stage(){
  if (!R3){
    canvas = document.createElement("canvas"); canvas.id = "diceCanvas"; document.body.append(canvas);
    R3 = new WebGLRenderer({canvas, alpha: true, antialias: true, powerPreference: "high-performance"}); R3.setClearColor(0, 0); R3.shadowMap.enabled = true; R3.shadowMap.type = PCFShadowMap; R3.outputColorSpace = SRGBColorSpace; R3.toneMapping = NoToneMapping;
    scene = new Scene(); cam = new PerspectiveCamera(26, 1, 1, 200); const pm = new PMREMGenerator(R3); env = pm.fromScene(new RoomEnvironment(), .04).texture; scene.environment = env;
    scene.add(new AmbientLight(0xffffff, 1.05)); sun = new DirectionalLight(0xfff2e2, 1.9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 9; sun.shadow.blurSamples = 16; sun.shadow.bias = -.0006; scene.add(sun, sun.target);
    const rim = new PointLight(0xffd9c0, 12); rim.position.set(-9, 6, 5); scene.add(rim);
    floor = new Mesh(new PlaneGeometry(200, 200), new ShadowMaterial({opacity: .5})); floor.receiveShadow = true; scene.add(floor);
  }
  const dpr = Math.min(devicePixelRatio || 1, 2); if (W !== innerWidth || H !== innerHeight || R3.getPixelRatio() !== dpr){ W = innerWidth; H = innerHeight; R3.setPixelRatio(dpr); R3.setSize(W, H, false); }
}
function frameFor(count){
  const px = Math.max(40, Math.min(92, Math.min(W, H) * .15)) * (count <= 2 ? 1 : count <= 5 ? .82 : count <= 10 ? .66 : count <= 20 ? .52 : .42); // pixels for one unit (about a die's radius)
  const h = H / px, w = W / px, dist = h / 2 / Math.tan(cam.fov * Math.PI / 360);
  cam.aspect = W / H; cam.position.set(0, -dist * .1, dist * .995); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix();
  sun.position.set(-w * .2 - 4, h * .22 + 5, 17); const s = sun.shadow.camera, m = Math.max(w, h) * .62 + 3; s.left = s.bottom = -m; s.right = s.top = m; s.near = 1; s.far = 60; s.updateProjectionMatrix();
  return {w, h};
}

/* ================================================================ the throw */
const convex = {};
function solid(sides){ if (!convex[sides]){ const s = shape(sides); convex[sides] = new ConvexPolyhedron({vertices: s.vs.map(v => new Vec3(v.x, v.y, v.z)), faces: s.faces.map(f => f.idx.slice())}); convex[sides].collisionFilterGroup = 1; convex[sides].collisionFilterMask = 2; } return convex[sides]; }
function simulate(dice, view, rand, from){
  const world = new World({gravity: new Vec3(0, 0, -52)}); world.broadphase = new NaiveBroadphase(); world.solver.iterations = 14; world.allowSleep = true;
  const M = new Material("d"), F = new Material("f"); world.addContactMaterial(new ContactMaterial(M, F, {friction: .32, restitution: .38})); world.addContactMaterial(new ContactMaterial(M, M, {friction: .05, restitution: .5}));
  const wall = (x, y, z, ax, ang) => { const b = new Body({mass: 0, material: F}), p = new Plane(); p.collisionFilterGroup = 2; p.collisionFilterMask = 1; b.addShape(p); b.position.set(x, y, z); if (ax) b.quaternion.setFromAxisAngle(ax, ang); world.addBody(b); };
  const mx = Math.min(view.w / 2 - .9, Math.max(4.2 + dice.length * .55, view.w * .34)), my = Math.min(view.h / 2 - .9, Math.max(3.4 + dice.length * .4, view.h * .36)); wall(0, 0, 0); wall(-mx, 0, 0, new Vec3(0, 1, 0), Math.PI / 2); wall(mx, 0, 0, new Vec3(0, 1, 0), -Math.PI / 2); wall(0, -my, 0, new Vec3(1, 0, 0), -Math.PI / 2); wall(0, my, 0, new Vec3(1, 0, 0), Math.PI / 2);
  const hits = []; let step = 0;
  const bodies = dice.map((d, i) => {
    const s = shape(d.sides), b = new Body({mass: 1, material: M, linearDamping: .2, angularDamping: .2, allowSleep: true, sleepSpeedLimit: .35, sleepTimeLimit: .25}); b.addShape(solid(d.sides));
    const ball = new Sphere(s.inner * 1.08); ball.collisionFilterGroup = 4; ball.collisionFilterMask = 4; b.addShape(ball);
    const row = Math.floor(i / 4), side = from, ang = Math.atan2(-side[1] * my * .6 + (rand() - .5) * 3, -side[0] * mx * .8 + (rand() - .5) * 3);
    b.position.set(Math.max(-mx + 1.3, Math.min(mx - 1.3, side[0] * (mx - 1.6) + (i % 2 ? 1.9 : 0) * -side[0])), Math.max(-my + 1.3, Math.min(my - 1.3, side[1] * (my - 1.8) + (i % 4 - 1.5) * 1.7)), 3 + row * 2.4 + rand() * 1.4);
    const v = Math.min(30, 11 + Math.hypot(mx, my) * .9) * (.85 + rand() * .3); b.velocity.set(Math.cos(ang) * v, Math.sin(ang) * v, 2 + rand() * 5);
    b.angularVelocity.set((rand() - .5) * 10 - Math.sin(ang) * 17, Math.cos(ang) * 17 + (rand() - .5) * 10, (rand() - .5) * 16);
    const q = new Quaternion(rand() - .5, rand() - .5, rand() - .5, rand() - .5).normalize(); b.quaternion.set(q.x, q.y, q.z, q.w);
    b.addEventListener("collide", e => { const f = Math.abs(e.contact.getImpactVelocityAlongNormal()); if (f > 2.2) hits.push([step, Math.min(1, f / 24)]); });
    world.addBody(b); return b;
  });
  const frames = [], MAX = 330;
  for (; step < MAX; step++){
    world.step(1 / 60); const f = new Float32Array(bodies.length * 7);
    bodies.forEach((b, i) => f.set([b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w], i * 7)); frames.push(f);
    if (step > 30 && bodies.every(b => b.sleepState === 2 || b.velocity.length() + b.angularVelocity.length() < .06)) break;
  }
  // which face (or for a d4 which corner) ended up on top, and is it lying flat?
  let flat = 1; const tops = bodies.map((b, i) => {
    const s = shape(dice[i].sides), q = new Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w), z = new Vector3(); let best = -1, at = 0;
    (s.corners ? s.vs : s.faces.map(f => f.n)).forEach((v, k) => { z.copy(v).normalize().applyQuaternion(q); if (z.z > best){ best = z.z; at = k; } });
    flat = Math.min(flat, best); if (Math.abs(b.position.x) > mx || Math.abs(b.position.y) > my || b.position.z > SIZE[dice[i].sides] * 1.35) flat = 0; return at;
  });
  return {frames, tops, flat, hits, ended: step < MAX};
}

/* ================================================================ playing it */
let current = null;
const FROM = [[-1, -.8], [1, -.8], [-1, .1], [1, .1]];
/* dice: [{sides, value, drop, style}]. Resolves when they've come to rest; .clear() fades them away. */
export function throwDice(dice, {skin = "crimson", seed = Date.now(), sound = null, onHit = null} = {}){
  if (current) current.kill();
  stage(); const view = frameFor(dice.length), rand = rng(seed); let sim = null;
  const dir = FROM[Math.floor(rand() * FROM.length)];
  for (let t = 0; t < 9; t++){ const s = simulate(dice, view, rand, dir); if (!sim || s.flat > sim.flat) sim = s; if (s.ended && s.flat > .992) break; }
  const yaw = [], last = sim.frames[sim.frames.length - 1], group = new Group(), meshes = dice.map((d, i) => {
    const s = shape(d.sides), m = material(d.sides, skin, d.style || "").clone(), body = new Group(), die = new Mesh(s.geo, m), want = s.labels.findIndex(l => l === (d.style ? (d.value === 0 ? 10 : d.value) : d.value));
    const turns = s.sym.filter(y => y.to[want] === sim.tops[i]); 
    // The die looks the same turned round its top face, so use the turn that shows the number most nearly upright, and spin the whole tumble the last few degrees.
    let pick = turns[0] || s.sym[0], off = 0;
    if (!s.corners && turns.length){ const rest = new Quaternion(last[i * 7 + 3], last[i * 7 + 4], last[i * 7 + 5], last[i * 7 + 6]), up = upFor(s, d.sides, want, s.faces[want].n); off = 9;
      for (const y of turns){ const v = up.clone().applyQuaternion(y.q).applyQuaternion(rest); let a = Math.PI / 2 - Math.atan2(v.y, v.x); a = Math.atan2(Math.sin(a), Math.cos(a)); if (Math.abs(a) < Math.abs(off)){ off = a; pick = y; } } off += (rand() - .5) * .5; }
    yaw.push(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), off)); die.quaternion.copy(pick.q); die.castShadow = true; die.receiveShadow = true; body.add(die); group.add(body); return body;
  });
  scene.add(group); canvas.style.opacity = 1; canvas.hidden = false;
  let raf = 0, t0 = 0, played = 0, done, dead = false, sparks = null; const finished = new Promise(r => done = r), n = sim.frames.length;
  const pose = k => { const i = Math.min(n - 1, Math.floor(k)), j = Math.min(n - 1, i + 1), t = Math.min(1, k - i), a = sim.frames[i], b = sim.frames[j], q = new Quaternion(), p = new Quaternion(); meshes.forEach((m, d) => { const o = d * 7; m.position.set(a[o] + (b[o] - a[o]) * t, a[o + 1] + (b[o + 1] - a[o + 1]) * t, a[o + 2] + (b[o + 2] - a[o + 2]) * t); q.set(a[o + 3], a[o + 4], a[o + 5], a[o + 6]); p.set(b[o + 3], b[o + 4], b[o + 5], b[o + 6]); m.quaternion.copy(q.slerp(p, t)).premultiply(yaw[d]); }); };
  const loop = t => {
    if (dead) return; t0 ||= t; const k = (t - t0) / 1000 * 60 * 1.12; pose(k);
    while (played < sim.hits.length && sim.hits[played][0] <= k){ onHit && onHit(sim.hits[played][1]); played++; }
    if (sparks) sparks.tick(t);
    if (k >= n - 1 && done){ meshes.forEach((m, i) => { if (dice[i].drop){ const x = m.children[0].material; x.opacity = .3; x.depthWrite = false; m.children[0].castShadow = false; } }); done(meshes.map(m => screen(m.position))); done = null; }
    R3.render(scene, cam); if (k < n + 2 || sparks) raf = requestAnimationFrame(loop);
  };
  const screen = p => { const v = p.clone().project(cam); return {x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H}; };
  const kill = () => { if (dead) return; dead = true; cancelAnimationFrame(raf); scene.remove(group); meshes.forEach(m => m.children[0].material.dispose()); if (sparks) scene.remove(sparks.pts); done && done([]); if (current === api){ current = null; R3.render(scene, cam); canvas.hidden = true; } };
  const api = {finished, kill, frames: n, flat: sim.flat, tops: () => meshes.map((m, i) => readTop(m, dice[i])),
    seek(k){ cancelAnimationFrame(raf); pose(k); R3.render(scene, cam); },
    burst(color){ sparks = burst(meshes.filter((m, i) => !dice[i].drop).map(m => m.position), color); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); },
    clear(){ if (dead) return; canvas.style.transition = "opacity .5s"; canvas.style.opacity = 0; setTimeout(() => { canvas.style.transition = ""; kill(); }, 520); }};
  current = api; raf = requestAnimationFrame(loop); return api;
}
// for the tests: the number that's really facing up
function readTop(body, d){ const s = shape(d.sides), die = body.children[0], z = new Vector3(), q = new Quaternion().multiplyQuaternions(body.quaternion, die.quaternion); let best = -9, at = 0; (s.corners ? s.vs : s.faces.map(f => f.n)).forEach((v, k) => { z.copy(v).applyQuaternion(q); if (z.z > best){ best = z.z; at = k; } }); return d.style ? s.labels[at] % 10 : s.labels[at]; }
function burst(at, color){
  const n = 260, pos = new Float32Array(n * 3), vel = []; for (let i = 0; i < n; i++){ const p = at[i % at.length], a = Math.random() * 6.3, v = 3 + Math.random() * 12; pos.set([p.x, p.y, p.z + .6], i * 3); vel.push([Math.cos(a) * v, Math.sin(a) * v, Math.random() * 9]); }
  const g = new BufferGeometry(); g.setAttribute("position", new Float32BufferAttribute(pos, 3)); const m = new PointsMaterial({color, size: .24, transparent: true, blending: AdditiveBlending, depthWrite: false}), pts = new Points(g, m); scene.add(pts); let last = 0, age = 0;
  return {pts, tick(t){ const dt = last ? Math.min(.05, (t - last) / 1000) : 0; last = t; age += dt; const a = g.attributes.position; vel.forEach((v, i) => { v[2] -= 14 * dt; for (let k = 0; k < 2; k++) v[k] *= 1 - 1.6 * dt; a.setXYZ(i, a.getX(i) + v[0] * dt, a.getY(i) + v[1] * dt, Math.max(.05, a.getZ(i) + v[2] * dt)); }); a.needsUpdate = true; m.opacity = Math.max(0, 1 - age / 1.7); }};
}
// which way is "up" for the number on face (or corner) i, square to its normal n
function upFor(s, sides, i, n){
  let up = new Vector3(0, 0, 1); if (!s.corners){ const f = s.faces[i], v = s.vs[f.idx[0]].clone().sub(f.c); up = v; if (sides === 6) up = s.vs[f.idx[0]].clone().add(s.vs[f.idx[1]]).multiplyScalar(.5).sub(f.c); if (sides === 10) up = f.c.clone().sub(s.vs[f.idx.find(x => x < 2)]); }
  return up.addScaledVector(n, -up.dot(n)).normalize();
}
/* a still picture of one die, for buttons and the skin picker */
export function still(sides, value, skin, px = 160){
  stage(); const s = shape(sides), die = new Mesh(s.geo, material(sides, skin, "")), i = s.labels.indexOf(value), n = (s.corners ? s.vs[i].clone().normalize() : s.faces[i].n), keep = scene.children.slice(), c2 = new PerspectiveCamera(24, 1, .1, 50);
  const up = upFor(s, sides, i, n), right = new Vector3().crossVectors(up, n); die.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(right, up, n)).invert();
  c2.position.set(.35, -.5, 6.3); c2.lookAt(0, 0, 0); scene.remove(floor); scene.add(die); const sp = sun.position.clone(); sun.position.set(-4, 6, 9);
  const dpr = R3.getPixelRatio(); R3.setPixelRatio(1); R3.setSize(px, px, false); R3.render(scene, c2); const u = canvas.toDataURL("image/png");
  scene.remove(die); scene.add(floor); sun.position.copy(sp); R3.setPixelRatio(dpr); R3.setSize(W, H, false); if (!current) canvas.hidden = true; return u;
}
export const canThrow = s => !!VERTS[s];
