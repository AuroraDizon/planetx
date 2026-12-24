/* Reading out loud: the PC's own voices (Edge has natural-sounding ones), or the phone's
   text-to-speech through the Android app. Text goes in as short pieces so the reader can
   follow along, highlight the sentence and turn the page. */
const Speak = (() => {
  const nat = () => !!window.PlanetXAndroid?.ttsSpeak;
  let gen = 0, cb = null;
  const prefs = {
    get rate(){ return +(localStorage.getItem("sl.tts.rate") || 1); },
    set rate(v){ localStorage.setItem("sl.tts.rate", v); },
    get voice(){ return localStorage.getItem("sl.tts.voice") || ""; },
    set voice(v){ localStorage.setItem("sl.tts.voice", v); },
  };
  const pretty = n => n.replace(/^Microsoft /, "").replace(/ Online \(Natural\)/, " (natural)").replace(/ - English \(([^)]+)\)/, " · $1");
  function voices(){
    if (nat()){ try { // the phone's best-sounding voices first ("natural" ones come from Google's servers)
      return JSON.parse(PlanetXAndroid.ttsVoices()).sort((a, b) => (b.net - a.net) || (b.q - a.q))
        .map(v => ({name: v.name, natural: !!v.net || v.q >= 500, label: v.name.replace(/[-_#]+/g, " ") + " · " + v.lang + (v.net ? " (natural)" : "")})); } catch { return []; } }
    if (!("speechSynthesis" in window)) return [];
    const lang = (navigator.language || "en").slice(0, 2);
    return speechSynthesis.getVoices().filter(v => v.lang.slice(0, 2) === lang).map(v => ({name: v.name, label: pretty(v.name), online: v.localService === false}))
      .sort((a, b) => (/natural/i.test(b.name) - /natural/i.test(a.name)) || (b.online - a.online) || a.label.localeCompare(b.label));
  }
  function defaultVoice(){
    const vs = voices();
    if (nat()) return (vs.find(v => v.natural) || {}).name || "";
    // natural voices first (Edge, Windows), then online ones (Chrome's Google voices), then whatever there is
    return (vs.find(v => /natural/i.test(v.name) && /aria|jenny|ava|emma|libby|sonia/i.test(v.name)) || vs.find(v => /natural/i.test(v.name))
      || vs.find(v => v.online) || vs[0] || {}).name || "";
  }
  // speak pieces from `first` on: on.start(i) as each one begins, on.end() after the last
  let waited = false;
  function say(pieces, first, on){
    if (!nat() && !waited && "speechSynthesis" in window && !prefs.voice && !voices().some(v => /natural/i.test(v.name) || v.online)){
      waited = true; // the online voices often arrive a moment after the page: give them a second before settling for a plain one
      const g0 = gen; let go = () => { go = null; speechSynthesis.removeEventListener?.("voiceschanged", kick); if (g0 === gen) say(pieces, first, on); };
      const kick = () => go && go();
      speechSynthesis.addEventListener?.("voiceschanged", kick); setTimeout(kick, 1200); return;
    }
    waited = true;
    stop();
    const g = ++gen; cb = {g, on};
    if (nat()){ try { PlanetXAndroid.ttsSpeak(JSON.stringify({gen: g, chunks: pieces, first, rate: prefs.rate, voice: prefs.voice || defaultVoice()})); } catch { on.error?.("The phone's voice didn't start."); } return; }
    if (!("speechSynthesis" in window)) return on.error?.("This device can't read aloud.");
    if (first >= pieces.length) return on.end();
    const all = speechSynthesis.getVoices(), voice = all.find(v => v.name === prefs.voice) || all.find(v => v.name === defaultVoice());
    for (let i = first; i < pieces.length; i++){
      const u = new SpeechSynthesisUtterance(pieces[i]);
      if (voice){ u.voice = voice; u.lang = voice.lang; }
      u.rate = prefs.rate;
      u.onstart = () => { if (g === gen) on.start(i); };
      if (i === pieces.length - 1) u.onend = () => { if (g === gen) on.end(); };
      u.onerror = e => { if (g === gen && e.error !== "interrupted" && e.error !== "canceled") on.error?.("The voice stopped (" + e.error + ")."); };
      speechSynthesis.speak(u);
    }
  }
  function stop(){
    gen++; cb = null;
    if (nat()) try { PlanetXAndroid.ttsStop(); } catch {}
    else if ("speechSynthesis" in window) speechSynthesis.cancel();
  }
  function _native(what, i, g){
    if (!cb || g !== cb.g) return;
    if (what === "start") cb.on.start(i);
    else if (what === "end") cb.on.end();
    else cb.on.error?.("The phone's voice didn't work. (Its text-to-speech may need setting up in Android's settings.)");
  }
  /* text into pieces of a sentence or two, with where each sits in the text */
  function split(text){
    let segs;
    if (Intl.Segmenter) segs = [...new Intl.Segmenter(undefined, {granularity: "sentence"}).segment(text)].map(s => ({a: s.index, t: s.segment}));
    else { segs = []; const re = /[^.!?…]+[.!?…]*["'”’)\]]*\s*/g; let m; while ((m = re.exec(text))) segs.push({a: m.index, t: m[0]}); }
    const parts = [];
    for (const s of segs){ // a very long sentence: break it at commas or spaces
      let {a, t} = s;
      while (t.length > 320){
        let cut = Math.max(t.lastIndexOf(", ", 300), t.lastIndexOf("; ", 300));
        if (cut < 120) cut = t.lastIndexOf(" ", 300);
        if (cut < 60) cut = 300;
        parts.push({a, t: t.slice(0, cut + 1)}); a += cut + 1; t = t.slice(cut + 1);
      }
      parts.push({a, t});
    }
    const out = []; let cur = null;
    for (const p of parts){
      if (cur && cur.t.length + p.t.length <= 200){ cur.t += p.t; cur.b = p.a + p.t.length; }
      else { if (cur) out.push(cur); cur = {a: p.a, b: p.a + p.t.length, t: p.t}; }
    }
    if (cur) out.push(cur);
    return out.filter(x => x.t.trim()).map(x => ({...x, t: x.t.replace(/\s+/g, " ").trim()}));
  }
  const available = () => nat() || "speechSynthesis" in window;
  if ("speechSynthesis" in window){ speechSynthesis.getVoices(); speechSynthesis.addEventListener?.("voiceschanged", () => Speak.onvoices?.()); }
  return {say, stop, voices, defaultVoice, prefs, split, available, _native};
})();
window.Speak = Speak;
