"use strict";
/* The Armory: weapons, armour and things the group makes up themselves.

   wp:<owner>.<id>  {n, k: weapon|armor|thing, pic, d: description, w: weight, fx: what it does while worn or in hand,
     weapon: dm, dt, d2 (two hands), pr: properties, ma: mastery, rg: ranged, r: range, ab: the ability it uses ("" as
       usual), hb and db: bonus to hit and to damage, xd: extra damage [[dice, type]]
     armor: ac, dx: most Dexterity that counts (9 all of it), sh: a shield}
   An id that starts with "x" is a secret: only its owner and the Dungeon Masters are sent it.
   A character's item points at it with wid and carries a copy (hb), so it still works for somebody who can't see
   the original, and after the original is deleted. */
const Armory = (() => {
  const PROPS = ["Finesse", "Light", "Heavy", "Reach", "Thrown", "Two-Handed", "Versatile", "Ammunition", "Loading"], MASTERY = ["Cleave", "Graze", "Nick", "Push", "Sap", "Slow", "Topple", "Vex"], KINDS = {weapon: "Weapon", armor: "Armour", thing: "Anything else"};
  const KEEP = ["n", "k", "pic", "d", "w", "fx", "dm", "dt", "d2", "pr", "ma", "rg", "r", "ab", "hb", "db", "xd", "ac", "dx", "sh"];
  let who = "", kind = "";
  const all = (room = R()) => PX.items(room, "wp").filter(w => w.n).map(w => ({...w, owner: w.id.split(".")[0], secret: w.id.split(".")[1]?.startsWith("x")})).sort((a, b) => a.n.localeCompare(b.n));
  const get = (id, room = R()) => id && PX.get(room, "wp:" + id);
  const copy = w => Object.fromEntries(KEEP.filter(k => w[k] != null && w[k] !== "").map(k => [k, w[k]]));
  // the thing behind a character's item, in the same shape as the free rules' equipment
  function of(i){ if (!i?.wid) return null; const w = get(i.wid) || i.hb; if (!w) return null; return {...w, own: 1, dm: w.dm || "1", dt: w.dt || "", pr: w.pr || [], rg: w.rg ? 1 : 0, ac: PX.num(w.ac, w.sh ? 2 : 10), dx: w.dx == null ? 9 : PX.num(w.dx), sh: w.sh ? 1 : 0}; }
  const item = w => ({n: w.n, q: 1, w: PX.num(w.w), wid: w.id, hb: copy(w)});
  const line = w => w.k === "weapon" ? [[w.dm + (PX.num(w.db) ? PX.sign(PX.num(w.db)) : ""), ...(w.xd || []).map(x => x.join(" "))].join(" + ") + (w.dt ? " " + w.dt.toLowerCase() : ""), PX.num(w.hb) ? PX.sign(PX.num(w.hb)) + " to hit" : "", w.d2 ? `two hands ${w.d2}` : "", w.r ? "range " + w.r : ""].filter(Boolean).join(" · ") : w.k === "armor" ? (w.sh ? `Shield, +${PX.num(w.ac, 2)} armour class` : `Armour class ${PX.num(w.ac, 10)}${w.dx === 0 || w.dx === "0" ? "" : " + Dexterity" + (PX.num(w.dx, 9) < 9 ? ` (up to ${w.dx})` : "")}`) : "";
  const glyph = w => el("span", {class: "wp-glyph " + w.k}, w.k === "weapon" ? w.rg ? "🏹" : "⚔️" : w.k === "armor" ? "🛡️" : "✧");
  const mayEdit = w => PX.isDM() || w.owner === PX.uid();

  function give(w){
    const hs = Hero.all().filter(c => Hero.canEdit(c)); if (!hs.length) return toast("There's no character of yours to give it to yet.", 5000);
    modal("Give " + w.n + " to…", b => b.append(el("div", {class: "menu-col"}, ...hs.map(c => { const has = (c.items || []).some(i => i.wid === w.id); return el("button", {class: "btn", disabled: has, onclick: async () => { await Hero.save(c.id, {items: [...(Hero.get(c.id).items || []), {...item(w), on: 1}]}); closeModal(); toast(`${c.name} has ${w.n}, and it's ${w.k === "weapon" ? "in hand" : "on"}.`, 5000); }}, c.name, has ? " (has it)" : ""); })), PX.isDM() ? null : el("p", {class: "note"}, "The Dungeon Master can give it to anybody.")));
  }
  function info(w, more){
    modal(w.n, b => b.append(w.pic ? el("div", {class: "wp-big"}, PX.pic(w.pic, {alt: ""}, 800)) : "", el("p", {class: "note"}, [KINDS[w.k], line(w), (w.pr || []).join(", "), w.ma ? "Mastery: " + w.ma : "", w.w ? w.w + " lb." : ""].filter(Boolean).join(" · ")), w.d ? PX.rich(w.d, w.n) : "", w.fx?.length ? el("p", {}, el("b", {}, "While it's worn or in hand: "), Fx.text(w.fx) + ".") : "", more || ""));
  }
  /* the workshop. start: what's already filled in; then: called with what was made */
  function edit(w, then){
    const f = JSON.parse(JSON.stringify(w ? {...copy(w)} : {k: "weapon", n: "", dm: "1d8", dt: "Slashing", pr: []})); f.pr ||= []; f.xd ||= []; f.fx ||= []; let secret = !!w?.secret;
    SRD.load("items").then(() => modal(w ? "Change " + w.n : "Make something new", b => {
      const inp = (k, ph, attrs = {}) => el("input", {class: "field", placeholder: ph, "aria-label": attrs.title || ph, value: f[k] ?? "", ...attrs, oninput: e => { f[k] = e.target.value; peek(); }}), num = (k, ph, l) => inp(k, ph, {type: "number", title: l});
      const see = el("div", {class: "wp-peek"}), body = el("div"), good = x => !x || !!Dice.compute(String(x).replace(/\s/g, "").toLowerCase()) || /^\d+$/.test(x);
      const peek = () => see.replaceChildren(f.pic ? PX.pic(f.pic, {alt: ""}, 320) : glyph(f), el("div", {}, el("b", {}, f.n || "No name yet"), el("small", {}, line(f)), el("small", {}, [(f.pr || []).join(", "), f.ma ? "Mastery: " + f.ma : ""].filter(Boolean).join(" · ")), f.fx.length ? el("small", {class: "gold"}, Fx.text(f.fx)) : null));
      const pickOne = (k, xs, first) => el("select", {class: "field", "aria-label": first, onchange: e => { f[k] = e.target.value; peek(); }}, el("option", {value: ""}, first), ...xs.map(x => Array.isArray(x) ? x : [x, x]).map(([v, l]) => el("option", {value: v, selected: String(f[k] ?? "") === String(v)}, l)));
      const two = (...xs) => el("div", {class: "new-row"}, ...xs.map(([l, x]) => el("div", {}, el("label", {class: "lab"}, l), x)));
      const draw = () => { peek(); const types = DAMAGE.map(x => [x, x]), W = f.k === "weapon", A = f.k === "armor";
        body.replaceChildren(el("div", {class: "seg"}, ...Object.entries(KINDS).map(([k, l]) => el("button", {"aria-pressed": f.k === k, onclick: () => { f.k = k; if (k === "armor") f.ac ||= 11; draw(); }}, l))),
          W || A ? el("div", {class: "setrow start wrap"}, el("span", {class: "note"}, "Start from an ordinary one:"), el("select", {class: "field", style: "width:auto", "aria-label": "Start from", onchange: e => { const s = SRD.items.equip.find(x => x.n === e.target.value); if (!s) return; for (const k of ["dm", "dt", "d2", "ma", "rg", "r", "ac", "dx", "sh", "w"]) if (s[k] != null) f[k] = s[k]; else delete f[k]; f.pr = (s.pr || []).filter(p => PROPS.includes(p)); draw(); }}, el("option", {value: ""}, "Choose…"), ...SRD.items.equip.filter(x => x.k === f.k).map(x => el("option", {}, x.n)))) : null,
          two(["Name", inp("n", W ? "Comet's Edge" : A ? "Starplate" : "Ring of the Tides", {maxlength: 60})], ["Weight in pounds", num("w", "3", "Weight")]),
          el("div", {class: "setrow start"}, el("button", {class: "btn small", onclick: () => { const keep = $("#overlay").firstChild, after = S.onModalClose; PX.pickPicture("A picture for it", id => { f.pic = id; draw(); }); S.onModalClose = () => { $("#overlay").replaceChildren(keep); S.onModalClose = after; }; }}, icon("image"), f.pic ? "Another picture" : "A picture"), f.pic ? el("button", {class: "btn small", onclick: () => { f.pic = ""; draw(); }}, "Take the picture off") : null),
          ...(W ? [two(["Damage", inp("dm", "1d8")], ["Kind of damage", pickOne("dt", types, "None")], ["With two hands (if it can)", inp("d2", "1d10")]),
            two(["Bonus to hit", num("hb", "0", "Bonus to hit")], ["Bonus to damage", num("db", "0", "Bonus to damage")], ["Uses", pickOne("ab", ABILITIES, "The usual ability")]),
            two(["Close up or from afar", el("select", {class: "field", "aria-label": "Melee or ranged", onchange: e => { f.rg = +e.target.value; peek(); }}, el("option", {value: 0}, "Melee"), el("option", {value: 1, selected: !!+f.rg}, "Ranged"))], ["Range, for throwing or shooting", inp("r", "20/60")], ["Mastery", pickOne("ma", MASTERY, "None")]),
            el("label", {class: "lab"}, "Properties"), el("div", {class: "chips"}, ...PROPS.map(p => el("button", {class: "chip", "aria-pressed": f.pr.includes(p), onclick: () => { f.pr = f.pr.includes(p) ? f.pr.filter(x => x !== p) : [...f.pr, p]; draw(); }}, p))),
            el("label", {class: "lab"}, "Extra damage on every hit"), ...f.xd.map((x, i) => el("div", {class: "setrow start"}, el("input", {class: "field", style: "width:90px", value: x[0], placeholder: "1d6", "aria-label": "Extra damage dice", oninput: e => { x[0] = e.target.value; peek(); }}), el("select", {class: "field", style: "width:auto", "aria-label": "Kind of extra damage", onchange: e => { x[1] = e.target.value; peek(); }}, ...DAMAGE.map(d => el("option", {selected: x[1] === d}, d))), el("button", {class: "btn icon", "aria-label": "Remove", onclick: () => { f.xd.splice(i, 1); draw(); }}, icon("trash")))), el("button", {class: "btn small", onclick: () => { f.xd.push(["1d6", "Fire"]); draw(); }}, "+ Extra damage")] : []),
          ...(A ? [two(["Armour or shield", el("select", {class: "field", "aria-label": "Armour or shield", onchange: e => { f.sh = +e.target.value; f.ac = f.sh ? 2 : 11; draw(); }}, el("option", {value: 0}, "Armour"), el("option", {value: 1, selected: !!+f.sh}, "A shield"))], [+f.sh ? "It adds" : "Armour class", num("ac", "11", "Armour class")], ...(+f.sh ? [] : [["Dexterity that counts", el("select", {class: "field", "aria-label": "Dexterity that counts", onchange: e => { f.dx = +e.target.value; peek(); }}, ...[[9, "All of it (light)"], [2, "Up to 2 (medium)"], [0, "None (heavy)"]].map(([v, l]) => el("option", {value: v, selected: PX.num(f.dx, 9) === v}, l)))]]))] : []),
          el("label", {class: "lab"}, "While it's worn or in hand, it also changes"), Kit.fxEditor(f.fx, x => { f.fx = x; peek(); }),
          el("label", {class: "lab"}, "What it looks like, its story, its powers"), (() => { const t = el("textarea", {class: "field", rows: 4, placeholder: "Dice like 2d6 can be clicked to roll.", oninput: e => { f.d = e.target.value; }}); t.value = f.d || ""; return t; })(),
          PX.isDM() && !w ? el("label", {class: "chk"}, el("input", {type: "checkbox", checked: secret, onchange: e => { secret = e.target.checked; }}), "Keep it secret until I give it to somebody") : null); };
      draw(); b.append(see, body, el("div", {class: "setrow end"}, el("button", {class: "btn primary", onclick: async () => {
        f.n = (f.n || "").trim(); if (!f.n) return toast("Give it a name first."); if (f.k === "weapon"){ const bad = [f.dm, f.d2, ...f.xd.map(x => x[0])].find(x => !good(x)); if (bad) return toast(`“${bad}” isn't dice. Write it like 1d8 or 2d6.`, 6000); f.xd = f.xd.filter(x => x[0]); }
        for (const k of ["hb", "db", "w", "ac"]) if (f[k] === "" || f[k] == null) delete f[k]; else f[k] = k === "w" ? parseFloat(f[k]) || 0 : PX.num(f[k]); const id = w?.id || PX.uid() + "." + (secret ? "x" : "") + randHex(6); await Sync.put(R(), "wp:" + id, copy(f)); closeModal(); toast("Saved."); if (then) then({...copy(f), id}); }}, "Save")));
    }, {wide: true}), e => toast(e.message));
  }
  PX.tab({id: "armory", name: "Armory", icon: "shield", prefixes: ["wp", "cs", "u"], key: () => who + kind, render(v, room){
    const xs = all(room), owners = [...new Set(xs.map(w => w.owner))], list = xs.filter(w => (!who || w.owner === who) && (!kind || w.k === kind)), hs = Hero.all(room);
    v.replaceChildren(PX.head("armory", "Armory", el("button", {class: "btn primary", onclick: () => edit(null, w => give(w))}, icon("plus"), "Make something")), el("div", {class: "px-scroll", "data-scroll": "a"},
      xs.length ? el("div", {class: "chips"}, ...[["", "Everything"], ["weapon", "Weapons"], ["armor", "Armour"], ["thing", "Other things"]].map(([k, l]) => el("button", {class: "chip", "aria-pressed": kind === k, onclick: () => { kind = k; PX.redraw("armory"); }}, l)), ...(owners.length > 1 ? owners.map(o => el("button", {class: "chip", "aria-pressed": who === o, onclick: () => { who = who === o ? "" : o; PX.redraw("armory"); }}, o === PX.uid() ? "Made by me" : "By " + PX.personName(o, room))) : [])) : null,
      list.length ? el("div", {class: "wp-grid"}, ...list.map(w => { const holds = hs.filter(c => (c.items || []).some(i => i.wid === w.id)); return el("article", {class: "wp-card orn orn-b"}, el("button", {class: "wp-art", "aria-label": "About " + w.n, onclick: () => info(w)}, w.pic ? PX.pic(w.pic, {alt: ""}, 480) : glyph(w)), el("div", {class: "wp-in"}, el("h3", {}, w.n, w.secret ? " 🔒" : ""), el("small", {}, line(w)), w.fx?.length ? el("small", {class: "gold"}, Fx.text(w.fx)) : null, holds.length ? el("small", {}, "With " + holds.map(c => c.name).join(", ")) : null,
        el("div", {class: "setrow start wrap"}, el("button", {class: "btn small", onclick: () => give(w)}, "Give to…"), mayEdit(w) ? el("button", {class: "btn small", onclick: () => edit(w)}, "Change") : null, mayEdit(w) ? el("button", {class: "btn icon", "aria-label": "Delete " + w.n, title: "Delete", onclick: async () => { if (await ask(`Delete ${w.n} from the Armory? Characters who have it keep theirs.`, "Delete")) PX.del(R(), "wp:" + w.id); }}, icon("trash")) : null))); }))
        : PX.empty(xs.length ? "Nothing like that here." : "Weapons, armour and wonders your group makes up live here. Choose the dice, the damage, the bonuses and a picture, then give it to a character: it shows up under their attacks by itself.", el("button", {class: "btn primary", onclick: () => edit(null, w => give(w))}, "Make the first one")))); }});
  return {all, get, of, item, edit, give, info, line, mayEdit};
})();
