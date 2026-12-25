"use strict";
/* Dice: works out a roll, tells the table, and throws it across the screen (vendor/dice3d.js).

   Dice.roll("1d20+5", {label: "Stealth", adv: 1}) → {total, dice, …}. The numbers come from the
   browser's secure random numbers. A roll is a chat message of kind "roll"; everyone who has the
   campaign open sees the same dice land. A Dungeon Master's secret roll is a "dml:" record instead,
   which the server never sends to players. */
const Dice = (() => {
  const TRAY = [4, 6, 8, 10, 12, 20, 100];
  let pool = [], mod = 0, adv = 0, open = false, history = [], loading = null, queue = [], busy = false, box, btn;
  const hidden = new Set(); // rolls whose number isn't shown in the chat until the dice have landed
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const skin = () => S.set.diceSkin || "crimson";
  let secret = localStorage.getItem("sl.diceSecret") === "1";

  /* ---- "2d6+3", "4d6kh3" (keep the highest 3), "2d20kl1", "d%" */
  function compute(text){
    let expr = String(text || "").replace(/−/g, "-").replace(/\s+/g, "").toLowerCase() || "d20";
    if (/^\d+$/.test(expr)) expr = "d" + expr;
    if (!/^([+-]?(\d*d(\d+|%)(k[hl]\d+)?|\d+))+$/.test(expr)) return null;
    const groups = []; let add = 0, n = 0;
    for (const [, sg, cnt, sides, keep, flat] of expr.matchAll(/([+-]?)(?:(\d*)d(\d+|%)(k[hl]\d+)?|(\d+))/g)){
      const k = sg === "-" ? -1 : 1; if (flat !== undefined){ add += k * +flat; continue; }
      const c = cnt === "" ? 1 : +cnt, sd = sides === "%" ? 100 : +sides; if (c < 1 || sd < 2 || sd > 1000 || (n += c) > 100) return null;
      const dice = Array.from({length: c}, () => ({s: sd, v: randInt(sd), k}));
      if (keep){ const m = +keep.slice(2), o = dice.map((d, i) => i).sort((a, b) => keep[1] === "h" ? dice[b].v - dice[a].v : dice[a].v - dice[b].v); o.slice(m).forEach(i => dice[i].x = 1); }
      groups.push({k, sd, dice});
    }
    if (!groups.length) return null;
    const total = groups.reduce((t, g) => t + g.dice.reduce((a, d) => a + (d.x ? 0 : g.k * d.v), 0), 0) + add;
    const parts = groups.map((g, i) => (i ? (g.k < 0 ? " − " : " + ") : g.k < 0 ? "−" : "") + (g.dice.length > 1 ? `(${g.dice.map(d => d.x ? `${d.v}\u0336` : d.v).join(g.dice.some(d => d.x) ? ", " : " + ")})` : g.dice[0].v)); if (add) parts.push((add < 0 ? " − " : " + ") + Math.abs(add));
    const kept = groups.flatMap(g => g.dice.filter(d => !d.x)), nat = kept.filter(d => d.s === 20).length === 1 && groups[0].sd === 20 ? (kept.find(d => d.s === 20).v === 20 ? "crit" : kept.find(d => d.s === 20).v === 1 ? "fumble" : "") : "";
    const label = expr.replace(/^\+/, "").replace(/d%/g, "d100").replace(/^1d/, "d");
    return {expr: label, total, breakdown: groups.length === 1 && groups[0].dice.length === 1 && !add ? "" : parts.join(""), nat, dice: groups.flatMap(g => g.dice.map(d => [d.s, d.v, d.x ? 1 : 0])), mod: add};
  }
  /* adv: 1 advantage, -1 disadvantage (the first d20 is rolled twice) */
  async function roll(expr, {label = "", adv: a = 0, who = "", secret: sec = null, quiet = false, crit = false, critAt = 20, low = 0, best = 0} = {}){
    let ex = String(expr).toLowerCase().replace(/\s/g, "").replace(/−/g, "-");
    if (a) ex = ex.replace(/^1?d20/, a > 0 ? "2d20kh1" : "2d20kl1");
    if (crit) ex = twice(ex);
    // low: damage dice under it count as it; best: roll everything twice and keep the better
    const tame = r => { if (r && low){ const small = r.dice.filter(d => d[0] !== 20 && !d[2] && d[1] < low); if (small.length){ const more = small.reduce((t, d) => t + low - d[1], 0); r.total += more; r.breakdown = (r.breakdown || String(r.dice[0][1])) + ` + ${more} (1 and 2 count as ${low})`; } } return r; };
    let r = tame(compute(ex)); if (r && best){ const o = tame(compute(ex)), [a1, b1] = o.total > r.total ? [o, r] : [r, o]; r = {...a1, breakdown: `${a1.breakdown || a1.total}; the other roll was ${b1.total}`}; } if (r && critAt < 20 && !r.nat && /^(1?d20|2d20k)/.test(ex)){ const v = r.dice.find(d => d[0] === 20 && !d[2])?.[1]; if (v >= critAt) r.nat = "crit"; } if (!r){ toast("Try something like d20, 2d6+3 or 4d6kh3.", 5000); return null; }
    if (a) r.expr = String(expr).replace(/\s/g, "").replace(/^1d/, "d") + (a > 0 ? " with advantage" : " with disadvantage");
    if (crit) r.crit = 1;
    const isSecret = sec ?? (secret && PX.isDM()), uid = randHex(12), room = R();
    const m = {uid, author: Me.name, kind: "roll", text: "", attachments: [], ts: Date.now() / 1000, roll: {...r, label, who, skin: skin()}};
    m.text = `🎲 ${label ? label + ": " : "rolled "}${r.expr}: ${r.breakdown ? r.breakdown + " = " : ""}${r.total}`;
    history.unshift({...m.roll, secret: isSecret, at: Date.now()}); history.length = Math.min(history.length, 40);
    if (!quiet){ hidden.add(uid); try { localStorage.setItem("sl.lastRoll", uid); } catch {} }
    S.stick = true;
    const save = Sync.put(room, isSecret ? "dml:" + uid : "m:" + uid, isSecret ? {...m.roll, ts: m.ts, author: Me.name} : m).catch(e => toast(e.message));
    if (!quiet) await show({...m.roll, by: Me.name, mine: true, secret: isSecret}, uid);
    await save; if (open) drawTray(); return m.roll;
  }

  // twice the dice, the same bonus: what a critical hit rolls
  const twice = x => String(x).replace(/(\d*)d(\d+)/g, (m, c, s) => (c || 1) * 2 + "d" + s);
  // attacks that just rolled a natural 20, by whose they are and their name; forgotten after ten minutes
  const crits = new Map(), critKey = (who, name) => who + "|" + name;
  const setCrit = (who, name, on) => on ? crits.set(critKey(who, name), Date.now()) : crits.delete(critKey(who, name)), isCrit = (who, name) => Date.now() - (crits.get(critKey(who, name)) || 0) < 600000;

  /* ---- a coin: heads is the twenty-sided die, tails the ringed planet */
  async function flip({quiet = false} = {}){
    const heads = randInt(2) === 1, isSecret = secret && PX.isDM(), uid = randHex(12), room = R(), total = heads ? "Heads" : "Tails";
    const m = {uid, author: Me.name, kind: "roll", text: `🪙 flipped a coin: ${total}`, attachments: [], ts: Date.now() / 1000, roll: {expr: "a coin", label: "Coin flip", who: "", total, breakdown: "", nat: "", dice: [[2, heads ? 1 : 2, 0]], coin: 1, skin: skin()}};
    history.unshift({...m.roll, secret: isSecret, at: Date.now()}); history.length = Math.min(history.length, 40); hidden.add(uid); try { localStorage.setItem("sl.lastRoll", uid); } catch {} S.stick = true;
    const save = Sync.put(room, isSecret ? "dml:" + uid : "m:" + uid, isSecret ? {...m.roll, ts: m.ts, author: Me.name} : m).catch(e => toast(e.message));
    await show({...m.roll, by: Me.name, mine: true, secret: isSecret}, uid); await save; if (open) drawTray(); return m.roll;
  }
  const COIN = {
    1: `<polygon points="50,20 76,35 76,65 50,80 24,65 24,35"/><polygon points="50,33 65,59 35,59"/><path d="M50 20V33M76 35L50 33L24 35M76 65L65 59M24 65L35 59M50 80L65 59M50 80L35 59M76 35L65 59M24 35L35 59"/>`,
    2: `<circle cx="50" cy="50" r="17"/><path d="M35 58C22 65 16 71 18 75C21 81 40 73 57 62C74 51 85 38 82 31C80 26 72 28 62 34M38 42C44 38 52 38 60 40M36 53C44 50 54 51 63 57"/>`};
  function throwCoin(v){
    const side = n => { const d = el("div", {class: "coin-face f" + n}); d.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="43"/><circle cx="50" cy="50" r="39.5"/>${COIN[n]}</svg>`; return d; };
    const c = el("div", {id: "coinToss", class: v === 1 ? "heads" : "tails", "aria-hidden": "true"}, el("div", {class: "coin-c"}, ...Array.from({length: 7}, (_, i) => el("div", {class: "coin-rim", style: `transform:translateZ(${i - 3}px)`})), side(1), side(2)));
    $("#coinToss")?.remove(); document.body.append(c); clack(.5); const t = [880, 1240].map((h, i) => setTimeout(() => clack(i ? .25 : .6), h));
    return {finished: sleep(1500), clear(){ t.forEach(clearTimeout); c.classList.add("out"); setTimeout(() => c.remove(), 400); }, burst(){}, frames: 60};
  }

  /* ---- someone else's roll arrived */
  function arrived(room, m){
    if (room !== R() || !m.roll?.dice || S.set.diceOthers === false || Date.now() / 1000 - m.ts > 25 || localStorage.getItem("sl.lastRoll") === m.uid || document.hidden) return;
    hidden.add(m.uid); show({...m.roll, by: m.author}, m.uid);
  }
  async function load3d(){ return loading ||= new Promise((res, rej) => { const s = el("script", {src: "/vendor/dice3d.js"}); s.onload = () => res(window.Dice3D); s.onerror = () => { loading = null; rej(new Error("no 3D")); }; document.head.append(s); }); }
  function show(r, uid){ return new Promise(done => { queue.push({r, uid, done}); next(); }); }
  async function next(){
    if (busy || !queue.length) return; busy = true;
    const {r, uid, done} = queue.shift(), many = queue.length > 2;
    const land = () => { if (uid && hidden.delete(uid)){ const c = S.nodes.get(uid); if (c){ c.key = ""; } renderMessages(); } done(); };
    let thrown = null;
    const dice = []; for (const [s, v, x] of r.dice){ if (s === 100){ dice.push({sides: 10, value: Math.floor(v % 100 / 10), style: "tens", drop: x}, {sides: 10, value: v % 10, style: "ones", drop: x}); } else dice.push({sides: s, value: v, drop: x}); }
    if (r.coin && S.set.dice3d !== false && !reduced && !many){ thrown = throwCoin(r.dice[0][1]); await thrown.finished; }
    else try {
      if (r.coin || S.set.dice3d === false || reduced || many || dice.length > 40) throw 0;
      const D = await load3d(); if (!dice.every(d => D.canThrow(d.sides))) throw 0;
      await document.fonts.load('700 40px "IM Fell English SC"').catch(() => {});
      thrown = D.throwDice(dice, {skin: r.skin || "crimson", seed: crypto.getRandomValues(new Uint32Array(1))[0], onHit: v => clack(v)});
      if (thrown.frames < 5) throw 0;
      await Promise.race([thrown.finished, sleep(thrown.frames / 60 * 1800 + 1500)]);   // a slow graphics card never holds up the result
    } catch (e){ if (e) console.warn("3D dice", e); thrown = null; }
    if (r.nat && thrown?.burst) thrown.burst(r.nat === "crit" ? "#ffd76a" : "#7a1020");
    const gone = banner(r); chimeFor(r); land();
    await Promise.race([sleep(queue.length ? 1100 : r.nat ? 4200 : 3300), gone]); thrown?.clear(); $("#diceBanner")?.classList.add("out"); setTimeout(() => { if ($("#diceBanner")?.classList.contains("out")) $("#diceBanner").remove(); }, 450);
    busy = false; if (queue.length) next();
  }
  const FRAME = `<svg viewBox="0 0 420 150" preserveAspectRatio="none" aria-hidden="true"><path class="f0" d="M26 8H394L412 26V52Q402 75 412 98V124L394 142H26L8 124V98Q18 75 8 52V26Z"/><path class="f1" d="M32 14H388L405 31V54Q396 75 405 96V119L388 136H32L15 119V96Q24 75 15 54V31Z"/><path class="f2" d="M180 8l30-7 30 7M180 142l30 7 30-7"/></svg>`;
  function banner(r){
    $("#diceBanner")?.remove(); const b = el("div", {id: "diceBanner", class: (r.nat || "") + (r.secret ? " secret" : ""), role: "status"});
    b.innerHTML = FRAME;
    b.append(el("div", {class: "db-in"}, el("div", {class: "db-who"}, el("b", {}, r.who || r.by), el("span", {}, r.label || r.expr), el("small", {}, r.breakdown || r.expr), r.secret ? el("small", {}, "🤫 only Dungeon Masters see this") : null),
      el("div", {class: "db-total"}, String(r.total)), r.nat ? el("div", {class: "db-nat"}, r.nat === "crit" ? (r.dice?.some(d => d[0] === 20 && d[1] === 20 && !d[2]) ? "Natural 20!" : "Critical hit!") : "Natural 1…") : r.crit ? el("div", {class: "db-nat"}, "Critical damage!") : null));
    document.body.append(b);
    return new Promise(res => { const f = () => { removeEventListener("pointerdown", f, true); res(); }; setTimeout(() => addEventListener("pointerdown", f, true), 350); });
  }
  /* ---- sounds, made here rather than recorded */
  let ax; const ac = () => { if (S.set.diceSound === false) return null; try { ax ||= new (window.AudioContext || window.webkitAudioContext)(); if (ax.state === "suspended") ax.resume(); return ax; } catch { return null; } };
  let lastClack = 0;
  function clack(v){
    const a = ac(); if (!a || performance.now() - lastClack < 22) return; lastClack = performance.now(); const t = a.currentTime, n = a.sampleRate * .06, buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / n * 9);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(), o = a.createOscillator(), og = a.createGain(); s.buffer = buf; f.type = "bandpass"; f.frequency.value = 1500 + Math.random() * 1700; f.Q.value = 1.1; g.gain.value = .5 * v;
    o.frequency.setValueAtTime(240 + Math.random() * 80, t); o.frequency.exponentialRampToValueAtTime(110, t + .05); og.gain.setValueAtTime(.22 * v, t); og.gain.exponentialRampToValueAtTime(.001, t + .07); s.connect(f).connect(g).connect(a.destination); o.connect(og).connect(a.destination); s.start(t); o.start(t); o.stop(t + .08);
  }
  function chimeFor(r){
    const a = ac(); if (!a || !r.nat) return; const notes = r.nat === "crit" ? [523, 659, 784, 1047, 1319] : [220, 208, 185, 139];
    notes.forEach((f, i) => { const t = a.currentTime + i * (r.nat === "crit" ? .09 : .17), o = a.createOscillator(), g = a.createGain(); o.type = r.nat === "crit" ? "triangle" : "sawtooth"; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(r.nat === "crit" ? .13 : .06, t + .02); g.gain.exponentialRampToValueAtTime(.001, t + .55); o.connect(g).connect(a.destination); o.start(t); o.stop(t + .6); });
  }

  /* ---- the tray: tap dice to gather them, then roll */
  const shapeSVG = s => { const P = {4: "50,8 94,86 6,86", 6: "14,14 86,14 86,86 14,86", 8: "50,4 92,50 50,96 8,50", 10: "50,4 94,46 82,66 50,96 18,66 6,46", 12: "50,4 94,36 78,90 22,90 6,36", 20: "50,3 91,26 91,74 50,97 9,74 9,26", 100: "50,4 94,46 82,66 50,96 18,66 6,46"}[s], I = {20: "50,24 77,70 23,70", 12: "50,22 77,42 67,74 33,74 23,42", 10: "50,18 72,54 50,68 28,54", 100: "50,18 72,54 50,68 28,54", 8: "50,4 80,64 20,64"}[s];
    const v = document.createElementNS("http://www.w3.org/2000/svg", "svg"); v.setAttribute("viewBox", "0 0 100 100"); v.setAttribute("class", "die-svg"); v.innerHTML = `<polygon class="o" points="${P}"/>${I ? `<polygon class="i" points="${I}"/>` : ""}<text x="50" y="${s === 4 ? 70 : 59}" text-anchor="middle">${s === 100 ? "%" : s}</text>`; return v; };
  const coinSVG = () => { const v = document.createElementNS("http://www.w3.org/2000/svg", "svg"); v.setAttribute("viewBox", "0 0 100 100"); v.setAttribute("class", "die-svg"); v.innerHTML = `<circle class="o" cx="50" cy="50" r="43"/><circle class="i" cx="50" cy="50" r="35"/><text x="50" y="58" text-anchor="middle">Coin</text>`; return v; };
  function expr(){ const c = {}; for (const s of pool) c[s] = (c[s] || 0) + 1; const e = Object.keys(c).map(Number).sort((a, b) => b - a).map(s => c[s] + "d" + s).join("+"); return (e || "") + (mod && e ? (mod > 0 ? "+" + mod : mod) : ""); }
  function drawTray(){
    if (!box) return; box.hidden = !open; btn.classList.toggle("on", open); if (!open) return;
    const e = expr(), count = s => pool.filter(x => x === s).length, words = el("input", {class: "field", placeholder: "or type: 2d6+3", "aria-label": "Type a roll", onkeydown: ev => { if (ev.key === "Enter" && words.value.trim()){ if (/^(coin|flip)/i.test(words.value.trim())) flip(); else roll(words.value); words.value = ""; } }});
    box.replaceChildren(el("div", {class: "dt-head"}, el("b", {}, "Dice"), el("button", {class: "btn icon", "aria-label": "Close", onclick: () => { open = false; drawTray(); }}, icon("x"))),
      el("div", {class: "dt-dice"}, ...TRAY.map(s => el("button", {class: "dt-die", title: `Add a d${s} (right-click to take one away)`, "aria-label": `Add a d${s}`, onclick: () => { if (pool.length < 40) pool.push(s); drawTray(); }, oncontextmenu: ev => { ev.preventDefault(); const i = pool.lastIndexOf(s); if (i >= 0) pool.splice(i, 1); drawTray(); }}, shapeSVG(s), count(s) ? el("i", {}, count(s)) : null)), el("button", {class: "dt-die dt-coin", title: "Flip a coin", "aria-label": "Flip a coin", onclick: () => { flip(); if (innerWidth < 700){ open = false; drawTray(); } }}, coinSVG())),
      el("div", {class: "dt-row"}, el("button", {class: "btn icon", "aria-label": "One less", onclick: () => { mod--; drawTray(); }}, "−"), el("span", {class: "dt-mod"}, PX.sign(mod)), el("button", {class: "btn icon", "aria-label": "One more", onclick: () => { mod++; drawTray(); }}, "+"),
        el("div", {class: "seg"}, ...[[-1, "Disadv."], [0, "Normal"], [1, "Adv."]].map(([v, l]) => el("button", {"aria-pressed": adv === v, onclick: () => { adv = v; drawTray(); }}, l)))),
      PX.isDM() ? el("label", {class: "dt-secret"}, el("input", {type: "checkbox", class: "switch", checked: secret, onchange: ev => { secret = ev.target.checked; localStorage.setItem("sl.diceSecret", secret ? "1" : "0"); }}), "🤫 Secret: only Dungeon Masters see my rolls") : null,
      el("div", {class: "dt-row"}, el("button", {class: "btn primary dt-roll", onclick: () => { const x = e || "1d20" + (mod ? (mod > 0 ? "+" + mod : mod) : ""); roll(x, {adv: /^1?d20/.test(x) ? adv : 0}); if (innerWidth < 700){ open = false; drawTray(); } }}, "Roll " + (e || "d20" + (mod ? PX.sign(mod) : ""))), pool.length || mod ? el("button", {class: "btn", onclick: () => { pool = []; mod = 0; adv = 0; drawTray(); }}, "Clear") : null), words,
      history.length ? el("div", {class: "dt-hist", "data-scroll": "dh"}, ...history.slice(0, 15).map(h => el("div", {class: h.nat || ""}, el("span", {}, (h.secret ? "🤫 " : "") + (h.label || h.expr)), el("small", {}, h.breakdown), el("b", {}, h.total)))) : null,
      el("button", {class: "btn linkish", onclick: () => looks()}, "Dice colours and sounds"));
  }
  function looks(){
    modal("Your dice", async b => {
      const grid = el("div", {class: "dice-skins"}, el("p", {class: "note"}, "Getting them out of the bag…")); const sw = (label, k) => el("div", {class: "setrow"}, el("label", {}, label), el("input", {type: "checkbox", class: "switch", checked: S.set[k] !== false, onchange: e => { S.set[k] = e.target.checked; saveSettings(); }}));
      b.append(grid, sw("Throw 3D dice across the screen", "dice3d"), sw("Show other people's dice too", "diceOthers"), sw("Dice sounds", "diceSound"), el("p", {class: "note"}, "The others at the table see your dice in the colours you pick."));
      try { const D = await load3d(); await document.fonts.load('700 40px "IM Fell English SC"').catch(() => {});
        grid.replaceChildren(...Object.entries(D.SKINS).map(([k, s]) => { const im = el("img", {alt: "", src: D.still(20, 20, k, 200)}); return el("button", {class: "dice-skin", "aria-pressed": skin() === k, onclick: ev => { S.set.diceSkin = k; saveSettings(); for (const x of grid.children) x.setAttribute("aria-pressed", x === ev.currentTarget); }}, im, el("span", {}, s.name)); })); }
      catch { grid.replaceChildren(el("p", {class: "note"}, "This device can't draw 3D dice, so rolls show as numbers.")); }
    }, {wide: true});
  }
  function init(){
    btn = el("button", {id: "diceBtn", title: "Dice", "aria-label": "Dice", onclick: () => { open = !open; drawTray(); }}, shapeSVG(20)); box = el("div", {id: "diceTray", class: "glass", hidden: true, "aria-label": "Dice"});
    document.body.append(btn, box); setTimeout(() => { if (S.set.dice3d !== false && !reduced) load3d().catch(() => {}); }, 4000);
  }
  return {roll, flip, twice, setCrit, isCrit, compute, arrived, init, looks, isHidden: uid => hidden.has(uid), openTray(){ open = true; drawTray(); }, secretOn: () => secret && PX.isDM(), shapeSVG};
})();
