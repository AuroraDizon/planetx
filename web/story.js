"use strict";
/* The Story (what happened, chapter by chapter, written by the Dungeon Master), the Gallery
   (everybody's drawings and photos) and the Party page (next session, quests, shared treasure).
     st:<id> a chapter · dmd:<id> a chapter that isn't published yet (never sent to players)
     sc:<chapter>.<id> a comment · sh:<chapter>.<person> a heart
     ga:<id> a picture · gc: and gh: its comments and hearts */
const Talk = {
  hearts(room, pre, id){ return room.list(`${pre}:${id}.`).filter(h => h.on); },
  comments(room, pre, id){ const out = []; for (const [k, v] of room.recs) if (k.startsWith(`${pre}:${id}.`) && v.d && !v.d.deleted) out.push({key: k, ...v.d}); return out.sort((a, b) => a.ts - b.ts); },
  row(room, hp, cp, id, open, toggle){
    const hs = this.hearts(room, hp, id), on = hs.some(h => h.uid === PX.uid()), cs = this.comments(room, cp, id);
    return [el("div", {class: "fo-acts"}, el("button", {class: "fo-act" + (on ? " on" : ""), title: hs.map(h => h.name).join(", ") || "Heart", onclick: () => Sync.put(room, `${hp}:${id}.${PX.uid()}`, {on: !on, uid: PX.uid(), name: Me.name})}, on ? "♥" : "♡", hs.length ? " " + hs.length : ""),
        el("button", {class: "fo-act", onclick: toggle}, "💬", cs.length ? ` ${cs.length} ${cs.length === 1 ? "comment" : "comments"}` : " Comment")),
      open ? el("div", {class: "fo-thread"}, ...cs.map(c => el("div", {class: "fo-com"}, avatarEl(profileByName(room, c.author) || {name: c.author}, {size: "sm"}), el("div", {}, el("b", {}, c.author), el("small", {}, " · " + fmtDay(c.ts)), el("div", {}, linkify(c.text))), c.author === Me.name || PX.isDM() ? el("button", {class: "btn icon", "aria-label": "Delete comment", onclick: () => Sync.put(room, c.key, {deleted: true})}, "✕") : null)),
        el("input", {class: "field", "data-f": "c" + id, placeholder: "Write a comment…", maxlength: 4000, onkeydown: async e => { const i = e.target, t = i.value.trim(); if (e.key !== "Enter" || !t) return; i.value = ""; await Sync.put(room, `${cp}:${id}.${randHex(6)}`, {author: Me.name, uid: PX.uid(), text: t, ts: Date.now() / 1000}); }})) : null];
  },
};

