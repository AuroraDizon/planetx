"use strict";
/* Companions: a wolf, a hired sword, a prisoner who fights along. Each is a character record like any other
   (cs:<who controls it>.<id>, with npc and comp set), so hit points, conditions, buffs, tokens and the turn
   order work the way they do for heroes. "sb" is its stat block, which stands in for classes and scores.
   Who controls it is whose record it is; the Dungeon Master can hand it to somebody else at any time. */
const Companions = {
  all(room = R()){ return Hero.all(room).filter(c => c.comp); },
  isDM(uid, room = R()){ return uid === PX.uid() ? !!Server.isMod() : /admin|dm/.test((room.members || []).find(m => m.id === uid)?.role || ""); },
  who(c, room = R()){ return c.owner === PX.uid() ? "you control it" : "controlled by " + PX.personName(c.owner, room); },
  // the parts of a character that follow from a stat block
  fields(s){
    const sb = JSON.parse(JSON.stringify(s)); for (const k of ["id", "own", "i", "mod", "by", "pic", "d"]) delete sb[k]; const d = Bestiary.defs(s);
    return {sb, ab: Object.fromEntries(ABILITIES.map(([a], i) => [a, PX.num(s.ab?.[i], 10)])), ac: String(PX.num(s.ac, 10)), hpMax: Math.max(1, PX.num(s.hp, 1)), speed: PX.num(s.sp, 30), pb: s.pb || 2, species: s.t || "", dfs: ["res", "imm", "vul"].flatMap(k => d[k].map(n => ({k, n: n[0].toUpperCase() + n.slice(1)})))};
  },
  // for Hero.calc: what the stat block says instead of what a class would give
  numbers(c, m, fx, pen){
    const b = c.sb, sum = ts => Fx.sum(fx, ["d20", ...ts], m).n + pen, per = PX.num(String(b.se || "").match(/passive perception (\d+)/i)?.[1], 10 + m.wis);
    return {saves: Object.fromEntries(ABILITIES.map(([a]) => [a, (b.sv?.[a] ?? m[a]) + sum(["save", "save:" + a])])), skills: SKILLS.map(([n, a]) => ({n, a, p: b.sk?.[n] != null ? 1 : 0, v: (b.sk?.[n] ?? m[a]) + sum(["check", "skill:" + n]), dice: "", adv: [], dis: []})), pp: per, line: [b.s, b.t].filter(Boolean).join(" ") || "Companion"};
  },
  async make(s, {name, pic, owner = PX.uid(), hp = null, cond} = {}){
    const id = owner + "." + randHex(6), room = R(); if (pic) await PX.publish(pic);
    await Sync.put(room, "cs:" + id, {v: 2, name: name || s.n, pic: pic || "", npc: true, comp: 1, ...this.fields(s)}); await Sync.put(room, "cl:" + id, {hp, ...(cond ? {cond} : {})}); return id;
  },
  people(room = R()){ const all = [...PX.people(room).values()]; if (!all.some(p => p.id === PX.uid())) all.push({id: PX.uid(), name: Me.name}); return all; },
  // a row of names to pick from: who controls it?
  choose(on, pick, room = R()){ return el("div", {class: "chips"}, ...this.people(room).map(p => el("button", {class: "chip", "aria-pressed": p.id === on, onclick: () => pick(p.id)}, p.name, this.isDM(p.id, room) ? " (Dungeon Master)" : ""))); },
  // the Dungeon Master hands somebody over, in the middle of a fight if need be
  control(c, then){
    modal("Who controls " + c.name + "?", b => b.append(el("p", {class: "note"}, "They move it on the map, roll for it and keep track of its hit points. Its turn comes up as theirs. You can take it back at any time."), this.choose(c.owner, async id => { closeModal(); if (id === c.owner) return; if (!c.comp) await Hero.save(c.id, {comp: 1, npc: true}); const nid = await Hero.move(Hero.get(c.id), id); toast(`${PX.personName(id)} ${id === PX.uid() ? "(you) " : ""}controls ${c.name} now.`, 5000); then?.(nid); })));
  },
  // a creature from the encounter: it becomes a companion, with the hit points and conditions it has now
  fromFight(e){
    const room = R(), m = (e.ref && Bestiary.find(e.ref, room)) || {n: e.n, s: "Medium", t: "", ac: e.ac, hp: e.max, sp: "30 ft.", ab: [10, 10, 10, 10, 10, 10], ax: []};
    modal("Who controls " + e.n + "?", b => b.append(el("p", {class: "note"}, "It joins the party as a companion: whoever you pick moves it, rolls for it and keeps its hit points. The players can then see its stat block. You can take it back at any time."), this.choose("", async id => { closeModal();
      const nid = await this.make({...m, ac: e.ac, hp: e.max}, {name: e.n, pic: Bestiary.pic(m, room), owner: id, hp: e.hp, cond: e.cond}); await DM.become(e.id, nid); toast(`${PX.personName(id)} controls ${e.n} now.`, 5000); })));
  },
  start(){
    SRD.load("monsters").then(() => modal("New companion", b => {
      const dm = PX.isDM(), all = (dm ? Bestiary.all() : SRD.monsters); let q = "", kind = "beast", sel = null, pic = "", owner = PX.uid(); const name = el("input", {class: "field", placeholder: "What is it called?", maxlength: 60}), list = el("div", {class: "comp-list"}), pv = el("span");
      const draw = () => { const xs = all.filter(m => (!kind || String(m.t).toLowerCase().includes(kind)) && (!q || m.n.toLowerCase().includes(q))); list.replaceChildren(...xs.slice(0, 80).map(m => el("button", {class: "mon-row", "aria-pressed": sel === m, onclick: () => { sel = m; if (!name.value.trim() || name.dataset.auto){ name.value = m.n; name.dataset.auto = "1"; } draw(); }}, el("span", {class: "mon-glyph sm"}, Bestiary.glyph(m.t)), el("span", {}, el("b", {}, m.n), el("small", {}, `${m.s} ${m.t} · AC ${m.ac} · ${m.hp} HP`)), el("em", {}, "CR " + crText(m.cr)))), xs.length ? "" : el("p", {class: "note"}, "Nothing matches."));
        pv.replaceChildren(pic ? PX.pic(pic, {class: "ab-prev"}, 320) : ""); }; name.oninput = () => { delete name.dataset.auto; };
      const finish = async s => { const n = name.value.trim() || s.n; closeModal(); const id = await this.make(s, {name: n, pic: pic || (dm && s.i ? Bestiary.pic(s) : ""), owner}); Sheets.open(id); toast(`${n} travels with the party now. Put it on a map with ♟ on the whiteboard.`, 6000); };
      b.append(el("p", {class: "note"}, "An animal, a familiar, a hired sword: somebody who travels along and fights beside the heroes."), el("div", {class: "setrow start"}, el("input", {class: "field", style: "flex:1", placeholder: "Search creatures", "aria-label": "Search creatures", oninput: e => { q = e.target.value.toLowerCase(); draw(); }}), el("select", {class: "field", style: "width:auto", "aria-label": "Kind", onchange: e => { kind = e.target.value; draw(); }}, ...[["beast", "Animals"], ["humanoid", "People"], ["", "Everything"]].map(([v, l]) => el("option", {value: v}, l)))), list,
        el("label", {class: "lab"}, "Name"), name, el("div", {class: "setrow start"}, el("button", {class: "btn small", onclick: () => PX.pickImages(async ([f]) => { try { toast("Adding the picture…"); pic = (await PX.upload(f)).id; draw(); } catch (e){ toast(e.message, 5000); } }, false)}, icon("image"), "Picture"), pv));
      if (dm){ const row = el("div"), dr = () => row.replaceChildren(this.choose(owner, id => { owner = id; dr(); })); dr(); b.append(el("label", {class: "lab"}, "Who controls it"), row); }
      b.append(el("div", {class: "setrow"}, el("button", {class: "btn", onclick: () => Monsters.edit({n: name.value.trim(), s: "Medium", t: "humanoid", al: "", ac: 12, hp: 15, sp: "30 ft.", ab: [12, 12, 12, 10, 10, 10], se: "", la: "", tr: [], ax: [{n: "Shortsword", d: "", hit: 3, dmg: [["1d6+1", "Piercing"]]}]}, s => { name.value = s.n; finish(s); })}, "Write my own numbers…"), el("button", {class: "btn primary", onclick: () => sel ? finish(sel) : toast("Pick a creature from the list first, or write your own numbers.")}, "Bring it along"))); draw(); }, {wide: true}), e => toast(e.message));
  },
  /* its page in the Character sheets tab */
  sheet(v, room, c, back){
    const k = Hero.calc(c), can = Hero.canEdit(c), id = c.id, dm = PX.isDM(), live = ch => Hero.setLive(id, ch);
    v.replaceChildren(PX.head("sheets", c.name, el("button", {class: "btn icon", title: "All characters", "aria-label": "All characters", onclick: back}, icon("users"))), el("div", {class: "px-scroll comp", "data-scroll": "c" + id},
      el("div", {class: "comp-top"}, el("button", {class: "comp-pic", title: can ? "Change the picture" : "", onclick: () => can ? PX.pickPicture("Picture of " + c.name, f => Hero.save(id, {pic: f})) : c.pic && PX.look(c.pic, c.name)}, Hero.portrait(c, "big")),
        el("div", {class: "comp-in"}, el("p", {}, `${k.line} · companion, ${this.who(c, room)}`), el("div", {class: "comp-hp"}, Hero.hpBar(k), el("b", {}, `${k.hp}/${k.hpMax}`), k.temp ? el("em", {}, `+${k.temp} temporary`) : null, can ? DM.hpBox("k" + id, (n, t) => n > 0 ? Hero.hurt(c, n, t) : Hero.heal(c, -n), true) : null),
          el("div", {class: "dm-nums"}, ...[["AC", k.ac], ["Speed", k.speed], ["Perc.", k.pp]].map(([l, x]) => el("span", {}, el("small", {}, l), x)), el("button", {title: "Roll initiative", disabled: !can, onclick: async e => { const r = await Hero.test(c, "Initiative", k.init, ["check", "init"], e); if (r) DMini.offer(c, r.total); }}, el("small", {}, "Init"), PX.sign(k.init))),
          el("div", {class: "conds"}, ...Hero.condChips(c, can), can ? el("button", {class: "cond add", onclick: () => Hero.condPicker(c)}, "+ Condition") : null, ...Hero.buffChips(c, can), can ? el("button", {class: "cond add", onclick: () => Kit.buff(c)}, "+ Buff") : null),
          can ? el("div", {class: "setrow start wrap"}, el("button", {class: "btn small", onclick: () => ask(`${c.name} gets all its hit points back and what was put on it ends.`, "Long rest", "Not yet", "Long rest").then(ok => ok && Hero.longRest(Hero.get(id)))}, "🌙 Long rest"), el("button", {class: "btn small", onclick: async () => { const n = await askText("Name", c.name); if (n) Hero.save(id, {name: n}); }}, icon("pen"), "Name"), el("button", {class: "btn small", onclick: () => Monsters.edit({...c.sb, n: c.sb.n || c.name}, s => Hero.save(id, this.fields(s)))}, "± Its numbers and attacks"),
            dm ? el("button", {class: "btn small", onclick: () => this.control(c, nid => Sheets.open(nid))}, "🎮 Who controls it") : null, el("button", {class: "btn small danger", onclick: async () => { if (!await ask(`${c.name} leaves the party for good?`, "Remove")) return; await PX.del(room, "cs:" + id); await PX.del(room, "cl:" + id); back(); }}, "Remove")) : null)),
      Bestiary.block({...c.sb, n: c.name, ac: k.ac, hp: k.hpMax}, {pic: false, hero: can ? c : null}), el("label", {class: "lab"}, "Notes"), can ? PX.area("cn" + id, c.notes, x => Hero.save(id, {notes: x}), {rows: 4, placeholder: "Where it came from, what it likes, which tricks it knows"}) : PX.rich(c.notes || "")));
  },
};
