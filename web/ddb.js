"use strict";
/* Bringing a character over from D&D Beyond, from the PDF its own "Export to PDF" makes. The file is read
   here on the device and nothing is asked of D&D Beyond's site, so no account or password is involved.

   That PDF has a named form field for everything on the sheet (the fields sit on the pages as annotations;
   there's no form dictionary). It leaves out some custom attacks, so a print of the character's web page
   can be added: its text is read by where it stands on the page. The words in features and spells come from
   the person's own books, so they're kept only with that character. */
const DDB = (() => {
  const norm = s => String(s || "").toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim(), key = s => norm(s).replace(/[^a-z0-9]/g, ""), int = s => { const m = String(s ?? "").replace("−", "-").match(/-?\d+/); return m ? +m[0] : null; };
  const title = s => s.toLowerCase().replace(/(^|[\s(])([a-z])/g, (_, a, b) => a + b.toUpperCase());
  const dice = s => { const m = String(s || "").match(/^\s*(\d*d\d+(?:\s*[+−-]\s*\d+)?|\d+)\s*(.*)$/i); return m ? [m[1].replace(/\s/g, "").replace("−", "-"), m[2].trim()] : [String(s || "").trim(), ""]; };

  /* ---------------------------------------------------------------- reading the file */
  async function read(file){
    const pdfjs = await import("/vendor/pdf.min.mjs"); pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs"; let pdf;
    try { pdf = await pdfjs.getDocument({data: new Uint8Array(await file.arrayBuffer())}).promise; } catch { throw new Error(`“${file.name}” isn't a PDF that can be opened.`); }
    try {
      const fields = [], text = []; for (let n = 1; n <= Math.min(40, pdf.numPages); n++){ const page = await pdf.getPage(n);
        for (const a of await page.getAnnotations()) if (a.fieldName) fields.push({n: a.fieldName.trim(), v: String(Array.isArray(a.fieldValue) ? a.fieldValue.join(", ") : a.fieldValue ?? "").replace(/\r\n?/g, "\n").trim(), page: n});
        if (!fields.some(f => f.v) && n < 3) text.push(...(await page.getTextContent()).items.filter(i => i.str.trim()).map(i => ({s: i.str, x: i.transform[4], y: i.transform[5] - n * 1e5, h: i.height, w: i.width}))); }
      if (fields.some(f => f.n === "CharacterName" && f.v)) return {kind: "export", fields};
      const all = text.map(t => t.s).join(" "); if (/PASSIVE PERCEPTION/i.test(all) && /SAVING THROWS/i.test(all) && /ARMOR/.test(all)) return {kind: "print", text};
      throw new Error(`“${file.name}” isn't a character from D&D Beyond that can be read. Use the file from Manage, Export to PDF.`);
    } finally { pdf.destroy(); }
  }

  /* ---------------------------------------------------------------- the export */
  // text that runs on from one box into the next
  const flow = xs => xs.reduce((t, x) => !t ? x : t + (/^(\*|\||===|•)/.test(x) || /[.!:)]$/.test(t) && /^[A-Z]/.test(x) ? "\n" : " ") + x, "");
  function entries(text){
    const out = []; let g = "", cur = null;
    for (const raw of text.split("\n")){ const line = raw.trim(); let m; if (!line) continue;
      if (m = line.match(/^=+\s*(.+?)\s*=+$/)){ g = title(m[1]); cur = null; } else if (m = line.match(/^\*\s*(.+?)(?:\s*•\s*(.*))?$/)){ cur = {g, n: m[1].trim(), src: (m[2] || "").trim(), d: [], picks: [], limits: []}; out.push(cur); }
      else if (!cur) continue; else if (m = line.match(/^\|\s*(.+)$/)){ const x = m[1].replace(/\s*•\s*$/, ""), u = x.match(/^(\d+)\s*\/\s*(Long|Short) Rest/i); if (u) cur.limits.push([+u[1], u[2].toLowerCase()]); else if (!/(\bNo Action|\d (Bonus )?Action|\d Reaction|Special|\d Minutes?|\d Hours?)$/i.test(x)){ cur.picks.push(x.replace(/\s*•.*$/, "")); cur.d.push("**" + x.replace(/\s*•.*$/, "") + "**"); } }
      else cur.d.push(line.replace(/^•\s*/, "• ")); }
    return out;
  }
  function acts(text){ // a name on its own line, what it does indented under it
    const out = []; let act = "action", cur = null; for (const raw of text.split("\n")){ const line = raw.trim(); let m; if (!line) continue; if (m = line.match(/^=+\s*(.+?)\s*=+$/)){ act = /bonus/i.test(m[1]) ? "bonus" : /reaction/i.test(m[1]) ? "reaction" : /^actions/i.test(m[1]) ? "action" : "other"; cur = null; } else if (/^\s{2,}/.test(raw) && cur) cur.d.push(line); else { cur = {n: line, act, d: []}; out.push(cur); } } return out;
  }
  function fromExport(fields){
    const f = {}; for (const x of fields) if (x.v && f[x.n] === undefined) f[x.n] = x.v; const by = {}; for (const [k, v] of Object.entries(f)) by[key(k)] ??= v; const g = (...ks) => { for (const k of ks) if (by[key(k)]) return by[key(k)]; return ""; };
    const c = {name: f.CharacterName, species: g("RACE", "SPECIES"), background: g("BACKGROUND"), ab: {}, saves: {}, skills: {}, attacks: [], items: [], spells: [], feats: [], coins: {}, uses: []}, see = {saves: {}, skills: {}}, notes = [];
    const cls = g("CLASS  LEVEL").split("/").map(x => x.trim().match(/^(.*?)\s*(\d+)$/)).filter(Boolean).map(m => ({n: m[1].trim(), s: "", l: +m[2]})); if (!cls.length) cls.push({n: g("CLASS  LEVEL"), s: "", l: 1});
    for (const [a, name] of ABILITIES){ const x = g(a), y = g(a + "mod"), score = [x, y].find(z => z && !/^[+−-]/.test(z)); c.ab[a] = int(score) ?? 10; if (g(a + "Prof")) c.saves[a] = 1; see.saves[a] = int(g("ST " + name)); }
    for (const [n] of SKILLS){ const ks = [n, n.split(" ")[0]], p = g(...ks.map(k => k + "Prof")); if (p) c.skills[n] = /^e/i.test(p) ? 2 : 1; see.skills[n] = int(g(...ks)); }
    Object.assign(see, {hp: int(g("MaxHP")), hpNow: int(g("CurrentHP")), temp: int(g("TempHP")), ac: int(g("AC")), init: int(g("Init", "Initiative")), pb: int(g("ProfBonus")), speed: int(g("Speed")), dc: int(g("spellSaveDC0")), atk: int(g("spellAtkBonus0")), ca: norm(g("spellCastingAbility0")).slice(0, 3)});
    for (const x of ["PP", "GP", "EP", "SP", "CP"]) c.coins[x.toLowerCase()] = int(f[x]) || 0;
    // what they know, languages last
    const know = {}; let part = ""; for (const line of g("ProficienciesLang").split("\n")){ const m = line.match(/^=+\s*(.+?)\s*=+/); if (m) part = m[1].toLowerCase(); else if (line.trim() && part) know[part] = (know[part] ? know[part] + ", " : "") + line.trim(); }
    c.know = {armor: know.armor || "", weapons: know.weapons || "", tools: know.tools || ""}; c.langs = Object.entries(know).filter(([k]) => !["armor", "weapons", "tools"].includes(k)).map(([, v]) => v).join("\n");
    // attacks
    for (let i = 1; i <= 12; i++){ const n = g(i === 1 ? "Wpn Name" : "Wpn Name " + i); if (!n) continue; const [dmg, type] = dice(g(`Wpn${i} Damage`)), hit = g(`Wpn${i} AtkBonus`); c.attacks.push({n, hit: /^[+−-]?\d+$/.test(hit) ? hit.replace("−", "-") : "", dmg: dmg === "--" ? "" : dmg, type: type.replace(/^--$/, ""), range: "", note: [/^[+−-]?\d+$|^--$/.test(hit) ? "" : hit, g("Wpn Notes " + i)].filter(Boolean).join(", ")}); }
    // things carried: names, numbers and weights are paired by page, because extra pages use the same field names again
    for (const [a, b, w] of [["Eq Name", "Eq Qty", "Eq Weight"], ["Attuned Name", "Attuned Qty", "Attuned Weight"]]) for (const x of fields) if (x.v && x.n.startsWith(a)){ const i = x.n.slice(a.length), at = k => fields.find(y => y.page === x.page && y.n === k + i)?.v; if (c.items.some(z => z.n === x.v && a.startsWith("Att"))) continue; c.items.push({n: x.v, q: int(at(b)) ?? 1, w: parseFloat(at(w)) || 0, ...(a.startsWith("Att") ? {note: "Attuned"} : {})}); }
    // words
    const flat = ks => ks.map(([k, l]) => g(k) ? (l ? l + ": " : "") + g(k) : "").filter(Boolean).join("\n"); c.persona = flat([["PersonalityTraits", "Traits"], ["Ideals", "Ideals"], ["Bonds", "Bonds"], ["Flaws", "Flaws"]]); c.story = g("Backstory"); c.allies = g("AlliesOrganizations").replace(/=+\s*(.+?)\s*=+/g, "$1:").replace(/\n\s*\n/g, "\n");
    c.looks = flat([["ALIGNMENT", "Alignment"], ["FAITH", "Faith"], ["GENDER", "Gender"], ["AGE", "Age"], ["SIZE", "Size"], ["HEIGHT", "Height"], ["WEIGHT", "Weight"], ["EYES", "Eyes"], ["SKIN", "Skin"], ["HAIR", "Hair"], ["CharacterAppearance", ""], ["Appearance", ""]]); c.notes = flat([["AdditionalNotes1", ""], ["AdditionalNotes2", ""]]); c.defs = g("Defenses", "Resistances");
    // features, in page order
    const series = (re) => fields.map((x, i) => ({...x, i, m: x.n.match(re)})).filter(x => x.m && x.v).sort((a, b) => a.page - b.page || +a.m[1] - +b.m[1]).map(x => x.v);
    see.feats = entries(flow(series(/^FeaturesTraits(\d+)$/))); see.acts = acts(flow(series(/^Actions(\d+)$/)));
    // spells: they follow the heading of their level in the file
    let lv = 0; const slots = Array(9).fill(0); fields.forEach((x, i) => { let m;
      if (!x.v) return; if (/^spellHeader\d+$/.test(x.n)) lv = /cantrip/i.test(x.v) ? 0 : int(x.v) || lv; else if (/^spellSlotHeader\d+$/.test(x.n) && (m = x.v.match(/(\d+)\s*Slots?/i)) && !/pact/i.test(x.v) && lv) slots[lv - 1] = +m[1];
      else if (m = x.n.match(/^spellName(\d+)$/)){ const at = k => fields.find(y => y.page === x.page && y.n === k + m[1])?.v || ""; c.spells.push({raw: x.v, l: lv, from: at("spellSource"), sv: at("spellSaveHit"), t: at("spellCastingTime"), r: at("spellRange"), co: at("spellComponents"), du: at("spellDuration"), pg: at("spellPage"), nt: at("spellNotes"), on: at("spellPrepared")}); } });
    see.slots = slots; return {c, cls, see, notes};
  }

  /* ---------------------------------------------------------------- a print of the web page (the Actions tab) */
  function fromPrint(text){
    const find = (re, ok = () => 1) => text.find(t => re.test(t.s.trim()) && ok(t)), rowOf = (t, tol = 6) => text.filter(o => Math.abs(o.y - t.y) <= tol).sort((a, b) => a.x - b.x), join = xs => xs.sort((a, b) => a.x - b.x).reduce((s, o, i) => s + (i && o.x - (xs[i - 1].x + xs[i - 1].w) > 1.5 ? " " : "") + o.s, "").replace(/\s+/g, " ").trim();
    const number = xs => { const s = xs.map(o => o.s.trim()).join("").replace("−", "-"); return /^[+-]?\d+$/.test(s) ? +s : null; }, c = {ab: {}, saves: {}, skills: {}, attacks: [], items: [], spells: [], feats: [], coins: {}, uses: [], know: {}}, see = {saves: {}, skills: {}, feats: [], acts: [], slots: null};
    const lvl = find(/^Level \d+$/), who = lvl && text.filter(t => Math.abs(t.x - lvl.x) < 4 && t.y > lvl.y && t.y < lvl.y + 70).sort((a, b) => a.y - b.y); if (!who || who.length < 2) throw new Error("That print of the page doesn't show the character's name and classes.");
    c.name = who[who.length - 1].s.trim(); const m = who[0].s.trim(); const parts = m.split("/").map(x => x.trim().match(/^(.*?)\s*(\d+)$/)).filter(Boolean), known = (SRD.heroes?.classes || []).map(d => d.n).concat("Artificer", "Blood Hunter"), firstC = parts.length && known.find(n => parts[0][1].endsWith(n)); const cls = parts.map((p, i) => ({n: i ? p[1].trim() : firstC || p[1].split(" ").pop(), s: "", l: +p[2]})); if (!cls.length) cls.push({n: "", s: "", l: int(lvl.s) || 1}); c.species = parts.length ? parts[0][1].slice(0, parts[0][1].length - cls[0].n.length).trim() : "";
    for (const [a, name] of ABILITIES){ const h = find(new RegExp("^" + name + "$", "i"), t => t.s === t.s.toUpperCase()), near = h && text.filter(t => Math.abs(t.x + t.w / 2 - h.x - h.w / 2) < 32 && t.y < h.y - 5 && t.y > h.y - 85 && /^\d+$/.test(t.s.trim())).sort((x, y) => x.y - y.y); if (near?.length) c.ab[a] = +near[0].s; }
    see.pb = number(text.filter(t => { const h = find(/^PROFICIENCY$/); return h && t.y < h.y - 5 && t.y > h.y - 50 && t.x > h.x - 5 && t.x < h.x + h.w && /[+\d]/.test(t.s); }).sort((a, b) => a.x - b.x)) || profFor(cls.reduce((t, x) => t + x.l, 0));
    const st = find(/^SAVING THROWS$/), sk = find(/^SKILL$/); for (const [a] of ABILITIES){ const h = st && find(new RegExp("^" + a + "$", "i"), t => t.y > st.y && t.x < (sk?.x || 1e9) - 60); const v = h && number(rowOf(h).filter(t => t.x > h.x + h.w && t.x < h.x + h.w + 60 && /[+−\-\d]/.test(t.s))); if (v != null){ see.saves[a] = v; if (v - abMod(c.ab[a]) >= see.pb) c.saves[a] = 1; } }
    for (const [n, a] of SKILLS){ const h = find(new RegExp("^" + n + "$", "i")), v = h && number(rowOf(h).filter(t => t.x > h.x + h.w && t.x < h.x + 190 && /^[+−-]?\d*$/.test(t.s.trim()))); if (v != null){ see.skills[n] = v; const x = (v - abMod(c.ab[a])) / see.pb; if (x >= 2) c.skills[n] = 2; else if (x >= 1) c.skills[n] = 1; } }
    const under = (re, size = 20) => { const h = find(re), xs = h && text.filter(t => t !== h && Math.abs(t.x + t.w / 2 - h.x - h.w / 2) < 24 && t.y < h.y - 3 && t.y > h.y - 60 && t.h >= size && /^[+−-]?\d+$/.test(t.s.trim())).sort((a, b) => b.y - a.y); return xs?.length ? +xs[0].s : null; }; see.hp = under(/^MAX$/); see.hpNow = under(/^CURRENT$/); see.ac = under(/^ARMOR$/); see.speed = under(/^WALKING$/); const ini = find(/^INITIATIVE$/), iv = ini && text.filter(t => t.y < ini.y - 10 && t.y > ini.y - 60 && Math.abs(t.x - ini.x - ini.w / 2) < 32 && /^[+−-]?\d*$/.test(t.s.trim())).sort((a, b) => a.x - b.x); see.init = iv?.length ? number(iv) : null;
    // armour, weapons, tools, languages: headings in the left column
    const lh = {armor: /^ARMOR$/, weapons: /^WEAPONS$/, tools: /^TOOLS$/, langs: /^LANGUAGES$/}, left = Object.entries(lh).map(([k, re]) => [k, find(re, t => t.x < (sk?.x || 0) - 60 && t.y < (st?.y || 0))]).filter(x => x[1]), end = find(/^PROFICIENCIES & TRAINING$/); left.forEach(([k, h], i) => { const lo = left[i + 1]?.[1].y ?? (end?.y || h.y - 200), s = join2(text.filter(t => t.y < h.y - 3 && t.y > lo + 3 && Math.abs(t.x - h.x) < 5)); if (k === "langs") c.langs = s; else c.know[k] = s; });
    function join2(xs){ return xs.sort((a, b) => b.y - a.y || a.x - b.x).map(t => t.s.trim()).join(" "); }
    /* the attack table: each number belongs to the nearest name above or below it */
    const H = {n: find(/^ATTACK$/, t => find(/^HIT \/ DC$/) && Math.abs(t.y - find(/^HIT \/ DC$/).y) < 4), r: find(/^RANGE$/), h: find(/^HIT \/ DC$/), d: find(/^DAMAGE$/, t => find(/^HIT \/ DC$/) && Math.abs(t.y - find(/^HIT \/ DC$/).y) < 4), o: find(/^NOTES$/, t => find(/^HIT \/ DC$/) && Math.abs(t.y - find(/^HIT \/ DC$/).y) < 4)}, stop = find(/^Actions in Combat$/);
    if (H.n && H.r && H.h && H.d){ const xs = text.filter(t => t.y < H.n.y - 4 && t.y > (stop?.y ?? H.n.y - 2000) + 6 && t.x >= H.n.x - 4), names = [], big = Math.max(...xs.filter(t => t.x < H.r.x - 5).map(t => t.h), 0); for (const t of xs.filter(t => t.x < H.r.x - 5 && t.h > big * .85)){ const same = names.find(n => Math.abs(n.y - t.y) < 3); if (same) same.xs.push(t); else names.push({y: t.y, xs: [t]}); }
      const mine = n => xs.filter(t => names.reduce((b, z) => Math.abs(z.y - t.y) < Math.abs(b.y - t.y) ? z : b, names[0]) === n), col = (ys, a, b) => ys.filter(t => t.x >= a.x - 8 && t.x < (b ? b.x - 8 : 1e9)), lines = ys => [...new Set(ys.map(t => Math.round(t.y / 4)))].sort((a, b) => b - a).map(y => join(ys.filter(t => Math.round(t.y / 4) === y))).join(" ");
      for (const n of names){ const ys = mine(n), hit = number(col(ys, H.h, H.d).sort((a, b) => a.x - b.x)), ds = col(ys, H.d, H.o).filter(t => /^\d/.test(t.s.trim())).sort((a, b) => b.y - a.y).map(t => t.s.trim().replace(/\s/g, "")); c.attacks.push({n: join(n.xs), hit: hit == null ? "" : PX.sign(hit).replace("−", "-"), dmg: ds[0] || "", ...(ds[1] ? {dmg2: ds[1]} : {}), type: "", range: lines(col(ys, H.r, H.h)), note: H.o ? lines(col(ys, H.o)) : ""}); } }
    // their own actions, under the list of things everyone can do
    if (stop){ const xs = text.filter(t => t.y < stop.y - 3 && t.x >= stop.x - 3 && t.y > stop.y - 5000), rows = []; for (const t of xs.sort((a, b) => b.y - a.y)){ const r = rows[rows.length - 1]; if (r && Math.abs(r.y - t.y) < 4) r.xs.push(t); else rows.push({y: t.y, xs: [t]}); } let cur = null, last = stop.y;
      for (const r of rows){ const line = join(r.xs), x = Math.min(...r.xs.map(t => t.x)); if (last - r.y > stop.h * 2.1 && Math.abs(x - stop.x) < 4){ cur = {n: line, act: "action", d: []}; see.acts.push(cur); } else if (cur) cur.d.push(line); last = r.y; } }
    return {c, cls, see, notes: []};
  }

  /* ---------------------------------------------------------------- putting it together */
  function build(ex, pr){
    const src = ex || pr, {c, see} = src, cls = src.cls, came = [], check = [], lost = [], A = s => s.replace(/[’`]/g, "'"), H = SRD.heroes;
    if (ex && pr && key(ex.c.name) !== key(pr.c.name)) throw new Error(`Those two files are about different characters: ${ex.c.name} and ${pr.c.name}.`);
    const T = {"1A": "Action", "1BA": "Bonus Action", "1R": "Reaction", "1m": "1 minute", "10m": "10 minutes", "1h": "1 hour"};
    // subclasses are listed as a choice under "<class> Subclass"
    for (const x of cls){ const e = see.feats.find(f => key(f.n) === key(x.n + " Subclass") || key(f.n) === key(x.n) + "archetype"); x.s = e?.picks[0] || ""; x.n = H.classes.find(d => key(d.n) === key(x.n))?.n || x.n; if (!x.s && x.l >= 3) lost.push(`The ${x.n} subclass: the file doesn't name it. Set it in Classes and levels.`); }
    /* features. The ones in the free rules are already on the sheet, so only the choices made are kept; all others come with their text */
    const dc = cls.map(x => Hero.srdClass(x.n)).filter(Boolean), sp = H.species.find(s => key(s.n) === key(c.species)), known = new Set([...dc.flatMap(d => [...Hero.classFeats(d), ...d.su.filter(s => cls.some(x => key(x.s) === key(s.n))).flatMap(s => s.ft)]), ...(sp ? sp.tr : [])].map(f => key(f.n))), dull = /^(core .* traits|hit points|proficiencies|.* subclass|.*ability score (increase|improvement)s?|creature type|size|speed|age|languages?)$/i, text = f => f.d.join("\n");
    const feats = [], add = f => { if (!feats.some(x => key(x.n) === key(f.n) && x.d === f.d)) feats.push(f); };
    for (const f of see.feats){ const isFeat = /feat/i.test(f.g) && !/feature/i.test(f.g); if (dull.test(f.n) && (!isFeat || /ability score/i.test(f.n))) continue; const base = known.has(key(f.n));
      for (const [max, r] of f.limits) if (max > 0 && !c.uses.some(u => key(u.n) === key(f.n))) c.uses.push({n: A(f.n), max, rest: r}); if (base && !isFeat){ if (f.picks.length) add({n: A(f.n) + ": chosen", d: f.picks.join("\n"), g: f.g}); continue; } add({n: A(f.n), d: text(f), src: f.src, g: isFeat ? "Feats" : f.g}); }
    const names = () => new Set([...known, ...feats.map(f => key(f.n)), ...see.feats.map(f => key(f.n))]), custom = (xs, where) => { const have = names(); for (const a of xs){ const head = key(a.n.split(/[:(]/)[0]); if (/^standard actions?$|^actions in combat$/i.test(a.n) || have.has(key(a.n)) || head && have.has(head) || !a.d.length) { const f = feats.find(z => key(z.n) === key(a.n)); if (f && !f.act) f.act = a.act; continue; } add({n: A(a.n), d: a.d.join("\n"), act: a.act, g: "Their own actions", ...(where ? {src: where} : {})}); } };
    custom(see.acts); if (ex && pr){ const masteries = new Set(see.feats.flatMap(f => f.picks.map(key))); custom(pr.see.acts.filter(a => !masteries.has(key(a.n)) && !masteries.has(key(a.n.replace(/^(.*?) \((.*?)\)$/, "$2 ($1)"))))); }
    if (ex && pr){ for (const a of pr.c.attacks){ const o = c.attacks.find(x => key(x.n) === key(a.n)); if (o){ o.range ||= a.range; if (a.dmg2) o.dmg2 = a.dmg2; } else { c.attacks.push(a); came.push(`${a.n} (attack, from the page print)`); } } }
    c.feats = feats;
    // spells: the rules text for the ones in the free rules, the facts from the file for the others
    const spells = [], anyP = c.spells.some(s => /^p/i.test(s.on) && s.l), other = [];
    for (const s of c.spells){ const ri = /\[R\]/i.test(s.raw), n = A(s.raw.replace(/\s*\[[^\]]*\]\s*/g, " ").trim()), d = (SRD.spells || []).find(x => key(x.n) === key(n)), k = cls.find(x => key(x.n) === key(s.from))?.n; if (spells.some(x => key(x.n) === key(d ? d.n : n))) continue;
      const o = d ? {n: d.n} : {n, l: s.l, t: T[s.t] || s.t, r: s.r, co: s.co, du: s.du, ...(/^concentration/i.test(s.du) ? {cn: 1} : {}), ...(/^[A-Z]{3} \d+/.test(s.sv) ? {sv: s.sv.slice(0, 3) + " save, DC " + int(s.sv)} : /^[+−-]\d/.test(s.sv) ? {sv: s.sv + " to hit"} : {}), ...(ri ? {ri: 1} : {}), desc: ""}; if (k) o.k = k; else if (s.from) o.src = A(s.from); if (!d && s.pg) o.src = [o.src, s.pg].filter(Boolean).join(", "); if (anyP && s.l && /^o/i.test(s.on)) o.p = 0; if (!d) other.push(n); spells.push(o); }
    c.spells = spells; if (other.length) check.push(`${other.join(", ")}: not in the free rules, so ${other.length > 1 ? "they have" : "it has"} the casting facts but no description. Open ${other.length > 1 ? "each one" : "it"} to type what your book says.`);
    /* classes the free rules don't have still need to know how they cast */
    for (const x of cls) if (!Hero.srdClass(x.n) && see.ca && c.spells.some(s => s.k === x.n)){ x.ca = see.ca; x.ct = /artificer/i.test(x.n) ? "half" : "full"; }
    Object.assign(c, Hero.classFields(cls)); if (c.species && !sp){ const part = H.species.find(s => norm(c.species).includes(norm(s.n))); if (part) check.push(`Species “${c.species}” isn't in the free rules, so its traits come from the file.`); }
    const it = c.items.map(i => ({...i, n: A(i.n)})); c.items = it;
    /* armour: the file doesn't say what's worn, so find the armour that gives the armour class it shows */
    const calc = () => Hero.calc({...c, live: {}}); c.ddb = 1; if (see.ac != null && calc().ac !== see.ac){ const armour = it.filter(i => (SRD.items?.equip || []).some(e => e.k === "armor" && e.n.toLowerCase() === i.n.toLowerCase().replace(/,? ?\+\d$/, ""))); let fits = false; for (let bits = 1; bits < 1 << Math.min(6, armour.length) && !fits; bits++){ armour.forEach((i, j) => i.on = !!(bits & 1 << j)); fits = calc().ac === see.ac; } if (!fits){ armour.forEach(i => delete i.on); if (calc().ac !== see.ac){ c.ac = see.ac; check.push(`Armour class is set to ${see.ac} by hand, as in the file. Empty it in Edit once the right armour is ticked.`); } } }
    let k = calc(); if (see.hp && k.hpMax !== see.hp) c.hpMax = see.hp; if (see.speed && k.speed !== see.speed) c.speed = see.speed; if (see.init != null && k.init !== see.init) c.initMisc = see.init - k.init; if (see.pb && k.pb !== see.pb) c.pb = see.pb;
    if (see.slots?.some(x => x) && !k.pactOnly && see.slots.some((n, i) => n !== k.slots[i])) c.slots = see.slots; k = calc();
    const off = Object.entries(see.saves).filter(([a, v]) => v != null && v !== k.saves[a]), d0 = off.length === 6 && off.every(([a, v]) => v - k.saves[a] === off[0][1] - k.saves[off[0][0]]) ? off[0][1] - k.saves[off[0][0]] : 0; if (d0) c.saveMisc = d0; else if (off.length) check.push(`These saving throws differ from the file, so something adds to them: ${off.map(([a, v]) => `${a.toUpperCase()} ${PX.sign(v)} there, ${PX.sign(k.saves[a])} here`).join("; ")}.`);
    const so = k.skills.filter(s => see.skills[s.n] != null && see.skills[s.n] !== s.v); if (so.length) check.push(`These skills differ from the file: ${so.map(s => `${s.n} ${PX.sign(see.skills[s.n])} there, ${PX.sign(s.v)} here`).join("; ")}.`);
    if (see.dc && k.dc && see.dc !== k.dc) check.push(`Spell save DC is ${see.dc} in the file and ${k.dc} here.`);
    if (ex && !pr) lost.push("Attacks somebody made up themselves: D&D Beyond leaves them out of its PDF. Add a print of the character's page as a second file, or type them in with + Attack."); if (!ex) lost.push("Spells, things carried, coins, background, story and most features: a print of the page doesn't have them. Use Manage, Export to PDF for the whole character.");
    lost.push("The portrait. Press the picture on the sheet to add one."); for (const x of ["ac", "langs", "notes", "story", "persona", "looks", "allies", "defs"]) if (!c[x]) delete c[x]; if (!c.uses.length) delete c.uses;
    const live = see.hpNow != null && see.hp && see.hpNow < see.hp ? {hp: see.hpNow} : {}; if (see.temp) live.temp = see.temp;
    return {hero: c, live, check, lost, sum: [`${k.line}`, `${k.hpMax} hit points, armour class ${k.ac}`, `${c.attacks.length} attacks${c.attacks.length ? ": " + c.attacks.map(a => a.n).join(", ") : ""}`, c.spells.length ? `${c.spells.length} spells` : "", c.items.length ? `${c.items.length} things carried` : "", `${c.feats.length} features and feats with their text, besides the ones in the free rules`].filter(Boolean)};
  }

  /* ---------------------------------------------------------------- the screen */
  function start(id){
    const old = id && Hero.get(id);
    modal(old ? `Update ${old.name} from D&D Beyond` : "From D&D Beyond", b => {
      const out = el("div"), files = []; const steps = el("ol", {class: "steps"}, el("li", {}, "Open the character on dndbeyond.com."), el("li", {}, "Press ", el("b", {}, "Manage"), " next to the name, then ", el("b", {}, "Export to PDF"), " at the bottom of that menu."), el("li", {}, "Choose the file it saves here."));
      const pick = () => { const i = el("input", {type: "file", accept: ".pdf,application/pdf", multiple: true}); i.onchange = () => take([...i.files]); i.click(); };
      const take = async fs => { if (!fs.length) return; out.replaceChildren(el("p", {class: "note"}, "Reading…")); try {
          await Promise.all(["heroes", "items", "spells"].map(n => SRD.load(n))); for (const f of fs){ if (f.size > 40e6) throw new Error("That file is too big to be a character sheet."); const r = await read(f); const at = files.findIndex(x => x.kind === r.kind); if (at >= 0) files.splice(at, 1); files.push(r); }
          const ex = files.find(x => x.kind === "export"), pr = files.find(x => x.kind === "print"), r = build(ex && fromExport(ex.fields), pr && fromPrint(pr.text)); draw(r, !!ex, !!pr);
        } catch (e){ files.length = 0; console.warn("D&D Beyond import:", e); out.replaceChildren(el("p", {class: "note warn"}, e.message)); } };
      const draw = (r, ex, pr) => out.replaceChildren(el("h3", {}, r.hero.name), el("ul", {class: "steps"}, ...r.sum.map(x => el("li", {}, x))), ...(r.check.length ? [el("h3", {}, "Worth a look"), el("ul", {class: "steps"}, ...r.check.map(x => el("li", {}, x)))] : []), el("h3", {}, "Didn't come across"), el("ul", {class: "steps"}, ...r.lost.map(x => el("li", {}, x))),
        el("div", {class: "setrow wrap"}, !pr || !ex ? el("button", {class: "btn", onclick: pick}, pr ? "+ Add the exported PDF" : "+ Add a print of the page") : el("span"), el("button", {class: "btn primary", onclick: () => put(r)}, old ? "Update " + old.name : "Bring them in")));
      const put = async r => { const h = r.hero; closeModal();
        if (!old){ const nid = PX.uid() + "." + randHex(6); await Sync.put(R(), "cs:" + nid, h); if (Object.keys(r.live).length) await Sync.put(R(), "cl:" + nid, r.live); Sheets.open(nid); return toast(`${h.name} is here!`, 5000); }
        // what's on the sheet replaces what was there; the picture, the forms, own words and notes stay
        const keep = {pic: old.basePic, npc: old.npc, forms: old.forms, own: old.own, name: old.name}, raw = Hero.raw(id); for (const x of ["notes", "story", "persona", "looks", "allies"]) if (raw[x]) keep[x] = raw[x]; for (const s of h.spells || []) if (s.desc === "") s.desc = (raw.spells || []).find(z => z.n === s.n)?.desc || ""; const has = (xs, x) => (xs || []).some(z => key(z.n) === key(x.n)); h.attacks = [...h.attacks, ...(raw.attacks || []).filter(x => !has(h.attacks, x))]; h.feats = [...h.feats, ...(raw.feats || []).filter(x => (!x.g || x.g === "Their own actions") && !has(h.feats, x))];
        const subs = Hero.classes(raw); if (h.classes) Object.assign(h, Hero.classFields(h.classes.map(x => ({...x, s: x.s || subs.find(z => key(z.n) === key(x.n))?.s || ""}))));
        const d = {...h}; for (const [k, v] of Object.entries(keep)) if (v) d[k] = v; await Sync.put(R(), "cs:" + id, d); if (Hero.live(id).form) await Hero.changeForm(Hero.get(id), "", true); Sheets.open(id); toast(old.name + " is up to date.", 5000); };
      b.append(steps, el("p", {class: "note"}, "The file is read on this device. Planet X never asks for a D&D Beyond password and doesn't sign in there."), old ? el("p", {class: "note"}, "This replaces the scores, classes, gear, attacks, features and spells. The picture, forms, story, notes and attacks of your own stay.") : null, el("p", {class: "note"}, "Attacks you made up yourself aren't in that PDF. To bring those too, open the character's page on a computer with the Actions tab showing, print it (Ctrl+P) to “Save as PDF”, and choose both files together."),
        el("div", {class: "setrow start"}, el("button", {class: "btn primary", onclick: pick}, "Choose the PDF…")), out); start.take = take; }, {wide: true});
  }
  return {start, read, fromExport, fromPrint, build};
})();