const Story = (() => {
  let editing = null, open = new Set(), toc = innerWidth > 1200, q = "";
  const chapters = room => PX.items(room, "st").sort((a, b) => (b.date || 0) - (a.date || 0));
  const drafts = room => PX.isDM() ? PX.items(room, "dmd").sort((a, b) => (b.updated || 0) - (a.updated || 0)) : [];
  const day = t => new Date(t * 1000).toLocaleDateString([], {weekday: "long", month: "long", day: "numeric", year: "numeric"});
  const forInput = t => { const d = new Date(t * 1000); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

  function card(room, c, draft){
    const body = el("div", {class: "jr-body story-body"}); body.innerHTML = sanitize(c.html || ""); hydrateImages(body, room);
    for (const im of body.querySelectorAll("img[data-file]")) im.onclick = () => PX.look(im.dataset.file);
    return el("article", {class: "story glass" + (draft ? " draft" : ""), id: "st-" + c.id},
      c.cover ? el("div", {class: "story-cover", onclick: () => PX.look(c.cover, c.title)}, PX.pic(c.cover, {}, 1400)) : null,
      el("header", {}, el("div", {class: "story-n"}, draft ? "Draft: only Dungeon Masters can see this" : [c.n ? "Chapter " + c.n : "", c.date ? day(c.date) : ""].filter(Boolean).join(" · ")), el("h2", {}, c.title || "Untitled"),
        PX.isDM() ? el("div", {class: "story-acts"}, el("button", {class: "btn small", onclick: () => edit(c, draft)}, icon("pen"), "Edit"), draft ? el("button", {class: "btn small primary", onclick: () => publish(room, c)}, "Share with the players") : null) : null),
      body, draft ? null : el("p", {class: "story-by"}, "written by " + (c.author || "the Dungeon Master")),
      ...(draft ? [] : Talk.row(room, "sh", "sc", c.id, open.has(c.id), () => { open.has(c.id) ? open.delete(c.id) : open.add(c.id); PX.redraw("story"); })));
  }
  function render(v, room){
    if (editing) return editor(v, room);
    const cs = chapters(room), ds = drafts(room), list = q ? cs.filter(c => (c.title + " " + htmlText(c.html || "")).toLowerCase().includes(q)) : cs;
    v.replaceChildren(PX.head("story", "The story so far", cs.length > 2 ? el("button", {class: "btn icon", title: "List of chapters", "aria-label": "List of chapters", "aria-pressed": toc, onclick: () => { toc = !toc; PX.redraw("story"); }}, icon("tree")) : null, cs.length > 4 ? el("input", {class: "field px-search", "data-f": "stq", placeholder: "Search the story", value: q, oninput: e => { q = e.target.value.toLowerCase(); clearTimeout(render.t); render.t = setTimeout(() => PX.redraw("story"), 250); }}) : null, PX.isDM() ? el("button", {class: "btn primary", onclick: () => edit(null)}, icon("plus"), "New chapter") : null),
      el("div", {class: "story-wrap"}, toc && cs.length > 2 ? el("nav", {class: "story-toc", "data-scroll": "toc"}, ...cs.map(c => el("button", {onclick: () => $("#st-" + c.id)?.scrollIntoView({behavior: "smooth", block: "start"})}, el("small", {}, c.n ? "Chapter " + c.n : ""), c.title || "Untitled"))) : null,
        el("div", {class: "px-scroll story-feed", "data-scroll": "feed"}, ...ds.map(d => card(room, d, true)), ...list.map(c => card(room, c)),
          cs.length || ds.length ? null : PX.empty(PX.isDM() ? "This is where you write down what happened: each session a chapter, with pictures." : "The Dungeon Master hasn't written anything here yet.", PX.isDM() ? el("button", {class: "btn primary", onclick: () => edit(null)}, "Write the first chapter") : null))));
  }
  function edit(c, draft){ const room = R(), n = Math.max(0, ...chapters(room).map(x => +x.n || 0)) + 1; editing = c ? {...c, draft: !!draft, was: draft ? "dmd:" + c.id : "st:" + c.id} : {id: randHex(6), title: "", html: "", n, date: Date.now() / 1000, draft: true, fresh: true}; PX.redraw("story"); }
  async function publish(room, c){ const d = {...c}; for (const k of ["id", "mod", "by", "draft", "was", "fresh"]) delete d[k]; for (const f of pics(d)) await PX.publish(f); await Sync.put(room, "st:" + c.id, {...d, published: Date.now() / 1000, author: d.author || Me.name}); if (room.get("dmd:" + c.id)) await PX.del(room, "dmd:" + c.id); await Sheets.say(`📖 A new chapter: “${d.title || "Untitled"}”. It's in the Story tab.`); toast("Shared with the players."); }
  const pics = d => [...String(d.html || "").matchAll(/data-file="([0-9a-f]{16})"/g)].map(m => m[1]).concat(d.cover || []);
  function editor(v, room){
    const e = editing; if (v.querySelector(".story-edit")?.dataset.id === e.id) return;
    let range = null, timer = 0;
    const paper = el("div", {class: "paper story-paper", contenteditable: "true", spellcheck: "true", "data-ph": "What happened? Paste or drop pictures anywhere in the text."}); paper.innerHTML = sanitize(e.html || ""); hydrateImages(paper, room);
    const title = el("input", {class: "field story-title", placeholder: "Chapter title", value: e.title || "", maxlength: 140}), num = el("input", {class: "field", type: "number", min: 0, value: e.n || "", title: "Chapter number", "aria-label": "Chapter number", style: "width:84px"}), date = el("input", {class: "field", type: "date", value: forInput(e.date || Date.now() / 1000), style: "width:auto", "aria-label": "Date"}), state = el("span", {class: "note"});
    const keep = () => { const s = getSelection(); if (s.rangeCount && paper.contains(s.anchorNode)) range = s.getRangeAt(0).cloneRange(); };
    const html = () => { const c = paper.cloneNode(true); c.querySelectorAll("img[data-file]").forEach(i => i.removeAttribute("src")); c.querySelectorAll(".nb-uploading").forEach(x => x.remove()); return sanitize(c.innerHTML); };
    const data = () => ({title: title.value.trim(), html: html(), n: PX.num(num.value) || "", date: date.value ? new Date(date.value + "T12:00").getTime() / 1000 : Date.now() / 1000, cover: e.cover || "", author: e.author || Me.name, created: e.created || Date.now() / 1000, updated: Date.now() / 1000});
    const saveDraft = async quiet => { clearTimeout(timer); const d = data(); if (e.draft){ await Sync.put(room, "dmd:" + e.id, d); if (!quiet) toast("Draft saved. Players can't see it."); } state.textContent = e.draft ? "Draft saved " + fmtTime(Date.now() / 1000) : ""; Object.assign(e, d); };
    const dirty = () => { if (!e.draft){ state.textContent = "Not saved yet"; return; } clearTimeout(timer); timer = setTimeout(() => saveDraft(true).catch(() => {}), 2500); };
    const cmd = (c, a) => { paper.focus(); if (range){ const s = getSelection(); s.removeAllRanges(); s.addRange(range); } document.execCommand(c, false, a); keep(); dirty(); };
    const addPics = async files => { for (const f of files.filter(f => f.type.startsWith("image/"))){ const ph = el("span", {class: "nb-uploading"}, " Adding the picture… "); if (range && paper.contains(range.startContainer)){ range.insertNode(ph); range.setStartAfter(ph); range.collapse(true); } else paper.append(ph);
        try { const m = await PX.upload(f, {secret: true}), im = el("img", {"data-file": m.id, alt: f.name}); Sync.fileURL(room, m.id).then(u => im.src = u); ph.replaceWith(im, el("br")); } catch (x){ ph.remove(); toast(x.message, 5000); } dirty(); } };
    const T = (label, title, fn, cls = "") => el("button", {title, class: cls, onmousedown: x => x.preventDefault(), onclick: fn}, label), cover = el("div", {class: "story-coverpick"});
    const drawCover = () => cover.replaceChildren(e.cover ? PX.pic(e.cover, {}, 900) : null, el("div", {class: "setrow start"}, el("button", {class: "btn small", onclick: () => PX.pickPicture("A picture for the top", f => { e.cover = f; drawCover(); dirty(); }, {secret: true})}, icon("image"), e.cover ? "Change the top picture" : "Add a picture at the top"), e.cover ? el("button", {class: "btn small", onclick: () => { e.cover = ""; drawCover(); dirty(); }}, "Take it off") : null)); drawCover();
    paper.addEventListener("keyup", keep); paper.addEventListener("mouseup", keep); paper.addEventListener("input", () => { keep(); dirty(); }); for (const x of [title, num, date]) x.addEventListener("input", dirty);
    paper.addEventListener("paste", x => { const fs = [...(x.clipboardData?.files || [])]; if (fs.length){ x.preventDefault(); x.stopPropagation(); keep(); addPics(fs); } }); paper.addEventListener("dragover", x => x.preventDefault());
    paper.addEventListener("drop", x => { const fs = [...(x.dataTransfer?.files || [])]; if (fs.length){ x.preventDefault(); const r = document.caretRangeFromPoint?.(x.clientX, x.clientY); if (r) range = r; addPics(fs); } });
    v.replaceChildren(el("div", {class: "story-edit", "data-id": e.id}, el("div", {class: "px-head"}, el("button", {class: "btn", onclick: async () => { if (e.draft && (title.value.trim() || htmlText(html()).trim() || /data-file/.test(html()))) await saveDraft(true); else if (!e.draft && state.textContent && !await ask("Leave without saving these changes?", "Leave", "Stay")) return; clearTimeout(timer); editing = null; PX.redraw("story"); }}, "‹ Back"), state, el("div", {class: "px-tools"},
        e.fresh ? null : el("button", {class: "btn danger", onclick: async () => { if (await ask("Delete this chapter for good?", "Delete")){ clearTimeout(timer); await PX.del(room, e.was); editing = null; PX.redraw("story"); } }}, "Delete"), e.draft ? el("button", {class: "btn", onclick: () => saveDraft()}, "Save draft") : null,
        el("button", {class: "btn primary", onclick: async b => { const done = busy(b.currentTarget, "Saving…"); try { const d = data(); clearTimeout(timer); if (e.draft) await publish(room, {...d, id: e.id}); else { for (const f of pics(d)) await PX.publish(f); await Sync.put(room, "st:" + e.id, {...d, published: e.published}); toast("Saved."); } editing = null; PX.redraw("story"); } catch (x){ toast(x.message); done(); } }}, e.draft ? "Share with the players" : "Save"))),
      el("div", {class: "px-scroll"}, el("div", {class: "setrow start story-meta"}, el("label", {class: "lab"}, "Chapter"), num, date), cover, title,
        el("div", {class: "toolbar"}, T(el("b", {}, "B"), "Bold", () => cmd("bold")), T(el("i", {}, "I"), "Italic", () => cmd("italic")), T(el("u", {}, "U"), "Underline", () => cmd("underline")), el("span", {class: "sep"}), T("H", "Heading", () => cmd("formatBlock", "H2")), T("¶", "Normal text", () => cmd("formatBlock", "P")), T("❝", "Quote", () => cmd("formatBlock", "BLOCKQUOTE")), T(icon("ul"), "List", () => cmd("insertUnorderedList")), T(icon("center"), "Centre", () => cmd("justifyCenter")), T("—", "Divider", () => cmd("insertHorizontalRule")), el("input", {type: "color", value: "#e06070", title: "Ink colour", "aria-label": "Ink colour", onchange: x => cmd("foreColor", x.target.value)}), el("span", {class: "sep"}), T(icon("image"), "Put a picture here", () => { keep(); PX.pickImages(addPics); }), T(icon("undo"), "Undo", () => cmd("undo"))), paper)));
    title.focus();
  }
  PX.tab({id: "story", name: "Story", icon: "book", prefixes: ["st", "dmd", "sc", "sh", "u"], key: () => q + toc + [...open] + (editing?.id || ""), render});
  return {leave(){ }, edit};
})();

/* ================================================================ gallery */
const Gallery = (() => {
  let album = "", viewing = null, talk = true;
  const all = room => PX.items(room, "ga").sort((a, b) => (b.ts || 0) - (a.ts || 0));
  async function add(files, room = R()){
    const imgs = files.filter(f => f.type.startsWith("image/")); if (!imgs.length) return toast("Pictures only here.");
    toast(`Adding ${imgs.length === 1 ? "the picture" : imgs.length + " pictures"}…`, 60000);
    try { for (const f of imgs){ const m = await PX.upload(f, {max: 3200}); await Sync.put(room, "ga:" + randHex(6), {file: m.id, title: imgs.length === 1 ? "" : "", who: Me.name, uid: PX.uid(), ts: Date.now() / 1000, album}); } toast(imgs.length === 1 ? "Added." : "All added."); } catch (e){ toast(e.message, 6000); }
  }
  function render(v, room){
    const xs = all(room), albums = [...new Set(xs.map(x => x.album).filter(Boolean))].sort(), list = xs.filter(x => !album || x.album === album);
    const g = viewing && xs.find(x => x.id === viewing); if (g) return one(v, room, g, list);
    v.replaceChildren(PX.head("gallery", "Gallery", el("button", {class: "btn primary", onclick: () => PX.pickImages(f => add(f))}, icon("plus"), "Add pictures")),
      el("div", {class: "px-scroll drop-here", "data-scroll": "g", ondragover: e => e.preventDefault(), ondrop: e => { e.preventDefault(); add([...e.dataTransfer.files]); }},
        albums.length || xs.length > 3 ? el("div", {class: "chips"}, el("button", {class: "chip", "aria-pressed": !album, onclick: () => { album = ""; PX.redraw("gallery"); }}, "Everything"), ...albums.map(a => el("button", {class: "chip", "aria-pressed": album === a, onclick: () => { album = a; PX.redraw("gallery"); }}, a)), el("button", {class: "chip", onclick: async () => { const n = await askText("New album", "", "Album name"); if (n){ album = n.slice(0, 40); PX.redraw("gallery"); toast("Pictures you add now go in “" + album + "”."); } }}, "+ Album")) : null,
        list.length ? el("div", {class: "masonry"}, ...list.map(x => el("button", {class: "shot", onclick: () => { viewing = x.id; PX.redraw("gallery"); }}, PX.pic(x.file, {alt: x.title || "Picture by " + x.who}, 640), el("span", {}, el("b", {}, x.title || ""), el("small", {}, x.who, Talk.hearts(room, "gh", x.id).length ? "  ♥ " + Talk.hearts(room, "gh", x.id).length : ""))))) : PX.empty("Drawings, photos, portraits, anything. Drop pictures here or use the button.")));
  }
  function one(v, room, g, list){
    const i = list.findIndex(x => x.id === g.id), go = d => { const n = list[(i + d + list.length) % list.length]; if (n){ viewing = n.id; PX.redraw("gallery"); } }, mine = g.uid === PX.uid() || PX.isDM(), upd = ch => PX.patch(room, "ga:" + g.id, ch);
    v.replaceChildren(el("div", {class: "px-head"}, el("button", {class: "btn", onclick: () => { viewing = null; PX.redraw("gallery"); }}, "‹ Gallery"), el("div", {class: "px-tools"}, el("button", {class: "btn icon", "aria-label": "Previous", onclick: () => go(-1)}, icon("left")), el("button", {class: "btn icon", "aria-label": "Next", onclick: () => go(1)}, icon("right")), PX.popBtn("gallery"))),
      el("div", {class: "px-scroll", "data-scroll": "one"}, el("button", {class: "shot-big", title: "See it full size", onclick: () => PX.look(g.file, g.title)}, PX.pic(g.file, {}, 1800)),
        mine ? PX.field("gt", g.title, x => upd({title: x.trim()}), {placeholder: "Give it a title", class: "field story-title"}) : el("h2", {class: "shot-t"}, g.title || "Untitled"), el("p", {class: "note"}, `by ${g.who} · ${fmtDay(g.ts)}${g.album ? " · " + g.album : ""}`), mine ? PX.area("gd", g.text, x => upd({text: x}), {rows: 2, placeholder: "Say something about it"}) : g.text ? el("p", {class: "pre"}, g.text) : null,
        ...Talk.row(room, "gh", "gc", g.id, talk, () => { talk = !talk; PX.redraw("gallery"); }),
        el("div", {class: "setrow start wrap"}, el("button", {class: "btn small", onclick: () => { PX.go("board"); Board.addImage(room.get("f:" + g.file) || {id: g.file}); }}, "Put it on the whiteboard"), PX.isDM() ? el("button", {class: "btn small", onclick: () => Handout.send({file: g.file, title: g.title})}, "Show it to everyone now") : null,
          el("button", {class: "btn small", onclick: async () => { try { const f = room.get("f:" + g.file) || {}; download(safeName(g.title) + "." + ((f.type || "image/webp").split("/")[1] || "webp").replace("jpeg", "jpg"), await (await fetch(await Sync.fileURL(room, g.file))).blob()); } catch { toast("It hasn't arrived yet."); } }}, "Download"),
          mine ? el("button", {class: "btn small", onclick: async () => { const n = await askText("Album", g.album || "", "Album name"); if (n != null) upd({album: n.slice(0, 40)}); }}, "Album…") : null, mine ? el("button", {class: "btn small danger", onclick: async () => { if (await ask("Take this picture out of the gallery?", "Delete")){ viewing = null; await PX.del(room, "ga:" + g.id); } }}, "Delete") : null)));
  }
  PX.tab({id: "gallery", name: "Gallery", icon: "image", prefixes: ["ga", "gh", "gc", "u"], key: () => album + viewing + talk, render});
  return {add};
})();

/* ================================================================ the party page */
const Party = (() => {
  const when = d => new Date(d).toLocaleString([], {weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit"});
  function away(ms){ const h = ms / 3600000; return h < 0 ? "" : h < 1 ? `in ${Math.max(1, Math.round(ms / 60000))} minutes` : h < 48 ? `in ${Math.round(h)} hours` : `in ${Math.round(h / 24)} days`; }
  function render(v, room){
    const dm = PX.isDM(), ss = PX.get(room, "ss:now") || {}, me = PX.uid(), people = [...PX.people(room).values()], rs = id => PX.get(room, "rs:" + id)?.a, coins = PX.get(room, "pc:now") || {}, qs = PX.items(room, "qs").sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (b.ts || 0) - (a.ts || 0)), lo = PX.items(room, "lo").sort((a, b) => (a.ts || 0) - (b.ts || 0));
    const up = ss.at && ss.at > Date.now() - 6 * 3600000;
    const session = el("section", {class: "px-card"}, el("h3", {}, "Next session"), up ? el("p", {class: "big"}, when(ss.at), el("small", {}, " " + away(ss.at - Date.now()))) : el("p", {class: "note"}, dm ? "No date yet." : "The Dungeon Master hasn't set a date yet."), up && ss.note ? el("p", {}, ss.note) : null,
      up ? el("div", {class: "setrow start wrap"}, ...[["yes", "I'll be there"], ["maybe", "Maybe"], ["no", "Can't make it"]].map(([a, l]) => el("button", {class: "btn small", "aria-pressed": rs(me) === a, onclick: () => Sync.put(room, "rs:" + me, {a, name: Me.name, for: ss.at})}, l))) : null, up ? el("div", {class: "rsvp"}, ...people.map(p => el("span", {class: rs(p.id) || "", title: p.name}, avatarEl(p, {size: "sm"}), {yes: "✓", no: "✕", maybe: "?"}[rs(p.id)] || "…"))) : null,
      dm ? el("div", {class: "setrow start wrap"}, el("input", {type: "datetime-local", class: "field", style: "width:auto", "data-f": "ssat", "aria-label": "Date and time", value: ss.at ? new Date(ss.at - new Date(ss.at).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "", onchange: e => { if (e.target.value) PX.patch(room, "ss:now", {at: new Date(e.target.value).getTime()}); }}), PX.field("ssn", ss.note, x => PX.patch(room, "ss:now", {note: x}), {placeholder: "A note, like “bring snacks”", style: "flex:1;min-width:150px"}), el("button", {class: "btn small", disabled: !up, onclick: () => Sheets.say(`📅 Next session: ${when(ss.at)}${ss.note ? ". " + ss.note : ""}`)}, "Tell everyone")) : null);
    const heroes = Hero.all(room).filter(c => !c.npc), party = el("section", {class: "px-card"}, el("h3", {}, "The party"), heroes.length ? el("div", {class: "party-row"}, ...heroes.map(c => { const k = Hero.calc(c); return el("button", {class: "party-c", onclick: () => Sheets.open(c.id)}, Hero.portrait(c), el("b", {}, c.name, Hero.deadTag(c)), el("small", {}, k.line), Hero.hpBar(k), el("div", {class: "conds"}, ...Object.keys(c.live.cond || {}).slice(0, 5).map(n => el("span", {title: n}, COND_ICON[n] || "•")))); })) : el("p", {class: "note"}, "No characters yet. Make one in Character sheets."));
    const quest = q => el("div", {class: "quest" + (q.done ? " done" : "")}, el("input", {type: "checkbox", checked: !!q.done, disabled: !dm, "aria-label": "Done", onchange: e => PX.patch(room, "qs:" + q.id, {done: e.target.checked})}), dm ? el("div", {}, PX.field("qt" + q.id, q.t, x => PX.patch(room, "qs:" + q.id, {t: x})), PX.area("qd" + q.id, q.d, x => PX.patch(room, "qs:" + q.id, {d: x}), {rows: 2, placeholder: "What the party knows"})) : el("div", {}, el("b", {}, q.t), q.d ? el("p", {class: "pre"}, q.d) : null), dm ? el("button", {class: "btn icon", "aria-label": "Delete quest", onclick: () => PX.del(room, "qs:" + q.id)}, icon("trash")) : null);
    const quests = el("section", {class: "px-card"}, el("h3", {}, "Quests"), ...qs.map(quest), qs.length ? null : el("p", {class: "note"}, "None yet."), dm ? el("input", {class: "field", "data-f": "newq", placeholder: "New quest, then Enter", onkeydown: e => { const t = e.target.value.trim(); if (e.key === "Enter" && t){ e.target.value = ""; Sync.put(room, "qs:" + randHex(6), {t, d: "", ts: Date.now() / 1000}); } }}) : null);
    const loot = el("section", {class: "px-card"}, el("h3", {}, "Shared treasure"), el("div", {class: "coins"}, ...["pp", "gp", "ep", "sp", "cp"].map(x => el("label", {class: "coin " + x}, el("span", {}, x.toUpperCase()), PX.field("pc" + x, coins[x] || 0, z => PX.patch(room, "pc:now", {[x]: Math.max(0, PX.num(z))}), {type: "number", min: 0, "aria-label": x})))),
      ...lo.map(i => el("div", {class: "loot"}, el("b", {}, i.t), el("small", {}, i.who ? "carried by " + i.who : "up for grabs"), el("select", {class: "field", "aria-label": "Who carries it", onchange: e => PX.patch(room, "lo:" + i.id, {who: e.target.value})}, el("option", {value: ""}, "Nobody"), ...heroes.map(h => el("option", {value: h.name, selected: h.name === i.who}, h.name))), el("button", {class: "btn icon", "aria-label": "Remove", onclick: () => PX.del(room, "lo:" + i.id)}, icon("trash")))),
      el("input", {class: "field", "data-f": "newl", placeholder: "Something you found, then Enter", onkeydown: e => { const t = e.target.value.trim(); if (e.key === "Enter" && t){ e.target.value = ""; Sync.put(room, "lo:" + randHex(6), {t, who: "", ts: Date.now() / 1000}); } }}));
    v.replaceChildren(PX.head("party", "The party"), el("div", {class: "px-scroll px-cards", "data-scroll": "p"}, session, party, quests, loot));
  }
  PX.tab({id: "party", name: "Party", icon: "users", prefixes: ["ss", "rs", "qs", "lo", "pc", "cs", "cl", "u"], render});
})();
