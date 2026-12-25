"use strict";
/* Tokens on the whiteboard that know who they are. A token's public record only says which hero it is (hero)
   or which creature of the encounter (cmb, an id that means nothing by itself). Hit points, Armor Class and
   the rest of a creature are looked up in the Dungeon Master's own records, so players' apps don't have them:

     dme:now     the encounter            dmt:<token>   which monster a token is, also outside a fight */
const Tok = {
  SIZES: [["Tiny", .5], ["Small", 1], ["Medium", 1], ["Large", 2], ["Huge", 3], ["Gargantuan", 4]],
  squares(size){ return this.SIZES.find(([n]) => String(size || "").startsWith(n))?.[1] || 1; },
  all(room){ const out = []; for (const [k, v] of room.recs) if (/^(dm)?w:/.test(k) && v.d?.kind === "tok" && !v.d.deleted) out.push({...v.d, id: k.slice(k.indexOf(":") + 1), hid: k[0] === "d"}); return out; },
  // creatures of the encounter that only have a hidden token: players shouldn't read their names in the turn order
  unseen(room){ const f = DM.fight(room), seen = new Set(), hid = new Set(); for (const o of this.all(room)){ const c = f.list.find(x => o.cmb ? x.id === o.cmb : x.pc && x.pc === o.hero); if (c) (o.hid ? hid : seen).add(c.id); } for (const id of seen) hid.delete(id); return hid; },
  shownPic(room, cmb){ return this.all(room).find(o => o.cmb === cmb && !o.hid)?.file || ""; },

  /* what's known about a token, for whoever is looking. Worked out again when a record behind it changes */
  cache: new Map(), stamp: "",
  info(room, o){
    const s = PX.rev(room, "cs", "cl", "wp", "cc", "dme", "dmt", "dmm", "dmx", "ini") + PX.isDM() + !!SRD.monsters + !!SRD.items + !!SRD.heroes; if (s !== this.stamp){ this.stamp = s; this.cache.clear(); }
    const key = [o.id, o.cmb, o.hero].join(); let x = this.cache.get(key); if (!x) this.cache.set(key, x = this.look(room, o)); return x;
  },
  look(room, o){
    const dm = PX.isDM(), ini = PX.get(room, "ini:now"), pub = ini?.on ? ini.list.find(c => o.cmb ? c.id === o.cmb : o.hero && c.pc === o.hero) : null, f = dm ? DM.fight(room) : null, e = f?.list.find(c => o.cmb ? c.id === o.cmb : o.hero && c.pc === o.hero), turn = dm ? !!e && f.round > 0 && f.turn === e.id : !!pub && ini.turn === pub.id;
    const h = o.hero && Hero.get(o.hero, room);
    if (h){ const k = Hero.calc(h); return {h, k, e, turn, name: h.name, pic: h.pic, hp: k.hp, max: k.hpMax, temp: k.temp, ac: k.ac, init: e?.init ?? null, cond: Object.keys(h.live.cond || {}), dead: Hero.dead(h), out: k.hp === 0, can: Hero.canEdit(h)}; }
    const ref = e?.ref || (dm && PX.get(room, "dmt:" + o.id)?.ref) || "", m = ref ? Bestiary.find(ref, room) : null;
    if (e || m) return {e, m, turn, name: o.name, pic: "", hp: e ? e.hp : m.hp, max: e ? e.max : m.hp, ac: e ? e.ac : m.ac, init: e?.init ?? null, cond: Object.keys(e?.cond || {}), out: !!e && e.hp <= 0, can: true, mon: 1};
    return {turn, name: o.name, pic: "", cond: pub?.cond || [], out: pub?.hurt === 2 || !!pub?.dead, hurt: pub?.hurt === 1, mon: o.cmb ? 1 : 0};
  },
  // may you move it? Your own heroes and companions, and plain pieces. The Dungeon Master moves everything
  mayMove(room, o){ if (PX.isDM()) return true; if (o.cmb) return false; const h = o.hero && Hero.get(o.hero, room); return !h || Hero.canEdit(h); },

  /* ---- drawing */
  draw(g, o, x, im, z){
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2, q = o.w * .46;
    if (o.hid) g.globalAlpha = .55;
    g.save(); g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = o.w * .1 * z; g.shadowOffsetY = o.w * .04 * z; g.fillStyle = o.ring || "#d2202c"; g.beginPath(); g.arc(cx, cy, q, 0, 7); g.fill(); g.restore();
    g.save(); g.beginPath(); g.arc(cx, cy, q * .87, 0, 7); g.clip(); g.fillStyle = "#1c1318"; g.fillRect(o.x, o.y, o.w, o.h);
    if (im){ const m = Math.min(im.width, im.height), t = Math.max(0, (im.height - m) * .15); g.drawImage(im, (im.width - m) / 2, t, m, m, cx - q, cy - q, q * 2, q * 2); }
    else { g.fillStyle = "#fdf8f6"; g.font = `700 ${o.w * .46}px "EB Garamond",Georgia,serif`; g.textAlign = "center"; g.textBaseline = "middle"; const num = (o.name || "").match(/\d+$/); g.fillText((x.name || o.name || "?").trim().charAt(0).toUpperCase() + (num ? num[0] : ""), cx, cy + o.w * .03); }
    if (x.out || x.dead){ g.fillStyle = "rgba(90,0,8,.62)"; g.fillRect(o.x, o.y, o.w, o.h); } g.restore();
    if (o.hid){ g.strokeStyle = "#fff"; g.lineWidth = 2 / z; g.setLineDash([5 / z, 4 / z]); g.beginPath(); g.arc(cx, cy, q, 0, 7); g.stroke(); g.setLineDash([]); }
    // several creatures of one kind share a picture, so their number goes on a badge
    const num = im && (o.name || "").match(/(\d+)$/); if (num && o.w * z > 26){ const r = Math.max(o.w * .15, 8 / z), bx = o.x + o.w * .15, by = o.y + o.h * .17; g.fillStyle = "#120a0e"; g.strokeStyle = o.ring || "#d2202c"; g.lineWidth = r * .22; g.beginPath(); g.arc(bx, by, r, 0, 7); g.fill(); g.stroke(); g.fillStyle = "#fff"; g.font = `700 ${r * 1.25}px system-ui,sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(num[1], bx, by + r * .06); }
    const cs = x.cond || []; if (cs.length && o.w * z > 30){ const s = Math.max(o.w * .27, 13 / z), n = cs.length > 3 ? 2 : cs.length; g.font = `${s * .74}px system-ui,"Segoe UI Emoji","Noto Color Emoji",sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; for (let i = 0; i <= n - (cs.length > 3 ? 0 : 1); i++){ const a = -.62 + i * .62, bx = cx + Math.cos(a) * q, by = cy + Math.sin(a) * q; g.fillStyle = "rgba(12,7,10,.9)"; g.beginPath(); g.arc(bx, by, s * .56, 0, 7); g.fill(); g.fillStyle = "#fff"; g.fillText(i === 2 && cs.length > 3 ? "+" + (cs.length - 2) : Conds.icon(cs[i]), bx, by + s * .05); } }
    if (x.max && o.w * z > 22){ const p = Math.max(0, Math.min(1, x.hp / x.max)), h = Math.max(o.w * .07, 4 / z), w = o.w * .84, l = cx - w / 2, y = o.y + o.h; g.fillStyle = "rgba(8,5,8,.85)"; g.fillRect(l - h * .2, y - h * .2, w + h * .4, h * 1.4); g.fillStyle = p <= .25 ? "#e2404e" : p <= .5 ? "#e0a63f" : "#4fb56f"; g.fillRect(l, y, w * p, h); }
    g.textAlign = "left";
  },
  // names come last, so no token covers another one's
  label(g, o, x, z){
    const cx = o.x + (o.tx || 0) + o.w / 2, y = o.y + (o.ty || 0) + o.h + (x.max ? Math.max(o.w * .07, 4 / z) * 1.3 : 0), name = x.name || o.name; if (name && o.w * z > 34){ let fs = Math.max(11 / z, o.w * .16), t = name; const font = () => { g.font = `600 ${fs}px system-ui,sans-serif`; return g.measureText(t).width + fs * .8; }, room = Math.max(o.w * 1.9, 74 / z); g.textAlign = "center"; g.textBaseline = "top"; let w = font();
      // too long for the space beside its neighbours: smaller first, then shortened, but never the number at the end
      if (w > room){ fs = Math.max(9.5 / z, fs * room / w); w = font(); const end = name.match(/ \d+$/)?.[0] || ""; for (let n = name.length - end.length - 1; w > room && n > 2; n--){ t = name.slice(0, n).trim() + "…" + end; w = font(); } } g.fillStyle = x.turn ? "#ffd76a" : "rgba(8,5,8,.78)"; g.fillRect(cx - w / 2, y, w, fs * 1.4); g.fillStyle = x.turn ? "#1b1006" : "#fff"; g.fillText(t, cx, y + fs * .2); }
    g.textAlign = "left";
  },

  /* ---- the card beside the map for the token you clicked */
  card(room, o, close, acts){
    const x = this.info(room, o), dm = PX.isDM(), h = x.h, e = x.e, m = x.m, tag = x.turn ? el("em", {class: "tc-turn"}, "Its turn now") : null;
    const top = (pic, sub) => el("div", {class: "tc-top"}, pic ? PX.pic(pic, {alt: ""}, 160) : el("span", {class: "mon-glyph sm"}, m ? Bestiary.glyph(m.t) : (x.name || "?").trim().charAt(0).toUpperCase()), el("div", {}, el("b", {}, x.name || "Piece"), sub ? el("small", {}, sub) : null, tag), el("button", {class: "btn icon", "aria-label": "Close", onclick: close}, icon("x")));
    const nums = xs => el("div", {class: "dm-nums"}, ...xs.filter(([, v]) => v != null && v !== "").map(([l, v]) => el("span", {}, el("small", {}, l), v))), bar = hit => el("div", {class: "tc-hp"}, el("div", {class: "comp-hp"}, Hero.hpBar({hp: x.hp, hpMax: x.max || 1, temp: x.temp}), el("b", {}, `${x.hp}/${x.max}`), x.temp ? el("em", {}, `+${x.temp}`) : null), hit ? DM.hpBox("t" + o.id, hit, true) : null);
    const line = (k, xs) => xs?.length ? el("p", {class: "tc-def " + k}, el("b", {}, {res: "Resists ", imm: "Immune to ", vul: "Weak to "}[k]), xs.join(", ")) : null;
    if (h){ const d = k => x.k.def[k].map(z => z.n), all = x.can;
      return el("div", {class: "tok-card glass"}, top(h.pic, `${x.k.line}${h.comp ? " · " + Companions.who(h, room) : ""}`), nums([["AC", x.ac], ["Init", x.init], ["Speed", x.k.speed], ["Perc.", x.k.pp], ...(x.k.ca ? [["DC", x.k.dc]] : [])]), bar(all ? (n, t) => n > 0 ? Hero.hurt(Hero.get(h.id), n, t) : Hero.heal(Hero.get(h.id), -n) : null),
        el("div", {class: "conds"}, ...Hero.condChips(h, all), all ? el("button", {class: "cond add", onclick: () => Hero.condPicker(h)}, "+ Condition") : null, ...Hero.buffChips(h, all), all ? el("button", {class: "cond add", onclick: () => Kit.buff(h)}, "+ Buff") : null), line("res", d("res")), line("imm", d("imm")), line("vul", d("vul")),
        el("div", {class: "setrow start wrap"}, h.sb ? el("button", {class: "btn small", onclick: () => this.block({...h.sb, n: h.name, ac: x.k.ac, hp: x.k.hpMax}, all ? h : null)}, "📕 Stat block") : null, el("button", {class: "btn small", onclick: () => Sheets.open(h.id)}, "📜 Open the sheet"), dm && h.npc ? el("button", {class: "btn small", onclick: () => Companions.control(h)}, "🎮 Who controls it") : null, dm && !e ? el("button", {class: "btn small", onclick: () => DM.set(f => ({list: [...f.list, {id: randHex(4), pc: h.id, n: h.name, dex: x.k.m.dex, init: null}]}))}, "⚔ Into the encounter") : null, ...acts)); }
    if (dm && (e || m)){ const d = Bestiary.defs(m), who = e || {n: o.name, ref: PX.get(room, "dmt:" + o.id)?.ref};
      return el("div", {class: "tok-card glass"}, top(m && Bestiary.pic(m, room), m ? [m.s, m.t].filter(Boolean).join(" ") : ""), nums([["AC", x.ac], ["Init", x.init], ["Speed", PX.num(m?.sp) || ""], ["CR", m ? crText(m.cr) : ""]]), bar(e ? (n, t) => DM.hit(e, n, t) : null),
        e ? el("div", {class: "conds"}, ...DM.chips(e.cond, c => DM.upd(e.id, {cond: c})), el("button", {class: "cond add", onclick: () => DM.condMenu(e.n, () => DM.fight(room).list.find(c => c.id === e.id)?.cond || {}, c => DM.upd(e.id, {cond: c}))}, "+ Condition")) : null, line("res", d.res), line("imm", d.imm), line("vul", d.vul),
        el("div", {class: "setrow start wrap"}, m ? el("button", {class: "btn small", onclick: () => this.block({...m, n: o.name || m.n})}, "📕 Stat block") : null, e ? el("button", {class: "btn small", title: "Rename, or change its numbers", onclick: () => DM.fix(e)}, icon("pen"), "Change") : null,
          e ? el("button", {class: "btn small", onclick: () => Companions.fromFight(e)}, "🎮 Let a player control it") : el("button", {class: "btn small", onclick: async () => { const [id] = await DM.addN(m, 1, false, false); await Board.change(o, {cmb: id, name: DM.fight(room).list.find(c => c.id === id)?.n || o.name}); toast(`${who.n} is in the encounter now.`); }}, "⚔ Into the encounter"), ...acts)); }
    return x.cond.length || x.turn || o.cmb ? el("div", {class: "tok-card glass"}, top(o.file, x.out ? "Down" : x.hurt ? "Badly hurt" : ""), el("div", {class: "conds"}, ...x.cond.map(n => el("button", {class: "cond", onclick: () => condPopup(n)}, `${Conds.icon(n)} ${n}`)))) : null;
  },
  block(m, hero){ modal(m.n, b => b.append(Bestiary.block(m, {pic: false, hero})), {wide: true}); },
};
