"use strict";
/* Spell areas on the whiteboard, with the free rules' shapes: {kind: "area", sh, x, y, r, lw, a, color, name}.
   x and y are where it starts (the middle of a sphere or cube, the tip of a cone, the end of a line), r is its
   size in feet, lw a line's width, a the direction. A square, or a creature in it, is caught when its middle is. */
const Area = {
  SHAPES: [["sphere", "Sphere", "⬤"], ["cone", "Cone", "◣"], ["line", "Line", "▬"], ["cube", "Cube", "■"]],
  COLORS: {Fire: "#ff6a2b", Cold: "#6cc8f5", Lightning: "#8fa8ff", Thunder: "#a99be0", Acid: "#9bd13a", Poison: "#58b368", Necrotic: "#8d62c9", Radiant: "#ffd76a", Force: "#e07be0", Psychic: "#f07ab0"},
  now: {sh: "sphere", r: 20, lw: 5, color: "#ff6a2b", name: ""},
  // the area a spell's text describes, if it has one
  of(s){
    const t = String(s.d || ""), color = this.COLORS[(s.dmg || [])[1]] || "#e07be0", more = {name: s.n, color, ...(s.dmg ? {hurt: s.dmg[0], dt: s.dmg[1]} : {}), ...(s.sv ? {sv: s.sv.toLowerCase()} : {})}; let m;
    if ((m = t.match(/(\d+)-foot-long,? (\d+)-foot-wide Line/i))) return {sh: "line", r: +m[1], lw: +m[2], ...more}; if ((m = t.match(/(\d+)-foot-wide, (\d+)-foot-long Line/i))) return {sh: "line", r: +m[2], lw: +m[1], ...more}; if ((m = t.match(/(\d+)-foot-radius(?:, \d+-?foot[- ]?\w*)? (?:Sphere|Cylinder)/i)) || (m = t.match(/(\d+)-foot (?:Emanation|Sphere)/i))) return {sh: "sphere", r: +m[1], ...more};
    if ((m = t.match(/(\d+)-foot[- ](Cone|Cube)/i))) return {sh: m[2].toLowerCase(), r: +m[1], ...more}; return null;
  },
  spells(){ return (SRD.spells || []).map(s => ({s, a: this.of(s)})).filter(x => x.a); },
  size(o){ return o.sh === "line" ? `${o.r} ft long, ${o.lw || 5} ft wide` : o.sh === "sphere" ? `${o.r} ft radius` : `${o.r} ft`; },

  /* ---- its shape. ft: how many board units a foot is */
  points(o, ft){
    const X = o.x + (o.tx || 0), Y = o.y + (o.ty || 0), L = o.r * ft, a = o.a || 0, u = [Math.cos(a), Math.sin(a)], v = [-u[1], u[0]], at = (f, s) => ({x: X + u[0] * f + v[0] * s, y: Y + u[1] * f + v[1] * s});
    if (o.sh === "cone") return [at(0, 0), at(L, L / 2), at(L, -L / 2)]; if (o.sh === "line"){ const w = (o.lw || 5) * ft / 2; return [at(0, w), at(L, w), at(L, -w), at(0, -w)]; } const h = L / 2; return [at(-h, -h), at(h, -h), at(h, h), at(-h, h)];
  },
  has(o, ft, x, y){
    const X = x - o.x - (o.tx || 0), Y = y - o.y - (o.ty || 0), L = o.r * ft, a = o.a || 0, f = X * Math.cos(a) + Y * Math.sin(a), s = Math.abs(-X * Math.sin(a) + Y * Math.cos(a)), e = .01;
    return o.sh === "sphere" ? Math.hypot(X, Y) <= L + e : o.sh === "cone" ? f >= -e && f <= L + e && s <= f / 2 + e : o.sh === "line" ? f >= -e && f <= L + e && s <= (o.lw || 5) * ft / 2 + e : Math.abs(f) <= L / 2 + e && s <= L / 2 + e;
  },
  bounds(o, ft){ if (o.sh === "sphere"){ const r = o.r * ft; return {x: o.x + (o.tx || 0) - r, y: o.y + (o.ty || 0) - r, w: r * 2, h: r * 2}; } const p = this.points(o, ft), xs = p.map(q => q.x), ys = p.map(q => q.y), x = Math.min(...xs), y = Math.min(...ys); return {x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y}; },
  tip(o, ft){ const a = o.a || 0, d = (o.sh === "cube" ? o.r / 2 : o.r) * ft; return {x: o.x + (o.tx || 0) + Math.cos(a) * d, y: o.y + (o.ty || 0) + Math.sin(a) * d}; },
  path(g, o, ft){ g.beginPath(); if (o.sh === "sphere") g.arc(o.x + (o.tx || 0), o.y + (o.ty || 0), o.r * ft, 0, 7); else { for (const p of this.points(o, ft)) g.lineTo(p.x, p.y); g.closePath(); } },
  draw(g, o, ft, grid, z){
    const c = o.color || "#ff6a2b"; g.save(); if (o.hid) g.globalAlpha = .6; const base = g.globalAlpha;
    if (grid){ const b = this.bounds(o, ft); g.globalAlpha = base * .2; g.fillStyle = c; g.beginPath(); for (let x = Math.floor(b.x / grid); x * grid < b.x + b.w; x++) for (let y = Math.floor(b.y / grid); y * grid < b.y + b.h; y++) if (this.has(o, ft, (x + .5) * grid, (y + .5) * grid)) g.rect(x * grid, y * grid, grid, grid); g.fill(); }
    this.path(g, o, ft); g.globalAlpha = base * .22; g.fillStyle = c; g.fill(); g.globalAlpha = base; g.strokeStyle = "rgba(0,0,0,.55)"; g.lineWidth = 5 / z; g.stroke(); g.strokeStyle = c; g.lineWidth = 2.5 / z; g.stroke();
    const X = o.x + (o.tx || 0), Y = o.y + (o.ty || 0); g.fillStyle = "#fff"; g.beginPath(); g.arc(X, Y, 3.5 / z, 0, 7); g.fill();
    const t = [o.name, this.size(o)].filter(Boolean).join(" · "), fs = 13 / z, b = this.bounds(o, ft); if (b.w * z > 60){ g.font = `600 ${fs}px system-ui,sans-serif`; const w = g.measureText(t).width + fs, cx = b.x + b.w / 2, y = b.y - fs * 1.7; g.fillStyle = "rgba(8,5,8,.82)"; g.fillRect(cx - w / 2, y, w, fs * 1.5); g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "top"; g.fillText(t, cx, y + fs * .25); g.textAlign = "left"; }
    g.restore();
  },
  // which tokens it catches: one of their squares' middles is inside
  caught(o, ft, grid, toks){
    return toks.filter(t => { const X = t.x + (t.tx || 0), Y = t.y + (t.ty || 0), n = grid ? Math.max(1, Math.round(t.w / grid)) : 2, s = t.w / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (this.has(o, ft, X + (i + .5) * s, Y + (j + .5) * s)) return true; return this.has(o, ft, X + t.w / 2, Y + t.h / 2); });
  },

  /* ---- the bar under the tools. o: the one that's selected, or the next one to place */
  bar(o, put){
    const n = (v, l, k, min = 5) => el("label", {class: "bd-n"}, l, el("input", {class: "field", type: "number", min, max: 1000, step: 5, value: v, onchange: e => put({[k]: Math.max(min, PX.num(e.target.value, v))})}), "ft"), xs = this.spells(), list = el("datalist", {id: "areaSpells"}, ...xs.map(({s}) => el("option", {value: s.n})));
    return [el("div", {class: "seg"}, ...this.SHAPES.map(([v, l, g]) => el("button", {"aria-pressed": o.sh === v, onclick: () => put({sh: v})}, g + " " + l))), n(o.r, o.sh === "sphere" ? "Radius" : o.sh === "cube" ? "Side" : "Length", "r"), o.sh === "line" ? n(o.lw || 5, "Width", "lw") : null, el("input", {type: "color", value: o.color, title: "Colour", oninput: e => put({color: e.target.value})}),
      list, el("input", {class: "field bd-spell", list: "areaSpells", placeholder: "Or type a spell: Fireball", "aria-label": "Spell", value: o.name || "", onchange: e => { const q = e.target.value.trim(), f = xs.find(x => x.s.n.toLowerCase() === q.toLowerCase()); put(f ? {hurt: "", dt: "", sv: "", ...f.a} : {name: q, hurt: "", dt: "", sv: ""}); }})];
  },
  /* damage for everybody it caught at once (the Dungeon Master) */
  strike(room, o, toks){
    const who = toks.map(t => ({t, x: Tok.info(room, t)})).filter(({x}) => x.h || x.e).map(({x}) => ({x, name: x.name, saved: false, on: true, r: null})); if (!who.length) return toast("Nobody with hit points is in it. Tokens count once they're a hero, a companion or in the encounter.", 6000);
    modal(o.name ? `${o.name}: who's hit?` : "Who's hit?", b => {
      let sv = o.sv || "dex", half = true; const amt = el("input", {class: "field", type: "number", min: 0, placeholder: "0", "aria-label": "Damage"}), type = el("select", {class: "field", "aria-label": "Kind of damage"}, el("option", {value: ""}, "any kind"), ...DAMAGE.map(d => el("option", {value: d, selected: d === o.dt}, d))), dc = el("input", {class: "field", type: "number", value: "13", "aria-label": "Save DC"}), rows = el("div");
      const bonus = w => w.x.h ? w.x.k.saves[sv] : w.x.m ? w.x.m.sv?.[sv] ?? abMod(w.x.m.ab?.[ABILITIES.findIndex(a => a[0] === sv)] ?? 10) : 0;
      const draw = () => rows.replaceChildren(...who.map(w => el("div", {class: "strike"}, el("label", {class: "chk"}, el("input", {type: "checkbox", checked: w.on, onchange: e => { w.on = e.target.checked; }}), w.name), w.r != null ? el("small", {}, `rolled ${w.r}`) : el("small", {}, `save ${PX.sign(bonus(w))}`), el("div", {class: "seg"}, el("button", {"aria-pressed": !w.saved, onclick: () => { w.saved = false; draw(); }}, "Failed"), el("button", {"aria-pressed": w.saved, onclick: () => { w.saved = true; draw(); }}, "Saved")))));
      const save = all => { for (const w of who) if (all || !w.x.h){ w.r = Dice.compute("d20").total + bonus(w); w.saved = w.r >= PX.num(dc.value, 10); } draw(); };
      b.append(el("div", {class: "setrow start wrap strike-in"}, amt, type, o.hurt ? el("button", {class: "btn small", onclick: async () => { const r = await Dice.roll(o.hurt, {label: `${o.name} ${String(o.dt).toLowerCase()}`, secret: DM.secret()}); if (r) amt.value = r.total; }}, "🎲 Roll " + o.hurt) : null), el("div", {class: "setrow start wrap strike-in"}, el("span", {}, "Save"), el("select", {class: "field", style: "width:auto", "aria-label": "Saving throw", onchange: e => { sv = e.target.value; draw(); }}, ...ABILITIES.map(([a, n]) => el("option", {value: a, selected: a === sv}, n))), el("span", {}, "against"), dc, el("button", {class: "btn small", onclick: () => save(false)}, "🎲 Roll for the monsters"), el("button", {class: "btn small", onclick: () => save(true)}, "🎲 For everyone")), rows,
        el("label", {class: "chk"}, el("input", {type: "checkbox", checked: half, onchange: e => { half = e.target.checked; }}), "Whoever saved still takes half"),
        el("div", {class: "setrow end"}, el("button", {class: "btn primary", onclick: async () => { const n = PX.num(amt.value); if (!n) return amt.focus(); closeModal(); for (const w of who) if (w.on){ const d = w.saved ? half ? Math.floor(n / 2) : 0 : n; if (d) await (w.x.h ? Hero.hurt(Hero.get(w.x.h.id), d, type.value) : DM.hit(w.x.e, d, type.value)); } toast("Done. Everyone's hit points are updated.", 4000); }}, "Deal the damage"))); draw();
    });
  },
};
