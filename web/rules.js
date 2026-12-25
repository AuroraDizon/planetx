"use strict";
/* What changes a character's numbers, and the choices that come with a class, a species or a feat.

   An effect is {t: what it changes, v: how much}. v is a number, dice ("1d4", "-1d4") or "@wis" (that ability's
   modifier, at least 1). {t, a: 1} gives Advantage on it, {t, a: -1} Disadvantage. The targets:
     ab:<a>  a score (max: the highest it can reach this way) · abset:<a>  the score is at least this
     d20 every d20 roll · attack, attack:melee, attack:ranged, attack:spell · damage, damage:melee, damage:ranged
     save, save:<a> · check, skill:<name>, init · ac, acbase, speed, hp, dc · crit  the lowest roll that's a critical hit
     prof:<skill>, exp:<skill>, sprof:<a>  · res, imm, vul, cimm, ward with d: what against

   They come from feats (FEATS below, or written by the player: f.fx), the class and species, things worn
   (item fx), the group's own conditions (cc: fx) and buffs somebody switched on (cl: mods, [{id, n, on, fx, end}]).
   Numbers typed in by hand only get what's temporary: whoever typed them already counted the rest.

   A choice is {key, l: what to choose, kind, n: how many}. What was chosen for a feat is kept with the feat (pk);
   for a class or species in the character's "picks". A feat taken through a choice says which one in "by". */
