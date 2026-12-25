"use strict";
/* What a character is and can do, worked out from its records. Two records each:
   cs:<owner>.<id>  the character: classes, scores, gear, notes, and any other forms it can take
   cl:<owner>.<id>  what changes during play: hit points, conditions, spell slots used, which form it's in
   so the Dungeon Master can deal damage while the player edits something else. An id that starts with "x"
   is private: the server only sends it to its owner and the Dungeon Masters.

   Classes: "classes" is a list of {n: name, s: subclass, l: level}, first one first. "cls", "sub" and
   "level" repeat the first class and the total level: they're all that characters made before
   multiclassing have, and older copies of the app still read them.

   Forms: "forms" is a list of second sheets ({id, n, ...the fields in FORM_KEYS}). While cl's "form"
   names one, its fields stand in for the character's own. Name, story, gear, coins, conditions, spell
   slots and (unless the form says otherwise) class levels and hit points stay the same person's. */
const CLASS_KEYS = ["cls", "sub", "level", "classes"];
const FORM_KEYS = ["species", "kin", "ab", "saves", "saveMisc", "skills", "skillAb", "hpMax", "ac", "acMisc", "speed", "initMisc", "pb", "attacks", "feats", "spells", "castAb", "slots", "uses", "defs", "looks", "noAuto", "dfs", "adj", "picks", "v", "tr", "ddb"];
const CAST_TYPE = {bard: "full", cleric: "full", druid: "full", sorcerer: "full", wizard: "full", paladin: "half", ranger: "half", warlock: "pact"};
const CAST_TYPES = {"": "No spells", full: "Full caster (like a wizard)", half: "Half caster (like a paladin)", third: "A third (some subclasses)", pact: "Pact Magic (like a warlock)"};
// what a class gives when it isn't the first one
const MULTI_PF = {barbarian: ["Shields", "Martial Weapons"], bard: ["Light Armor", "Tool: one instrument", "Skill: one more"], cleric: ["Light Armor", "Medium Armor", "Shields"], druid: ["Light Armor", "Shields"], fighter: ["Light Armor", "Medium Armor", "Shields", "Martial Weapons"], monk: [], paladin: ["Light Armor", "Medium Armor", "Shields", "Martial Weapons"], ranger: ["Light Armor", "Medium Armor", "Shields", "Martial Weapons", "Skill: one more"], rogue: ["Light Armor", "Tool: Thieves' Tools", "Skill: one more"], sorcerer: [], warlock: ["Light Armor"], wizard: []};
const Hero = {
  all(room = R()){ return PX.items(room, "cs").map(c => this.view(c, c.id, room)).sort((a, b) => (a.npc ? 1 : 0) - (b.npc ? 1 : 0) || (a.name || "").localeCompare(b.name || "")); },
  get(id, room = R()){ const c = PX.get(room, "cs:" + id); return c ? this.view(c, id, room) : null; },
  live(id, room = R()){ return PX.get(room, "cl:" + id) || {}; },
  raw(id, room = R()){ const c = PX.get(room, "cs:" + id); if (!c) return null; const d = JSON.parse(JSON.stringify(c)); for (const x of ["id", "owner", "live", "mod", "by"]) delete d[x]; return d; },
  // the character as it is right now: in another form, that form's sheet
  view(c, id, room){
    const live = this.live(id, room), out = {...c, id, owner: id.split(".")[0], live, basePic: c.pic || ""}, f = live.form && (c.forms || []).find(x => x.id === live.form); if (!f) return out;
    for (const k of FORM_KEYS) out[k] = f[k]; if (f.ownCls) for (const k of CLASS_KEYS) out[k] = f[k]; if (f.pic) out.pic = f.pic; out.form = f;
    if (f.ownHp) out.live = {...live, hp: live.fhp?.[f.id] ?? null}; return out;
  },
  mine(room = R()){ const last = localStorage.getItem("sl.hero:" + room.id); return this.get(last || "", room) || this.all(room).find(c => c.owner === PX.uid() && !c.npc) || null; },
  canEdit(c){ return PX.isDM() || c.owner === PX.uid(); },
  // somebody else plays them from now on, or they become private: the id says both, so the records move
  async move(c, owner, priv = !!c.id.split(".")[1]?.startsWith("x")){
    const room = R(), id = owner + "." + (priv ? "x" : "") + randHex(6), d = this.raw(c.id), l = {...this.live(c.id)}; delete l.mod; delete l.by; await Sync.put(room, "cs:" + id, d); await Sync.put(room, "cl:" + id, l);
    for (const a of PX.items(room, "ab")) if (a.hero === c.id && (PX.isDM() || a.id.startsWith(PX.uid() + "."))) await PX.patch(room, "ab:" + a.id, {hero: id});
    for (const [k, v] of [...room.recs]) if (/^(dm)?w:/.test(k) && v.d?.hero === c.id && !v.d.deleted) await PX.patch(room, k, {hero: id});
    if (PX.isDM()){ const f = PX.get(room, "dme:now"); if (f?.list?.some(x => x.pc === c.id)) await PX.patch(room, "dme:now", {list: f.list.map(x => x.pc === c.id ? {...x, pc: id} : x)}); }
    await PX.del(room, "cs:" + c.id); await PX.del(room, "cl:" + c.id); if (PX.isDM()) await DM.tell(room, DM.fight(room)); return id;
  },
  // a change to the sheet goes to the form that's showing, if it's one of the form's own fields
  save(id, change){
    const fid = this.live(id).form;
    return PX.patch(R(), "cs:" + id, cur => {
      const f = fid && (cur.forms || []).find(x => x.id === fid); if (!f) return change; const mine = {}, its = {};
      for (const [k, v] of Object.entries(change)) (FORM_KEYS.includes(k) || k === "pic" || f.ownCls && CLASS_KEYS.includes(k) ? its : mine)[k] = v;
      return {...mine, forms: cur.forms.map(x => x.id === fid ? {...x, ...its} : x)};
    });
  },
  setLive(id, change){
    return PX.patch(R(), "cl:" + id, cur => { const f = cur.form && "hp" in change && (this.raw(id)?.forms || []).find(x => x.id === cur.form); if (!f?.ownHp) return change; const {hp, ...rest} = change; return {...rest, fhp: {...(cur.fhp || {}), [f.id]: hp}}; });
  },

  /* ---- classes */
  srdClass(n){ n = String(n || "").trim().toLowerCase(); return (SRD.heroes?.classes || []).find(x => x.n.toLowerCase() === n); },
  classes(c){
    const xs = c.classes?.length ? c.classes : [{n: c.cls || "", s: c.sub || "", l: c.level || 1}];
    return xs.map(x => { const d = this.srdClass(x.n), sub = d?.su.find(s => s.n.toLowerCase() === String(x.s || "").trim().toLowerCase()), arcane = /eldritch knight|arcane trickster/i.test(x.s || "");
      return {n: x.n || "", s: x.s || "", l: Math.min(20, Math.max(1, PX.num(x.l, 1))), hd: d?.hd || PX.num(x.hd) || 8, ct: x.ct != null && x.ct !== "" ? x.ct : d ? CAST_TYPE[d.i] || (arcane ? "third" : "") : "", ca: x.ca || d?.ca || (arcane ? "int" : ""), own: {ct: x.ct, ca: x.ca, hd: x.hd}, d, sub}; });
  },
  // what to save for a list of classes, with the older fields kept in step
  classFields(xs){ const out = xs.map(x => { const o = {n: x.n.trim(), s: (x.s || "").trim(), l: PX.num(x.l, 1)}; for (const k of ["ct", "ca", "hd"]) if (x[k]) o[k] = x[k]; return o; }); return {classes: out, cls: out[0]?.n || "", sub: out[0]?.s || "", level: Math.max(1, out.reduce((t, x) => t + x.l, 0))}; },
  spc(c){ const s = String(c.species || "").trim().toLowerCase(); return (SRD.heroes?.species || []).find(x => x.n.toLowerCase() === s); },
  // a class's own features, without the ones that belong to a subclass
  classFeats(d){ return d.ft.filter(f => !d.su.some(s => s.ft.some(x => x.n === f.n && x.l === f.l))); },
  // what a level brings, with the features a class gains again later on
  gained(d, l){ return this.classFeats(d).filter(f => f.l === l || (f.d.match(/gain this feature again at \w+ levels? ([^.]*)/)?.[1].match(/\d+/g) || []).includes(String(l))); },
  /* spell slots. One casting class uses its own table; several share the multiclass one, and Pact Magic stays apart */
  slotsFor(xs){
    const none = [0, 0, 0, 0, 0, 0, 0, 0, 0], full = this.srdClass("Wizard")?.lv, at = l => l > 0 && full ? full[Math.min(20, l) - 1].slots : none, half = x => Math.ceil(x.l / 2), third = x => x.l < 3 ? 0 : Math.ceil(x.l / 3);
    const cast = xs.filter(x => ["full", "half", "third"].includes(x.ct)), pact = xs.filter(x => x.ct === "pact"), wl = pact.length && this.srdClass("Warlock")?.lv[Math.min(20, pact.reduce((t, x) => t + x.l, 0)) - 1].slots;
    const p = wl && wl.findIndex(n => n) >= 0 ? {l: wl.findIndex(n => n) + 1, n: Math.max(...wl)} : null;
    if (!cast.length) return {slots: wl || none, pact: null, pactOnly: !!p};
    const one = cast.length === 1 && cast[0]; if (one) return {slots: one.d?.lv[one.l - 1].slots.length && one.ct === CAST_TYPE[one.d.i] ? one.d.lv[one.l - 1].slots : at(one.ct === "full" ? one.l : one.ct === "half" ? half(one) : third(one)), pact: p};
    return {slots: at(cast.reduce((t, x) => t + (x.ct === "full" ? x.l : x.ct === "half" ? half(x) : Math.floor(x.l / 3)), 0)), pact: p};
  },
  // things that run out and come back with a rest, for the classes in the free rules
  autoUses(xs, m, pb){
    const out = [], add = (n, max, rest, back) => max > 0 && out.push({n, max, rest, back, auto: 1});
    for (const {d, l} of xs){ if (!d) continue; const x = d.lv[l - 1].x || {};
      if (d.i === "barbarian") add("Rage", x.rage_count, "long", 1); if (d.i === "bard") add("Bardic Inspiration", Math.max(1, m.cha), l >= 5 ? "short" : "long"); if (d.i === "druid") add("Wild Shape", x.wild_shape_uses, "long", 1);
      if (d.i === "cleric" || d.i === "paladin") add("Channel Divinity" + (xs.filter(y => ["cleric", "paladin"].includes(y.d?.i)).length > 1 ? ` (${d.n})` : ""), x.channel_divinity_charges || (d.i === "paladin" && l >= 3 ? 2 : 0), "long", 1); if (d.i === "paladin") add("Lay On Hands (hit points)", 5 * l, "long");
      if (d.i === "fighter"){ add("Second Wind", x.second_wind_uses, "long", 1); if (l >= 2) add("Action Surge", l >= 17 ? 2 : 1, "short"); if (l >= 9) add("Indomitable", l >= 17 ? 3 : l >= 13 ? 2 : 1, "long"); }
      if (d.i === "monk") add("Focus Points", x.focus_points, "short"); if (d.i === "sorcerer"){ add("Innate Sorcery", 2, "long"); add("Sorcery Points", x.sorcery_points, "long"); } if (d.i === "ranger") add("Hunter's Mark without a slot", x.favored_enemies, "long"); if (d.i === "warlock" && l >= 2) add("Magical Cunning", 1, "long"); if (d.i === "wizard") add("Arcane Recovery", 1, "long"); }
    return out;
  },

  // what an item is: from the free rules, or something the group made themselves
  gear(i){ const own = Armory.of(i); if (own) return own; const n = String(typeof i === "string" ? i : i?.n || "").toLowerCase().replace(/,? ?\+\d$/, ""); return (SRD.items?.equip || []).find(e => e.n.toLowerCase() === n); },
  /* everything that follows from the sheet */
  calc(c){
    const xs = this.classes(c), total = xs.reduce((t, x) => t + x.l, 0), L = Math.min(20, total), pb = PX.num(c.pb) || profFor(L), has = i => xs.find(x => x.d?.i === i), feat = re => (c.feats || []).some(f => re.test(f.n || "")), ab = {}, m = {}, fx = Fx.gather(c), why = {}; for (const [k, name] of ABILITIES){ ab[k] = PX.num(c.ab?.[k], 10); const up = [["Score", ab[k]]]; for (const f of fx) if (f.t === "ab:" + k && !f.a){ const was = ab[k], v = PX.num(f.v); ab[k] = v > 0 ? Math.max(was, Math.min(f.max || 30, was + v)) : Math.max(1, was + v); up.push([f.src, ab[k] === was ? `already ${was}` : PX.sign(ab[k] - was)]); } for (const f of fx) if (f.t === "abset:" + k && PX.num(f.v) > ab[k]){ ab[k] = PX.num(f.v); up.push([f.src, "becomes " + ab[k]]); } m[k] = abMod(ab[k]); why["ab:" + k] = up; }
    // hand: for a number somebody typed in, only what's temporary comes on top
    const add = (ts, hand) => Fx.sum(fx, ts, m, f => !hand || f.temp || f.src === "Set by hand"), knows = t => fx.some(f => f.t === t);
    const live = c.live || {}, exh = PX.num(live.exh), cls = xs[0].d, pen = -2 * exh, jack = (has("bard")?.l || 0) > 1 ? Math.floor(pb / 2) : 0, draconic = has("sorcerer")?.sub && has("sorcerer").l >= 3 ? has("sorcerer").l : 0;
    const saves = {}; for (const [k] of ABILITIES) { const e = add(["d20", "save", "save:" + k]), p = c.saves?.[k] || knows("sprof:" + k); saves[k] = m[k] + (p ? pb : 0) + PX.num(c.saveMisc) + pen + e.n; why["save:" + k] = [[Fx.AB[k], PX.sign(m[k])], p ? ["Proficient", PX.sign(pb)] : null, PX.num(c.saveMisc) ? ["All saves", PX.sign(PX.num(c.saveMisc))] : null, pen ? ["Exhaustion", PX.sign(pen)] : null, ...e.why].filter(Boolean); }
    const skills = SKILLS.map(([n, a]) => { const p = Math.max(PX.num(c.skills?.[n]), knows("exp:" + n) ? 2 : 0, knows("prof:" + n) ? 1 : 0), z = c.skillAb?.[n] || a, e = add(["d20", "check", "skill:" + n]); why["skill:" + n] = [[Fx.AB[z], PX.sign(m[z])], p ? [p > 1 ? "Expertise" : "Proficient", PX.sign(p * pb)] : jack ? ["Jack of All Trades", PX.sign(jack)] : null, pen ? ["Exhaustion", PX.sign(pen)] : null, ...e.why].filter(Boolean); return {n, a: z, p, v: m[z] + p * pb + (p ? 0 : jack) + pen + e.n, dice: e.dice, adv: e.adv, dis: e.dis}; });
    let hpMax = PX.num(c.hpMax); if (!hpMax && (cls || xs[0].n)) hpMax = Math.max(1, xs.reduce((t, x, i) => t + x.l * (x.hd / 2 + 1 + m.con) + (i ? 0 : x.hd / 2 - 1), 0) + (/dwarf/i.test(c.species || "") ? L : 0) + draconic + (feat(/^tough$/i) ? 2 * L : 0)); hpMax ||= 10; { const e = add(["hp"], !!PX.num(c.hpMax)); why.hp = [[PX.num(c.hpMax) ? "Typed in" : "Classes and Constitution", hpMax], ...e.why]; hpMax = Math.max(1, hpMax + e.n); }
    const items = c.items || [], gear = i => this.gear(i), plus = i => i.wid ? 0 : +(String(i.n).match(/\+(\d)$/)?.[1] || 0), held = s => s.g.own ? s.g.ac : 2 + plus(s.i);
    let ac = 10 + m.dex, acWhy = "10 + Dex"; const better = (n, why) => { if (n > ac){ ac = n; acWhy = why; } };
    const worn = items.filter(i => i.on).map(i => ({i, g: gear(i)})).filter(x => x.g?.k === "armor"), body = worn.find(x => !x.g.sh), shield = worn.find(x => x.g.sh);
    if (has("barbarian")) better(10 + m.dex + m.con, "Unarmored Defense"); if (!body && !shield && has("monk")) better(10 + m.dex + m.wis, "Unarmored Defense"); if (draconic) better(10 + m.dex + m.cha, "Draconic Resilience");
    if (body){ ac = body.g.ac + Math.min(m.dex, body.g.dx === 0 ? 0 : body.g.dx) + plus(body.i); if (body.g.dx === 0) ac = body.g.ac + plus(body.i); acWhy = body.i.n; } if (shield){ ac += held(shield); acWhy += " + shield"; } ac += PX.num(c.acMisc);
    if (!body) for (const f of fx) if (f.t === "acbase") better(PX.num(f.v) + m.dex + (shield ? held(shield) : 0), f.src); if (c.ac){ ac = PX.num(c.ac); acWhy = "set by hand"; }
    { const e = Fx.sum(fx, ["ac"], m, f => c.ac ? f.temp || f.src === "Set by hand" : !f.worn || !!body); ac += e.n; why.ac = [[acWhy, ac - e.n], ...e.why]; if (e.why.length) acWhy += e.why.map(([s, v]) => `, ${s} ${v}`).join(""); }
    const crit = Math.max(2, Math.min(20, ...fx.filter(f => f.t === "crit").map(f => PX.num(f.v, 20)))), gwf = feat(/^great weapon fighting$/i), savage = feat(/^savage attacker$/i), masters = Fx.picks(c).filter(p => p.kind === "weapon" && Array.isArray(p.v) && p.v.length).flatMap(p => p.v);
    const neg = s => s.replace("−", "-"), attacks = items.filter(i => i.on).map(i => ({i, g: gear(i)})).filter(x => x.g?.k === "weapon").map(({i, g}) => { const mod = g.ab ? m[g.ab] : g.rg ? m.dex : g.pr.includes("Finesse") || has("monk") ? Math.max(m.str, m.dex) : m.str, b = plus(i), way = g.rg ? "ranged" : "melee", eh = add(["d20", "attack", "attack:" + way]), ed = add(["damage", "damage:" + way]), flat = mod + b + ed.n + PX.num(g.db), d = (flat ? neg(PX.sign(flat)) : "") + ed.dice + (g.xd || []).map(x => "+" + String(x[0]).replace(/^\+/, "")).join(""), big = !g.rg && /Two-Handed|Versatile/.test(g.pr.join()), known = masters.length && !masters.includes(g.n || i.n);
      return {n: g.own ? g.n : i.n, hit: mod + pb + b + pen + eh.n + PX.num(g.hb), ts: ["d20", "attack", "attack:" + way], dice: eh.dice, adv: eh.adv, dis: eh.dis, best: savage, low: gwf && big ? (g.d2 && !/Two-Handed/.test(g.pr.join()) ? 2 : 1) : 0, own2: g.own && i.wid, dmg: g.dm + d, dmg2: g.d2 ? g.d2 + d : "", type: [g.dt, ...(g.xd || []).map(x => x[1])].filter(Boolean).join(" + "), range: g.r ? g.r : g.pr.includes("Reach") ? "Reach 10 ft." : "Reach 5 ft.", note: [...g.pr.filter(p => p !== "Monk"), g.ma && !known ? "Mastery: " + g.ma : ""].filter(Boolean).join(", ")}; });
    for (const a of c.attacks || []){ const far = /^\d+\s*\/|range/i.test(a.range || ""), ts = ["d20", "attack", "attack:" + (far ? "ranged" : "melee")], e = add(ts, 1), ed = add(["damage", "damage:" + (far ? "ranged" : "melee")], 1), more = (ed.n ? neg(PX.sign(ed.n)) : "") + ed.dice; attacks.push({...a, raw: a, dmg: a.dmg ? a.dmg + more : "", ...(a.dmg2 ? {dmg2: a.dmg2 + more} : {}), hit: a.hit === "" || a.hit == null ? null : PX.num(a.hit) + pen + e.n, ts, dice: e.dice, adv: e.adv, dis: e.dis, best: savage, own: 1}); }
    const mk = has("monk"), fist = mk ? Math.max(m.dex, m.str) : m.str, fe = add(["d20", "attack", "attack:melee"]), fd = add(["damage", "damage:melee"]), fm = (n => n ? neg(PX.sign(n)) : "")(fist + fd.n); if (!(c.attacks || []).some(a => /^unarmed strike$/i.test(a.n))) attacks.push({n: "Unarmed strike", hit: fist + pb + pen + fe.n, ts: ["d20", "attack", "attack:melee"], dice: fe.dice, adv: fe.adv, dis: fe.dis, dmg: mk ? `1d${mk.l > 16 ? 12 : mk.l > 10 ? 10 : mk.l > 4 ? 8 : 6}${fm}${fd.dice}` : (fd.dice ? "1" + fm + fd.dice : String(Math.max(1, 1 + m.str + fd.n))), type: "Bludgeoning", range: "Reach 5 ft.", note: ""});
    /* casting: one line for each class that casts */
    const sa = add(["d20", "attack", "attack:spell"]), dce = add(["dc"]), order = Fx.picks(c).filter(p => p.kind === "opt" && Array.isArray(p.v)).flatMap(p => p.v.map(n => ({...p.opts.find(o => o.n === n), cls: p.key.split(":")[0]})));
    const sl = this.slotsFor(xs), casts = xs.filter(x => x.ct && x.ca).map(x => { const own = this.slotsFor([x]).slots, lv = x.d && x.ct === CAST_TYPE[x.d.i] ? x.d.lv[x.l - 1] : null; return {n: x.n, ca: x.ca, dc: 8 + pb + m[x.ca], atk: pb + m[x.ca] + pen, cantrips: lv?.ca || 0, prepared: lv?.pr || 0, max: own.reduce((t, n, i) => n ? i + 1 : t, x.ct === "third" && x.l < 3 ? 0 : 1), l: x.l}; });
    for (const q of casts) if (q.cantrips && order.some(o => o.cantrip && o.cls === q.n.toLowerCase())) q.cantrips++;
    if (c.castAb){ if (casts.length) Object.assign(casts[0], {ca: c.castAb, dc: 8 + pb + m[c.castAb], atk: pb + m[c.castAb] + pen}); else casts.push({n: "", ca: c.castAb, dc: 8 + pb + m[c.castAb], atk: pb + m[c.castAb] + pen, cantrips: 0, prepared: 0, max: 0, l: L}); }
    for (const q of casts){ q.dc += dce.n; q.atk += sa.n; q.dice = sa.dice; }
    const slots = (c.slots && c.slots.some(x => x) ? c.slots : sl.slots.length ? sl.slots : [0, 0, 0, 0, 0, 0, 0, 0, 0]).map(x => PX.num(x)), first = casts[0];
    const spc = this.spc(c), run = (mk && !body && !shield ? PX.num(mk.d.lv[mk.l - 1].x?.unarmored_movement_bonus) : 0) + ((has("barbarian")?.l || 0) >= 5 && !(body && body.g.ac >= 16 && body.g.dx === 0) ? 10 : 0), se = add(["speed"], !!PX.num(c.speed)), speed = (PX.num(c.speed) || (spc?.sp || 30) + run) + se.n - exh * 5, ini = add(["check", "init"]), sk = n => skills.find(s => s.n === n).v, hp = live.hp == null ? hpMax : Math.min(hpMax, PX.num(live.hp));
    const hds = []; for (const x of xs){ const y = hds.find(z => z.hd === x.hd); if (y) y.n += x.l; else hds.push({hd: x.hd, n: x.l}); } let old = PX.num(live.hd); for (const h of hds){ h.used = Math.min(h.n, PX.num(live.hdu?.[h.hd])); const more = Math.min(h.n - h.used, old); h.used += more; old -= more; }
    // armour, weapons and tools they know: from the classes, or what's typed in
    const pf = [...new Set([...(cls?.pf || []), ...xs.slice(1).flatMap(x => MULTI_PF[x.d?.i] || []), ...((SRD.heroes?.backgrounds || []).find(b => b.n === c.background)?.pf || []).filter(p => p.startsWith("Tool")), ...order.flatMap(o => Object.values(o.know || {})), ...Fx.picks(c).filter(p => p.kind === "skill" && Array.isArray(p.v)).flatMap(p => p.v.filter(n => !SKILLS.some(s => s[0] === n)).map(n => "Tool: " + n))])], know = {armor: c.know?.armor ?? pf.filter(p => /armor|shield/i.test(p)).join(", "), weapons: c.know?.weapons ?? pf.filter(p => !/armor|shield|^tool:|^skill:|kit$/i.test(p)).join(", "), tools: c.know?.tools ?? pf.filter(p => /^tool:|kit$/i.test(p)).map(p => p.replace(/^Tool: /, "")).join(", ")};
    const uses = [...(c.noAuto ? [] : this.autoUses(xs, m, pb).filter(u => !(c.uses || []).some(z => z.n.toLowerCase() === u.n.toLowerCase()))), ...(c.uses || [])].map(u => ({...u, max: PX.num(u.max, 1), used: Math.min(PX.num(u.max, 1), PX.num(live.uses?.[u.n]))}));
    return {L, pb, ab, m, xs, saves, skills, hpMax, hp, temp: PX.num(live.temp), ac, acWhy, attacks, casts, ca: first?.ca || "", dc: first?.dc || 0, atk: first?.atk || 0, slots, pact: sl.pact, pactOnly: sl.pactOnly, speed: Math.max(0, speed), init: m.dex + PX.num(c.initMisc) + (feat(/^alert$/i) ? pb : 0) + pen + ini.n, fx, why, crit, def: Fx.defenses(c, fx), pp: 10 + sk("Perception"), pi: 10 + sk("Insight"), pv: 10 + sk("Investigation"), exh, cls, spc, know, uses, hds, senses: (spc?.tr || []).map(t => t.n).filter(n => /vision/i.test(n)).join(", "),
      cantrips: first?.cantrips || 0, prepared: first?.prepared || 0, line: [c.species, xs.map(x => (x.n || "") + (x.s ? ` (${x.s})` : "") + (xs.length > 1 ? " " + x.l : "")).filter(Boolean).join(" / ")].filter(Boolean).join(" ") + (c.sb ? "" : ` · level ${total}`), ...(c.sb ? Companions.numbers(c, m, fx, pen) : {})};
  },
  castOf(k, s){ if (s?.free && s.ca) return {n: s.src, ca: s.ca, dc: 8 + k.pb + k.m[s.ca] + Fx.sum(k.fx, ["dc"], k.m).n, atk: k.pb + k.m[s.ca] - 2 * k.exh + Fx.sum(k.fx, ["d20", "attack", "attack:spell"], k.m).n}; return k.casts.find(x => s?.k && x.n === s.k) || k.casts.find(x => x.ca === s?.ca) || k.casts[0] || {ca: "", dc: 0, atk: 0, n: ""}; },

  /* ---- hit points */
  // damage eats temporary hit points first; healing stops at the maximum
  hurt(c, n, type){ const k = this.calc(c), [m, soak] = Fx.soak(c, n, type); if (soak){ toast(`${c.name}: ${n} ${type.toLowerCase()}, ${soak}, so ${m}.`, 5000); n = m; } let t = k.temp, h = k.hp, d = n; const eaten = Math.min(t, d); t -= eaten; d -= eaten; h = Math.max(0, h - d);
    if (n > 0 && c.live.conc) toast(`${c.name} is concentrating on ${c.live.conc}: Constitution save, DC ${Math.min(30, Math.max(10, Math.floor(n / 2)))}.`, 7000);
    const ch = {hp: h, temp: t}; if (h === 0 && k.hp > 0 && !c.npc) ch.cond = {...(c.live.cond || {}), Unconscious: 1}; return this.setLive(c.id, ch); },
  /* death saves: three successes and they're back on their feet with 1 hit point (the table's rule), three failures and they're dead */
  dead(c){ return PX.num(c.live?.ds?.[1]) >= 3 && c.live?.hp != null && PX.num(c.live.hp) <= 0; },
  async setDs(c, ds){
    ds = ds.map(x => Math.max(0, Math.min(3, x))); const was = this.dead(c);
    if (ds[0] >= 3 && ds[1] < 3){ await this.heal(c, 1); toast(`Three successes. ${c.name} is back with 1 hit point!`, 6000); return Sheets.say(`💚 ${c.name} is back up with 1 hit point!`); }
    await this.setLive(c.id, {ds}); if (ds[1] >= 3 && !was){ toast(`Three failures. ${c.name} is dead.`, 7000); return Sheets.say(`💀 ${c.name} has died.`); }
  },
  async deathSave(c){ const r = await this.test(c, "Death saving throw", 0, ["save"]); if (!r) return; c = this.get(c.id); if (!c) return; if (r.nat === "crit"){ await this.heal(c, 1); return Sheets.say(`💚 ${c.name} rolled a 20 and is back up with 1 hit point!`); } const x = [...(c.live.ds || [0, 0])]; if (r.nat === "fumble") x[1] += 2; else x[r.total >= 10 ? 0 : 1]++; return this.setDs(c, x); },
  deadTag(c, cls = ""){ return this.dead(c) ? el("span", {class: "deadtag " + cls}, "💀 Dead") : null; },
  heal(c, n){ const k = this.calc(c), ch = {hp: Math.min(k.hpMax, k.hp + n), ds: [0, 0]}; if (k.hp === 0 && n > 0 && c.live.cond?.Unconscious){ ch.cond = {...c.live.cond}; delete ch.cond.Unconscious; } return this.setLive(c.id, ch); },
  // everything back, in every form
  longRest(c){ const cond = {...(c.live.cond || {})}; delete cond.Unconscious; return PX.patch(R(), "cl:" + c.id, {hp: null, fhp: {}, temp: 0, slots: {}, pact: 0, hd: 0, hdu: {}, uses: {}, mods: (c.live.mods || []).filter(x => !x.end), ds: [0, 0], exh: Math.max(0, PX.num(c.live.exh) - 1), conc: "", cond}); },
  // features that come back with a short rest, and one use of those that say so
  shortRest(c){ const k = this.calc(c), uses = {...(c.live.uses || {})}; for (const u of k.uses) if (u.rest === "short") delete uses[u.n]; else if (u.back && uses[u.n]) uses[u.n] = Math.max(0, uses[u.n] - u.back); return this.setLive(c.id, {uses, mods: (c.live.mods || []).filter(x => x.end !== "short"), pact: 0, ...(k.pactOnly ? {slots: {}} : {})}); },

  /* ---- another form of the same character */
  /* Hit points carry over: somebody unhurt stays unhurt, and somebody hurt keeps the number, up to the new
     form's maximum. A form with hit points of its own keeps its own count instead. */
  async changeForm(c, fid, quiet){
    const raw = this.raw(c.id); if (!raw) return; const f = fid && (raw.forms || []).find(x => x.id === fid), k = this.calc(c), base = this.live(c.id); if ((base.form || "") === (f ? f.id : "")) return;
    const ch = {form: f ? f.id : ""}, own = !!f?.ownHp, was = !!c.form?.ownHp;
    if (!own && !was && base.hp != null && k.hp >= k.hpMax) ch.hp = null;
    await PX.patch(R(), "cl:" + c.id, ch); const now = this.get(c.id), n = this.calc(now); if (!own && now.live.hp != null && PX.num(now.live.hp) > n.hpMax) await PX.patch(R(), "cl:" + c.id, {hp: n.hpMax});
    if (!quiet) await Sheets.say(f ? `🔥 ${c.name} becomes ${f.n}!` : `✨ ${c.name} changes back.`);
  },
  asName(c){ return c.form ? `${c.name} as ${c.form.n}` : c.name; },

  toggleCond(c, name, rounds = 1){ const x = {...(c.live.cond || {})}; if (!x[name] && Fx.defenses(c).imm.some(d => d.n.toLowerCase() === name.toLowerCase())) toast(`${c.name} is immune to ${name}. Take it off again if it shouldn't count.`, 6000); if (x[name]) delete x[name]; else x[name] = rounds; return this.setLive(c.id, {cond: x}); },
  /* a d20 roll. kind says what it is, as the targets of an effect: ["check", "skill:Stealth"]. bonus already has every
     number in it; dice (Bless), Advantage and Disadvantage are added here. One of each cancels out, however many there are */
  test(c, label, bonus, kind, e, secret = null){
    const ts = ["d20", ...(Array.isArray(kind) ? kind : [kind])], is = t => ts.includes(t), cond = c.live?.cond || {}, x = Fx.sum(Fx.gather(c), ts), hand = e?.shiftKey ? 1 : e?.ctrlKey || e?.metaKey ? -1 : PX.num(Sheets.adv), up = [...x.adv], down = [...x.dis], atk = is("attack");
    if (!is("save") && cond.Poisoned) down.push("Poisoned"); if (!is("save") && cond.Frightened) down.push("Frightened"); for (const n of ["Blinded", "Prone", "Restrained"]) if (atk && cond[n]) down.push(n); if (is("save:dex") && cond.Restrained) down.push("Restrained"); if (atk && cond.Invisible) up.push("Invisible");
    if (hand > 0) up.push(""); if (hand < 0) down.push(""); const adv = up.length && down.length ? 0 : up.length ? 1 : down.length ? -1 : 0, from = [...new Set((adv > 0 ? up : adv < 0 ? down : []).filter(Boolean))];
    return Dice.roll("1d20" + (bonus ? PX.sign(bonus).replace("−", "-") : "") + x.dice, {label: label + (from.length ? ` (${from.join(", ")})` : ""), adv, who: c.name, secret, critAt: atk ? Math.min(20, ...Fx.gather(c).filter(f => f.t === "crit").map(f => PX.num(f.v, 20))) : 20});
  },
  buffChips(c, edit){ return (c.live.mods || []).map(m => el("button", {class: "cond buff" + (m.on ? "" : " off"), title: Fx.text(m.fx) + (edit ? (m.on ? " · click to pause it" : " · click to switch it on") : ""), disabled: !edit, onclick: () => this.setLive(c.id, {mods: c.live.mods.map(x => x.id === m.id ? {...x, on: x.on ? 0 : 1} : x)})}, (m.on ? "▲ " : "△ ") + m.n, edit ? el("span", {class: "cx", role: "button", "aria-label": "End " + m.n, onclick: e => { e.stopPropagation(); this.setLive(c.id, {mods: c.live.mods.filter(x => x.id !== m.id)}); }}, "×") : null)); },
  portrait(c, cls = ""){ return c.pic ? el("span", {class: "hero-pic " + cls}, PX.pic(c.pic, {alt: ""}, 480)) : el("span", {class: "hero-pic none " + cls}, (c.name || "?").trim().charAt(0).toUpperCase()); },
  hpBar(k){ const p = Math.max(0, Math.min(100, k.hp / k.hpMax * 100)); return el("div", {class: "hpbar" + (p <= 25 ? " low" : p <= 50 ? " half" : "")}, el("i", {style: `width:${p}%`}), k.temp ? el("em", {style: `width:${Math.min(100, k.temp / k.hpMax * 100)}%`}) : null); },
  condChips(c, edit){ const x = c.live.cond || {}, out = Object.entries(x).map(([n, r]) => el("button", {class: "cond", title: edit ? "Click to read it, × to end it" : n, onclick: () => condPopup(n)}, Conds.icon(n) + " " + n + (r > 1 ? ` (${r - 1})` : ""), edit ? el("span", {class: "cx", role: "button", "aria-label": "End " + n, onclick: e => { e.stopPropagation(); this.toggleCond(c, n); }}, "×") : null));
    if (c.live.exh) out.push(el("button", {class: "cond", onclick: () => condPopup("Exhaustion")}, "🥱 Exhaustion " + c.live.exh)); if (c.live.conc) out.push(el("span", {class: "cond conc"}, "🔮 " + c.live.conc, edit ? el("span", {class: "cx", role: "button", onclick: () => this.setLive(c.id, {conc: ""})}, "×") : null)); return out; },
  condPicker(c){ modal("Conditions on " + c.name, b => { const draw = () => { c = this.get(c.id); if (!c) return closeModal(); const on = c.live.cond || {};
      b.replaceChildren(el("div", {class: "cond-grid"}, ...Conds.names().map(n => el("button", {class: "btn", "aria-pressed": !!on[n], onclick: async () => { await this.toggleCond(c, n); draw(); }}, Conds.icon(n) + " " + n)),
          el("button", {class: "btn dashed", onclick: () => Conds.edit(null, async n => { c = this.get(c.id); if (c && n) await this.toggleCond(c, n); if (c) this.condPicker(c); })}, "+ Your own condition")),
        el("div", {class: "setrow"}, el("label", {}, "🥱 Exhaustion (0 to 6)"), el("input", {type: "number", class: "field", min: 0, max: 6, style: "width:80px", value: c.live.exh || 0, onchange: async e => { await this.setLive(c.id, {exh: Math.max(0, Math.min(6, +e.target.value || 0))}); draw(); }})),
        el("div", {class: "setrow"}, el("label", {}, "🔮 Concentrating on"), el("input", {class: "field", style: "flex:1", value: c.live.conc || "", placeholder: "nothing", onchange: e => this.setLive(c.id, {conc: e.target.value.trim()})})), el("p", {class: "note"}, "Everyone at the table sees these on the sheet; the DM screen counts them down.")); }; draw(); }); },
};