const DAMAGE = ["Acid", "Bludgeoning", "Cold", "Fire", "Force", "Lightning", "Necrotic", "Piercing", "Poison", "Psychic", "Radiant", "Slashing", "Thunder"];
const DEF_KINDS = {res: "Resistances", imm: "Immunities", vul: "Weaknesses", ward: "Also"};
const Fx = {
  AB: Object.fromEntries(ABILITIES),
  TARGETS: [
    ["Rolls", [["d20", "Every d20 roll"], ["attack", "Attack rolls"], ["attack:melee", "Melee attack rolls"], ["attack:ranged", "Ranged attack rolls"], ["attack:spell", "Spell attack rolls"], ["check", "Ability checks and skills"], ["save", "Saving throws"], ["init", "Initiative"]]],
    ["Damage", [["damage", "Damage with weapons"], ["damage:melee", "Melee damage"], ["damage:ranged", "Ranged damage"], ["crit", "Critical hit from a roll of…"]]],
    ["Numbers", [["ac", "Armour Class"], ["acbase", "Armour Class is at least … + Dexterity"], ["hp", "Maximum hit points"], ["speed", "Speed"], ["dc", "Spell save DC"]]],
    ["Scores", ABILITIES.map(([a, n]) => ["ab:" + a, n])], ["Scores that become a number", ABILITIES.map(([a, n]) => ["abset:" + a, n + " becomes at least"])],
    ["One saving throw", ABILITIES.map(([a, n]) => ["save:" + a, n + " saves"])], ["One skill", SKILLS.map(([n]) => ["skill:" + n, n])],
    ["Learn", [...SKILLS.map(([n]) => ["prof:" + n, "Proficient in " + n]), ...SKILLS.map(([n]) => ["exp:" + n, "Expertise in " + n]), ...ABILITIES.map(([a, n]) => ["sprof:" + a, n + " saves: proficient"])]],
    ["Defenses", [["res", "Resistance to…"], ["imm", "Immunity to…"], ["vul", "Weakness to…"], ["ward", "Something else"]]]],
  rolls: t => /^(d20|attack|check|save|init|skill)/.test(t), learns: t => /^(prof|exp|sprof):/.test(t), defs: t => t in DEF_KINDS || t === "cimm",
  name(t){ for (const [, xs] of this.TARGETS) for (const [k, l] of xs) if (k === t) return l; return t; },
  // "+1d4 attack rolls, Advantage on Dexterity saves"
  text(fx){ return (fx || []).map(f => f.a ? `${f.a > 0 ? "Advantage" : "Disadvantage"} on ${this.name(f.t).toLowerCase()}` : this.defs(f.t) ? `${{res: "resists", imm: "immune to", cimm: "immune to", vul: "weak to", ward: ""}[f.t]} ${f.d}`.trim() : this.learns(f.t) ? this.name(f.t) : f.t === "crit" ? `critical hits from ${f.v}` : f.t.startsWith("abset") ? `${this.name(f.t)} ${f.v}` : f.t === "acbase" ? `Armour Class at least ${f.v} + Dexterity` : `${this.val(f.v)} ${this.name(f.t).toLowerCase()}`).join(", "); },
  val(v){ return /^@/.test(v) ? "+" + this.AB[v.slice(1)] + " modifier" : /d/.test(v) ? (/^[-−+]/.test(v) ? v : "+" + v) : PX.sign(PX.num(v)); },

  /* ---- feats of the free rules */
  FEATS: (() => {
    const all = ABILITIES.map(x => x[0]), boon = [{k: "ab", kind: "ab", n: 1, from: all, max: 30, l: "Raise one score by 1"}];
    return {
      Skilled: {picks: [{k: "skills", kind: "skill", n: 3, tools: 1, l: "Three skills or tools to learn"}]},
      Grappler: {need: "Level 4, and Strength or Dexterity 13", picks: [{k: "ab", kind: "ab", n: 1, from: ["str", "dex"], max: 20, l: "Raise Strength or Dexterity by 1"}], fx: [{t: "ward", d: "Advantage on attack rolls against somebody they've grappled"}]},
      "Ability Score Improvement": {need: "Level 4", picks: [{k: "ab", kind: "ab", n: 2, twice: 1, from: all, max: 20, l: "Two points: both on one score, or one on each of two"}]},
      "Magic Initiate": {picks: [{k: "list", kind: "opt", n: 1, l: "Whose spells", opts: [["Cleric", "Healing and holy light"], ["Druid", "Nature and weather"], ["Wizard", "Study and tricks"]].map(([n, d]) => ({n, d}))}, {k: "ca", kind: "opt", n: 1, l: "Cast them with", opts: [["Intelligence", "int"], ["Wisdom", "wis"], ["Charisma", "cha"]].map(([n, v]) => ({n, v}))}, {k: "can", kind: "spell", n: 2, sl: 0, list: "list", l: "Two cantrips"}, {k: "sp", kind: "spell", n: 1, sl: 1, list: "list", l: "One level 1 spell, free once a day"}]},
      Archery: {fx: [{t: "attack:ranged", v: 2}]}, Defense: {fx: [{t: "ac", v: 1, worn: 1}]},
      "Great Weapon Fighting": {shows: "Two-handed weapons count damage dice of 1 and 2 as 3, by themselves."}, "Savage Attacker": {shows: "Weapon attacks have a “Savage” button: both damage rolls at once, and the better one counts."},
      "Two-Weapon Fighting": {}, "Two Weapon Fighting": {}, Alert: {shows: "Their proficiency bonus is in the initiative."},
      ...Object.fromEntries(["Combat Prowess", "Dimensional Travel", "Fate", "Irresistible Offense", "Spell Recall"].map(n => ["Boon of " + n, {need: "Level 19", picks: boon}])),
      "Boon of the Night Spirit": {need: "Level 19", picks: boon, fx: [{t: "ward", d: "In dim light or darkness: resistance to everything but Psychic and Radiant"}]}, "Boon of Truesight": {need: "Level 19", picks: boon, fx: [{t: "ward", d: "Truesight, 60 feet"}]},
    };
  })(),
  TYPES: {origin: "Origin feats", general: "General feats", "fighting-style": "Fighting styles", "epic-boon": "Epic boons"},
  feat(n){ return this.FEATS[n] || {}; },
  srdFeat(n){ return (SRD.heroes?.feats || []).find(f => f.n.toLowerCase() === String(n).trim().toLowerCase()); },

  /* ---- what a class or species asks for, and gives without asking */
  META: ["Careful Spell", "Distant Spell", "Empowered Spell", "Extended Spell", "Heightened Spell", "Quickened Spell", "Seeking Spell", "Subtle Spell", "Transmuted Spell", "Twinned Spell"],
  INVOKE: ["Agonizing Blast", "Armor of Shadows", "Ascendant Step", "Devil's Sight", "Devouring Blade", "Eldritch Mind", "Eldritch Smite", "Eldritch Spear", "Fiendish Vigor", "Gaze of Two Minds", "Gift of the Depths", "Gift of the Protectors", "Investment of the Chain Master", "Lessons of the First Ones", "Lifedrinker", "Mask of Many Faces", "Master of Myriad Forms", "Misty Visions", "One with Shadows", "Otherworldly Leap", "Pact of the Blade", "Pact of the Chain", "Pact of the Tome", "Repelling Blast", "Thirsting Blade", "Visions of Distant Realms", "Whispers of the Grave", "Witch Sight"],
  classPicks(x){
    const d = x.d, out = [], i = d?.i; if (!d) return out; const has = l => x.l >= l, add = (l, f, spec) => has(l) && out.push({key: `${i}:${l}:${f}`, lv: l, where: `${d.n} ${l}`, n: 1, f, ...spec}), sub = n => x.sub?.n === n, xs = d.lv[x.l - 1]?.x || {};
    if (i === "rogue"){ add(1, "Expertise", {kind: "exp", n: 2, l: "Two skills to be an expert in"}); add(6, "Expertise", {kind: "exp", n: 2, l: "Two more skills to be an expert in"}); }
    if (i === "bard"){ add(2, "Expertise", {kind: "exp", n: 2, l: "Two skills to be an expert in"}); if (sub("College of Lore")) add(3, "Bonus Proficiencies", {kind: "skill", n: 3, l: "Three skills to learn"}); add(9, "Expertise", {kind: "exp", n: 2, l: "Two more skills to be an expert in"}); }
    if (i === "ranger"){ add(2, "Deft Explorer", {kind: "exp", n: 1, l: "A skill to be an expert in"}); add(2, "Fighting Style", {kind: "feat", types: ["fighting-style"], l: "A fighting style"}); if (sub("Hunter")){ add(3, "Hunter's Prey", {kind: "opt", l: "How they hunt", opts: [{n: "Colossus Slayer"}, {n: "Horde Breaker"}]}); add(7, "Defensive Tactics", {kind: "opt", l: "How they defend themselves", opts: [{n: "Escape the Horde"}, {n: "Multiattack Defense"}]}); } add(9, "Expertise", {kind: "exp", n: 2, l: "Two skills to be an expert in"}); }
    if (i === "wizard") add(2, "Scholar", {kind: "exp", n: 1, from: ["Arcana", "History", "Investigation", "Medicine", "Nature", "Religion"], l: "A field of study to be an expert in"});
    if (i === "barbarian") add(3, "Primal Knowledge", {kind: "skill", n: 1, from: d.sk[1], l: "One more skill"});
    if (i === "fighter" || i === "paladin") add(i === "fighter" ? 1 : 2, "Fighting Style", {kind: "feat", types: ["fighting-style"], l: "A fighting style"}); if (sub("Champion")) add(7, "Additional Fighting Style", {kind: "feat", types: ["fighting-style"], l: "Another fighting style"});
    if (i === "cleric"){ add(1, "Divine Order", {kind: "opt", l: "Their sacred role", opts: [{n: "Protector", d: "Heavy armor and martial weapons", know: {armor: "Heavy armor", weapons: "Martial Weapons"}}, {n: "Thaumaturge", d: "One more cantrip, better at Arcana and Religion", cantrip: 1, fx: [{t: "skill:Arcana", v: "@wis"}, {t: "skill:Religion", v: "@wis"}]}]}); add(7, "Blessed Strikes", {kind: "opt", l: "How their faith strikes", opts: [{n: "Divine Strike", d: "Weapon hits deal more, once a turn"}, {n: "Potent Spellcasting", d: "Cantrips deal more"}]}); }
    if (i === "druid"){ add(1, "Primal Order", {kind: "opt", l: "Their sacred role", opts: [{n: "Magician", d: "One more cantrip, better at Arcana and Nature", cantrip: 1, fx: [{t: "skill:Arcana", v: "@wis"}, {t: "skill:Nature", v: "@wis"}]}, {n: "Warden", d: "Medium armor and martial weapons", know: {armor: "Medium Armor", weapons: "Martial Weapons"}}]}); add(7, "Elemental Fury", {kind: "opt", l: "How the elements strike", opts: [{n: "Potent Spellcasting", d: "Cantrips deal more"}, {n: "Primal Strike", d: "Weapon and beast hits deal more, once a turn"}]}); }
    if (i === "sorcerer") for (const l of [2, 10, 17]) add(l, "Metamagic", {kind: "name", n: 2, names: this.META, l: "Two ways to bend a spell"});
    if (i === "warlock" && xs.eldritch_invocations) out.push({key: "warlock:1:Invocations", lv: 1, where: "Warlock", f: "Eldritch Invocations", kind: "name", n: xs.eldritch_invocations, names: this.INVOKE, l: "Eldritch Invocations"});
    if (xs.weapon_mastery || ["paladin", "ranger", "rogue"].includes(i)) out.push({key: i + ":1:Weapon Mastery", lv: 1, where: `${d.n} 1`, f: "Weapon Mastery", kind: "weapon", n: xs.weapon_mastery || 2, l: "Weapons they've mastered"});
    for (let l = 4; l <= x.l; l++) if (Hero.gained(d, l).some(f => f.n === "Ability Score Improvement")) add(l, "Ability Score Improvement", {kind: "feat", types: ["general", "origin"], l: "Raise their scores, or take a feat"});
    add(19, "Epic Boon", {kind: "feat", types: ["epic-boon", "general", "origin"], l: "An epic boon"}); return out;
  },
  speciesPicks(c){
    const s = Hero.spc(c), out = []; if (!s) return out; const add = (f, spec) => out.push({key: "species:" + f, lv: 1, where: s.n, n: 1, f, ...spec});
    if (s.sub?.length) out.push({key: "kin", lv: 1, where: s.n, n: 1, kind: "kin", l: s.sub[0].n.split(":")[0], f: s.sub[0].n.split(":")[0], opts: s.sub.map(x => ({n: x.n, show: x.n.split(": ")[1] || x.n, d: x.tr.map(t => t.n.split(": ").pop() + (t.l > 1 ? ` (level ${t.l})` : "")).join(", ")}))});
    if (s.n === "Human"){ add("Skillful", {kind: "skill", n: 1, l: "One skill to learn"}); add("Versatile", {kind: "feat", types: ["origin"], l: "An origin feat"}); }
    if (s.n === "Elf") add("Keen Senses", {kind: "skill", n: 1, from: ["Insight", "Perception", "Survival"], l: "What their keen senses are for"});
    if (["Elf", "Gnome", "Tiefling"].includes(s.n)) add("Spellcasting", {kind: "opt", l: "Cast their inborn spells with", opts: [["Intelligence", "int"], ["Wisdom", "wis"], ["Charisma", "cha"]].map(([n, v]) => ({n, v}))});
    return out;
  },
  /* every choice this character has, with what was chosen. soft: it may well have been counted by hand already */
  picks(c){
    const out = [], old = this.brought(c), P = c.picks || {};
    for (const p of this.speciesPicks(c)){ const v = p.kind === "kin" ? (c.kin ? [c.kin] : []) : p.kind === "feat" ? this.taken(c, p.key) : P[p.key]; out.push({...p, v, soft: !(c.v >= 2) && p.kind !== "kin", drop: old}); }
    for (const x of Hero.classes(c)) for (const p of this.classPicks(x)){ const fresh = !!c.tr && p.lv > (c.tr[x.d.i] ?? 0), v = p.kind === "feat" ? this.taken(c, p.key) : P[p.key]; out.push({...p, v: v?.length ? v : P[p.key] || v, soft: !(c.v >= 2) && !fresh, drop: old && !fresh}); }
    (c.feats || []).forEach((f, i) => { for (const p of this.feat(f.n).picks || []) out.push({...p, key: `feat:${i}:${p.k}`, at: i, lv: 0, where: f.n, f: f.n, v: f.pk?.[p.k], need: p.list ? f.pk?.[p.list]?.[0] : "", soft: !!f.g, drop: old && !!f.g}); });
    return out.map(p => ({...p, done: p.v === "done" || (p.v?.length || 0) >= p.n}));
  },
  // came from D&D Beyond: everything was chosen there and is in the numbers
  brought: c => !!c.ddb || (c.feats || []).some(f => f.g && f.g !== "Their own actions"),
  taken: (c, key) => (c.feats || []).filter(f => f.by === key).map(f => f.n),
  // what to save when a choice changes
  choose(c, p, v){
    if (p.kind === "kin") return {kin: v === "done" ? c.kin : v[0] || ""}; if (p.at != null) return {feats: c.feats.map((f, i) => i === p.at ? {...f, pk: {...(f.pk || {}), [p.k]: v, ...(p.k === "list" ? {can: [], sp: []} : {})}} : f)};
    return {picks: {...(c.picks || {}), [p.key]: v}};
  },
  takeFeat(c, n, by, d){ const f = this.srdFeat(n), keep = (c.feats || []).filter(x => !by || x.by !== by); return {feats: [...keep, {n: f?.n || n, d: f?.d || d || "", ...(by ? {by} : {})}], ...(by && c.picks?.[by] ? {picks: Object.fromEntries(Object.entries(c.picks).filter(([k]) => k !== by))} : {})}; },

  AUTO: {
    barbarian: [[2, "Danger Sense", [{t: "save:dex", a: 1, unless: "Incapacitated"}]], [7, "Feral Instinct", [{t: "init", a: 1}]], [20, "Primal Champion", [{t: "ab:str", v: 4, max: 25}, {t: "ab:con", v: 4, max: 25}]]],
    monk: [[14, "Disciplined Survivor", ABILITIES.map(([a]) => ({t: "sprof:" + a}))], [20, "Body and Mind", [{t: "ab:dex", v: 4, max: 25}, {t: "ab:wis", v: 4, max: 25}]]],
    rogue: [[15, "Slippery Mind", [{t: "sprof:wis"}, {t: "sprof:cha"}]]], paladin: [[6, "Aura of Protection", [{t: "save", v: "@cha"}]], [10, "Aura of Courage", [{t: "cimm", d: "Frightened"}]]]},
  AUTOSUB: {
    Champion: [[3, "Improved Critical", [{t: "crit", v: 19}]], [3, "Remarkable Athlete", [{t: "init", a: 1}, {t: "skill:Athletics", a: 1}]], [15, "Superior Critical", [{t: "crit", v: 18}]]],
    "Oath of Devotion": [[7, "Aura of Devotion", [{t: "cimm", d: "Charmed"}]]], "Circle of the Land": [[10, "Nature's Ward", [{t: "cimm", d: "Poisoned"}]]]},
  SPECIES: {
    Dwarf: [["Dwarven Resilience", [{t: "res", d: "Poison"}, {t: "ward", d: "Advantage on saves against being Poisoned"}]]], Elf: [["Fey Ancestry", [{t: "ward", d: "Advantage on saves against being Charmed"}]], ["Trance", [{t: "ward", d: "Magic can't put them to sleep"}]]],
    Gnome: [["Gnomish Cunning", ["int", "wis", "cha"].map(a => ({t: "save:" + a, a: 1}))]], Halfling: [["Brave", [{t: "ward", d: "Advantage on saves against being Frightened"}]]], Goliath: [["Powerful Build", [{t: "ward", d: "Advantage on checks to get out of a grapple"}]]]},
  /* everything in force, as a flat list of effects that know where they're from */
  gather(c, room = R()){
    const out = [], put = (src, fx, more = {}) => { for (const f of fx || []) if (f?.t) out.push({...f, src, ...more}); }, live = c.live || {}, cond = live.cond || {};
    const xs = Hero.classes(c), L = xs.reduce((t, x) => t + x.l, 0);
    for (const x of xs){ if (!x.d) continue; for (const [l, n, fx] of [...(this.AUTO[x.d.i] || []), ...(x.sub && this.AUTOSUB[x.sub.n] || [])]) if (x.l >= l && !(n === "Aura of Protection" && PX.num(c.saveMisc)) && !(/^(Primal Champion|Body and Mind)$/.test(n) && !(c.v >= 2) && !(c.tr && c.tr[x.d.i] < 20))) put(n, fx.filter(f => !f.unless || !cond[f.unless])); }
    const s = Hero.spc(c); if (s){ for (const [n, fx] of this.SPECIES[s.n] || []) put(n, fx); for (const t of (s.sub || []).find(k => k.n === c.kin)?.tr || []){ const m = t.n.match(/^Damage Resistance: (\w+)/); if (m && t.l <= L) put(s.n, [{t: "res", d: m[1]}]); if (/Movement Speed Increase/.test(t.n)) put(t.n.split(": ")[0], [{t: "speed", v: 5}]); } }
    for (const p of this.picks(c)){ if (!Array.isArray(p.v)) continue; if (p.kind === "ab") put(p.f, p.v.map(a => ({t: "ab:" + a, v: 1, max: p.max})));
      if (p.kind === "skill") put(p.f, p.v.filter(n => SKILLS.some(x => x[0] === n)).map(n => ({t: "prof:" + n}))); if (p.kind === "exp") put(p.f, p.v.map(n => ({t: "exp:" + n}))); if (p.kind === "opt") for (const n of p.v) put(n, p.opts.find(o => o.n === n)?.fx); }
    for (const f of c.feats || []){ put(f.n, this.feat(f.n).fx); put(f.n, f.fx); }
    for (const i of c.items || []) if (i.on) put(i.n, Armory.of(i)?.fx || i.fx);
    for (const [t, v] of Object.entries(c.adj || {})) if (PX.num(v)) put("Set by hand", [{t, v: PX.num(v)}]);
    for (const m of live.mods || []) if (m.on) put(m.n, m.fx, {temp: 1}); for (const n of Object.keys(cond)) put(n, Conds.find(n, room)?.fx, {temp: 1});
    return out;
  },
  // add up some targets: {n: the numbers, dice: "+1d4", adv, dis, why: [[source, text]]}
  sum(list, ts, m = {}, only = () => true){
    const o = {n: 0, dice: "", adv: [], dis: [], why: []}; for (const f of list) if (ts.includes(f.t) && only(f)){
      if (f.a > 0) o.adv.push(f.src); else if (f.a < 0) o.dis.push(f.src); else if (/^@/.test(f.v)){ const v = Math.max(1, m[f.v.slice(1)] || 0); o.n += v; o.why.push([f.src, PX.sign(v)]); } else if (/d/.test(f.v)){ const v = String(f.v).replace("−", "-").replace(/\s/g, "").replace(/^(?![+-])/, "+"); if (Dice.compute("0" + v) || Dice.compute(v.replace(/^\+/, ""))) { o.dice += v; o.why.push([f.src, v]); } } else if (PX.num(f.v)){ o.n += PX.num(f.v); o.why.push([f.src, PX.sign(PX.num(f.v))]); } }
    return o;
  },
  // spells that come from a species or a feat, on top of the ones they chose
  spells(c){
    const out = [], L = Hero.classes(c).reduce((t, x) => t + x.l, 0), s = Hero.spc(c), ab = {Intelligence: "int", Wisdom: "wis", Charisma: "cha"}, add = (n, ca, src, once) => { if (SRD.spell(n) && !out.some(x => x.n === n)) out.push({n, ca, src, free: 1, once}); };
    if (s){ const ca = ab[c.picks?.["species:Spellcasting"]?.[0]] || ""; for (const t of (s.sub || []).find(k => k.n === c.kin)?.tr || []) if (t.l <= L){ add(t.n, ca, s.n, t.l > 1); if (/Forest Gnome$/.test(t.n)) add("Speak with Animals", ca, s.n, 1); if (/Rock Gnome$|Cantrip Versatility/.test(t.n)) add("Prestidigitation", ca, s.n); } if (s.n === "Tiefling") add("Thaumaturgy", ca, s.n); }
    for (const f of c.feats || []) if (f.n === "Magic Initiate" && f.pk) for (const n of [...(Array.isArray(f.pk.can) ? f.pk.can : []), ...(Array.isArray(f.pk.sp) ? f.pk.sp : [])]) add(n, ab[f.pk.ca?.[0]] || "", f.n, SRD.spell(n)?.l > 0);
    return out;
  },
  /* what's in the way of harm: {res: [{n, src}], imm, vul, ward}; conditions they can't get are in imm too */
  defenses(c, list = this.gather(c)){ const out = {res: [], imm: [], vul: [], ward: []}, add = (k, n, src, own) => { n = String(n || "").trim(); if (n && !out[k].some(x => x.n.toLowerCase() === n.toLowerCase())) out[k].push({n, src, own}); };
    for (const d of c.dfs || []) if (out[d.k]) add(d.k, d.n, d.note || "", d); for (const f of list) if (this.defs(f.t)) add(f.t === "cimm" ? "imm" : f.t, f.d, f.src); return out; },
  /* harm of one kind, after what they resist: [how much, why] */
  soak(c, n, type){ const d = this.defenses(c); return this.soaked(n, type, k => d[k].map(x => x.n)); },
  // names: gives the list of what they resist (res), are immune (imm) or weak to (vul)
  soaked(n, type, names){ if (!type) return [n, ""]; const has = k => names(k).some(x => new RegExp(`\\b(${type}|all damage|everything)\\b`, "i").test(x)); if (has("imm")) return [0, "immune"]; let v = n; const r = has("res"), w = has("vul"); if (r) v = Math.floor(v / 2); if (w) v *= 2; return [v, r && w ? "" : r ? "resisted" : w ? "weak to it" : ""]; },

  /* ---- buffs people switch on and off */
  PRESETS: [
    ["Bless", [{t: "attack", v: "1d4"}, {t: "save", v: "1d4"}]], ["Bane", [{t: "attack", v: "-1d4"}, {t: "save", v: "-1d4"}]], ["Guidance", [{t: "check", v: "1d4"}]], ["Shield", [{t: "ac", v: 5}]], ["Shield of Faith", [{t: "ac", v: 2}]], ["Mage Armor", [{t: "acbase", v: 13}]], ["Haste", [{t: "ac", v: 2}, {t: "save:dex", a: 1}, {t: "speed", v: 30}]], ["Slow", [{t: "ac", v: -2}, {t: "save:dex", v: -2}]],
    ["Aid", [{t: "hp", v: 5}]], ["Longstrider", [{t: "speed", v: 10}]], ["Enlarge", [{t: "save:str", a: 1}, {t: "damage", v: "1d4"}]], ["Reduce", [{t: "save:str", a: -1}, {t: "damage", v: "-1d4"}]], ["Stoneskin", ["Bludgeoning", "Piercing", "Slashing"].map(d => ({t: "res", d}))], ["Half cover", [{t: "ac", v: 2}, {t: "save:dex", v: 2}]], ["Three-quarters cover", [{t: "ac", v: 5}, {t: "save:dex", v: 5}]]],
  rage(c){ const b = Hero.classes(c).find(x => x.d?.i === "barbarian"); return b && ["Rage", [{t: "damage:melee", v: b.d.lv[b.l - 1].x?.rage_damage_bonus || 2}, {t: "save:str", a: 1}, {t: "skill:Athletics", a: 1}, ...["Bludgeoning", "Piercing", "Slashing"].map(d => ({t: "res", d}))]]; },
};
