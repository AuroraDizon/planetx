"use strict";
/* Planet X: your account on the server, the admin panel, friends and profiles,
   feedback, and the update check. */

const APP_VERSION = "1.4.0";
const APP_BUILD = "2026-12-31 21:32"; // set by tools/stamp.sh at each build, so two builds of one version can be told apart
// the project's community chat, shown in Settings › Help and updates when set (forks: put your own, or "")
const COMMUNITY_URL = "";
// append, leaving out anything that's null or false
function put(parent, ...kids){ parent.append(...kids.flat(Infinity).filter(k => k != null && k !== false)); return parent; }

const FEATURE_LABELS = {
  story: "Story", sheets: "Character sheets", abilities: "Abilities", armory: "Armory (homebrew)", maps: "Maps", monsters: "Monsters", gallery: "Gallery", party: "Party (quests, loot, next session)", dice: "Dice",
  forum: "Forum", notebook: "Notebook", journal: "Journal", watch: "Watch (videos from the server)",
  read: "Library (rulebooks, PDFs, ebooks and comics)", music: "Music", board: "Whiteboard",
  files: "Files tab", bookmarks: "Bookmarked messages", split: "Split screen", calls: "Video calls",
  voice: "Voice channels", friends: "Friends and friend codes", librarySharing: "Sharing libraries with friends",
  linkPreviews: "Link previews", feedback: "Send feedback",
  serverFiles: "Server files: a file manager for folders on the server, for renaming and tidying media (only whoever runs the server)",
  terminal: "Terminal: SSH into the server's machine from the app (only whoever runs the server)",
};
// the app's tab names, and the server switch each one follows
const SERVER_FEATURE = {forum: "forum", note: "notebook", diary: "journal", board: "board", watch: "watch", read: "read", files: "files"};

const Server = {
  cfg: null, me: null, upd: null,
  get token(){ try { return localStorage.getItem("sl.session") || ""; } catch { return ""; } },
  set token(v){ try { v ? localStorage.setItem("sl.session", v) : localStorage.removeItem("sl.session"); } catch {} },
  on(f){ return !f || !this.cfg || !this.cfg.features || this.cfg.features[f] !== false; },
  get open(){ return this.cfg?.edition === "open"; },
  get editionName(){ return this.open ? "Planet X" : "Planet X Locked"; },
  isMod(){ return this.me && (this.me.role === "dm" || this.me.role === "admin"); },
  isAdmin(){ return this.me && this.me.role === "admin"; },
  // admins and managers (who look after the media: move files, make folders, covers, Watch menus)
  manages(){ return this.me && (this.me.role === "manager" || this.me.role === "admin"); },
  isOurs(url){ url = String(url); return Device.hubs.some(h => url.startsWith(h + "/hub/")) || url.startsWith("/hub/") || (url.startsWith(location.origin + "/hub/")); },

  async api(path, body, {method} = {}){
    let r;
    try {
      r = await Net.fetch(Sync.hubURL(path), {method: method || (body !== undefined ? "POST" : "GET"),
        headers: body !== undefined ? {"Content-Type": "application/json"} : {}, body: body !== undefined ? JSON.stringify(body) : null, timeout: 20000});
    } catch { throw new Error("The server didn't answer. Check its address, and that it's running."); }
    let j = {}; try { j = await r.json(); } catch {}
    if (r.status === 401 && this.token && !path.startsWith("/hub/auth/")){ this.signedOut(); }
    if (!r.ok){ console.warn(`server ${path.split("?")[0]}: ${r.status} ${j.error || ""}`); throw new Error(j.error || "The server answered " + r.status); }
    return j;
  },
  async loadConfig(){
    try { this.cfg = await this.api("/hub/config"); localStorage.setItem("sl.cfg", JSON.stringify(this.cfg)); return true; }
    catch { try { this.cfg = JSON.parse(localStorage.getItem("sl.cfg")); } catch {} return false; }
  },
  async refreshMe(){
    try { const j = await this.api("/hub/me"); this.me = j.me; this.address = j.server; return true; }
    catch (e){ return !/Sign in/.test(e.message) && !!this.token; } // offline: carry on with what we have
  },
  /* made a Dungeon Master, or no longer one: the server sends other records now, and the tabs change */
  async roleCheck(){
    if (!this.me) return; const was = localStorage.getItem("sl.role"), is = this.me.role; localStorage.setItem("sl.role", is); if (!was || was === is) return;
    await Rooms.refetch(); if (S.started){ toast(`You are now: ${PX.roleName(is)}.`, 6000); serverButtons(); roomLayout(R()); renderAll(); }
  },
  // the account's name and picture become the ones the rooms show
  async adoptMe(){
    if (!this.me) return;
    // the same id on every device: from the account, not the address this device uses for the server
    const acct = this.me.id || this.me.login;
    const pid = await personId("acct:" + acct);
    const changed = Me.name !== this.me.display || Me.pid !== pid || Me.acct !== acct || (this.me.avatar && Me.avatar !== this.me.avatar);
    Me.name = this.me.display; Me.pid = pid; Me.login = this.me.login; Me.acct = acct;
    if (this.me.avatar) Me.avatar = this.me.avatar;
    if (!Me.status) Me.status = {emoji: "", text: ""};
    if (changed){ await Me.save(); if (S.started) await Me.publishAll(); }
  },
  signedOut(){
    if (this._out) return; this._out = true;
    this.token = ""; this.me = null;
    toast("You've been signed out of the server.", 6000);
    setTimeout(() => location.reload(), 1500);
  },
  async signOut(){
    try { await this.api("/hub/auth/logout", {}); } catch {}
    await SolBooks.forget();
    this.token = ""; location.reload();
  },

  /* Planet X edition: the server keeps the list of rooms you're in */
  async syncRooms(){
    if (!this.open || !this.token) return;
    let j; try { j = await this.api("/hub/rooms"); } catch { return; }
    if (!j.managed) return;
    const ids = new Set();
    for (const x of j.rooms || []){
      ids.add(x.id);
      if (!Rooms.byId(x.id)){ const {room} = await Rooms.add(x.phrase); room.name = x.name; await Rooms.save(); }
      const r = Rooms.byId(x.id); if (r) r.members = x.members, r.owner = x.owner;
    }
    for (const id of j.private || []) ids.add(id);
    for (const r of [...Rooms.list]) if (!ids.has(r.id) && !isVault(r)){ await Rooms.remove(r); }
    if (S.started) renderAll();
  },
  // Planet X edition: tell the server about your own journal before it's used
  async claimPrivate(phrase){
    if (!this.open) return;
    const c = await Crypt.room(phrase);
    await this.api("/hub/rooms/private", {id: c.id});
  },
  async createRoom(name, features){
    const j = await this.api("/hub/rooms/create", {name});
    const {room} = await Rooms.add(j.room.phrase, {name, features});
    room.members = j.room.members; room.owner = j.room.owner;
    return room;
  },

  // the button at the top: it looks for a new version, and says so when there is one
  drawUpdate(){ const b = $("#updBtn"), j = this.upd, is = !!(j?.latest && newerVersion(j.latest, APP_VERSION)); b.classList.toggle("news", is); b.title = is ? "Planet X " + j.latest + " is out" : "Check for updates"; b.setAttribute("aria-label", b.title); b.querySelector(".lb").textContent = is ? "Update" : ""; },
  /* updates: the server checks GitHub (if its admin set the project's repository) */
  async checkUpdate(loud){
    let j; try { j = await this.api("/hub/update" + (loud ? "?now=1" : "")); } catch (e){ if (loud) toast(e.message); return; }
    this.upd = j; this.drawUpdate();
    if (Device.desktop) try { Object.assign(Device.info, await (await fetch("/api/local/info", {credentials: "same-origin"})).json()); } catch {} // hosting may have started since
    const appNewer = j.latest && newerVersion(j.latest, APP_VERSION);
    if (appNewer){
      if (loud || localStorage.getItem("sl.updSeen") !== j.latest){
        localStorage.setItem("sl.updSeen", j.latest);
        const page = () => Links.open ? Links.open(j.url) : window.open(j.url, "_blank", "noopener");
        const one = Updater.can(j);
        modal("Planet X " + j.latest + " is out", body => put(body,
          el("p", {}, `You have ${APP_VERSION}.`), j.notes ? el("pre", {class: "notes-pre"}, j.notes) : null,
          el("div", {class: "setrow", style: "justify-content:flex-end;gap:8px"},
            j.url ? el("button", {class: one ? "btn" : "btn primary", onclick: page}, one ? "See the release page" : "Get it") : null,
            one ? el("button", {class: "btn primary", onclick: e => Updater.run(j, e.currentTarget)}, "Update now") : null),
          one ? el("p", {class: "note"}, Device.app
            ? "Downloads the new app, then Android asks you to install it. Your campaigns and settings stay."
            : "Downloads the new version and checks it's genuine. Then Planet X closes, swaps itself for the new one and opens again." + (Device.info?.host ? " You're hosting, so your players are cut off for a few seconds and come back by themselves." : "") + " Your campaigns and settings stay, and if the new version doesn't start, the old one comes back.") : null));
      }
    } else if (loud) toast(j.error ? j.error : j.repo && !j.latest ? "No new version has been published yet." : j.repo ? `Planet X ${APP_VERSION} is the newest version.` : "Updates aren't set up on this server yet (Admin › Server › Project on GitHub).", 5000);
  },
};

/* one-click updates. The desktop app (Windows, Linux) downloads and checks the release's signed
   list itself (update.go). The Android app downloads the APK and hands it to Android's installer,
   which only accepts it if it's signed with the same key as the installed app. */
const Updater = {
  manifest(j){ try { return JSON.parse(j.manifest || ""); } catch { return null; } },
  can(j){
    const m = this.manifest(j); if (!m || !j.sig || !m.files) return false;
    const name = Device.info?.updateAsset;
    if (Device.desktop) return !!name && !!m.files[name] && !!(j.assets || {})[name];
    if (Device.app) return typeof PlanetXAndroid !== "undefined" && !!PlanetXAndroid.installUpdate && !!m.files["PlanetX.apk"] && !!(j.assets || {})["PlanetX.apk"];
    return false;
  },
  async run(j, btn){
    if (Device.app){
      const m = this.manifest(j);
      PlanetXAndroid.installUpdate(j.assets["PlanetX.apk"].url, m.files["PlanetX.apk"], m.version);
      btn.disabled = true; btn.textContent = "Downloading…";
      return;
    }
    const post = (u, b) => fetch(u, {method: "POST", credentials: "same-origin", headers: {"Content-Type": "application/json"}, body: JSON.stringify(b || {})})
      .then(async r => { const x = await r.json().catch(() => ({})); if (!r.ok) throw new Error(x.error || "Something went wrong."); return x; });
    btn.disabled = true; btn.textContent = "Downloading…";
    try { await post("/api/update/start", {manifest: j.manifest, sig: j.sig, assets: j.assets}); }
    catch (e){ btn.disabled = false; btn.textContent = "Update now"; toast(e.message, 8000); return; }
    const tick = async () => {
      let st; try { st = await (await fetch("/api/update/status", {credentials: "same-origin"})).json(); } catch { return setTimeout(tick, 1500); }
      if (st.stage === "download"){
        btn.textContent = st.total > 0 ? `Downloading… ${Math.round(st.done / st.total * 100)}%` : "Downloading…";
        return setTimeout(tick, 700);
      }
      if (st.stage === "error"){ btn.disabled = false; btn.textContent = "Update now"; toast(st.error, 9000); return; }
      if (st.stage === "ready"){
        btn.textContent = "Downloaded";
        if (await ask(`Planet X ${st.version} is downloaded and checked. Install it now? Planet X will close and open again in a few seconds.${Device.info?.host ? " Players are cut off until then." : ""}`, "Install now", "Later", "Install the update?")){
          try { if (S.dirty) await savePage(); await post("/api/update/apply"); this.leave(); }
          catch (e){ toast(e.message, 9000); btn.disabled = false; btn.textContent = "Update now"; }
        } else { btn.disabled = false; btn.textContent = "Install now"; btn.onclick = async () => { btn.disabled = true; try { if (S.dirty) await savePage(); await post("/api/update/apply"); this.leave(); } catch (e){ toast(e.message, 9000); btn.disabled = false; } }; }
      }
    };
    tick();
  },
  // the new version opens its own window, so this one says goodbye and closes if it's allowed to
  leave(){
    gate("Installing the update").append(el("p", {class: "note"}, "Planet X opens again in a new window in a moment. You can close this one."));
    setTimeout(() => window.close(), 1500);
  },
  // after a restart: say how it went
  afterStart(){
    if (!Device.desktop) return;
    if (Device.info.updated) toast(`Updated to Planet X ${Device.info.updated}.`, 6000);
    else if (Device.info.updateFailed) modal("The update didn't start", b => put(b, el("p", {}, `Planet X ${Device.info.updateFailed} didn't open properly, so Planet X went back to ${APP_VERSION}. Please report it (Settings › Help and updates), or get the new version from the release page.`)));
  },
};

function newerVersion(a, b){
  const pa = String(a).split(".").map(n => parseInt(n) || 0), pb = String(b).split(".").map(n => parseInt(n) || 0);
  for (let i = 0; i < 3; i++){ if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

/* ================================================================ first run: the server's address, then sign in */
/* An invitation is a link with the code at the end: https://…/?invite=ABCD-EFGH. It may be opened in a
   browser, or pasted into the app along with whatever words came around it. */
const Invited = {
  code: (() => { const c = new URLSearchParams(location.search).get("invite") || ""; if (c) try { sessionStorage.setItem("sl.invite", c); history.replaceState(null, "", location.pathname); } catch {} try { return c || sessionStorage.getItem("sl.invite") || ""; } catch { return c; } })(),
  waiting: "",
  /* the Android app was opened from an invitation's page */
  fromApp(){ if (Device.app) try { const s = PlanetXAndroid.takeInvite(); if (s) this.waiting = s; } catch {} return this.waiting; },
  only(text){ return /^\s*(code:?\s*)?[A-Z0-9]{4}-?[A-Z0-9]{4}\s*$/i.test(text) && /\d|-/.test(text); }, // just the code, without the address
  /* why an address might not answer, in words a player can act on */
  why(url){
    let h = ""; try { h = new URL(url).hostname; } catch { return "That doesn't look like an invitation. Paste the whole message your Dungeon Master sent."; }
    if (/^(localhost|127\.)/.test(h)) return "“localhost” means this computer, and no game is running on it. It only works on the computer that hosts the game. Paste the whole invitation instead.";
    if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return "This invitation only works on the Dungeon Master's own Wi-Fi, and nothing answered there. In another home? Ask for a new invitation, made after pressing “Let players join from anywhere”. On the same Wi-Fi? On the computer that hosts the game, open the shield button, Invite players, and press “Let players on this Wi-Fi in”.";
    if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return "This invitation only works with Tailscale switched on, on the same Tailscale network as the game. Is it on here? The computer that hosts the game must be on too, with Planet X running.";
    if (/\.ts\.net$/.test(h)) return "The game isn't answering. The computer that hosts it must be on, with Planet X and Tailscale running. If the link was made just now, wait ten minutes and try again.";
    return "No game answered at " + h + ". Paste the whole invitation, and check that the Dungeon Master's computer is on with Planet X running.";
  },
  read(text){ const m = String(text).match(/https?:\/\/[^\s"<>]+/i), c = String(text).match(/invite=([A-Z0-9]{4}-?[A-Z0-9]{4})/i) || (m && String(text).replace(m[0], "").match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/)); if (c) this.code = c[1].toUpperCase(); if (!m) return String(text).trim(); try { return new URL(m[0]).origin; } catch { return m[0]; } },
};
window.pxInvite = () => {
  if (!Invited.fromApp()) return;
  if (Server.token){ Invited.waiting = ""; return toast("You're already signed in to a game here. To join another one, sign out first in Settings, and open the invitation again.", 9000); }
  joinGame(afterUnlock, true);
};
/* First start on a computer: run the game here, or join somebody else's */
function showServerAddress(after){
  if (!Device.desktop) return joinGame(after);
  const b = gate("Welcome, adventurer."), err = formErr();
  const start = async (btn, separate) => {
    err.textContent = ""; const done = busy(btn, "Lighting the torches…");
    try {
      const j = await (await fetch("/api/local/host", {method: "POST", credentials: "same-origin", headers: {"Content-Type": "application/json"}, body: JSON.stringify({on: true, separate: !!separate})})).json();
      if (j.found) return foundGame(after, j.found, start);
      if (j.error) throw new Error(j.error); await connectHere(j.address, after);
    } catch (e){ done(); drawHost(); err.textContent = e.message; if (!err.isConnected) toast(e.message, 9000); }
  };
  const host = el("button", {class: "btn", onclick: () => start(host)});
  const drawHost = () => host.replaceChildren(el("span", {}, "Host a game on this computer", el("small", {}, "For the Dungeon Master. Everything is kept here, and players can join while this computer is on.")));
  drawHost();
  put(b, el("div", {class: "choice"}, host, el("button", {class: "btn", onclick: () => joinGame(after, true)}, el("span", {}, "Join a game", el("small", {}, "Your Dungeon Master sent you a link")))), err);
}
async function connectHere(address, after){
  Device.setHubs([address]); await Device.pickHub();
  if (!await Server.loadConfig()) throw new Error("The game started but didn't answer. Close Planet X, open it again and try once more.");
  after();
}
/* A Planet X server that isn't this app already runs on this computer (the server program, usually) */
function foundGame(after, address, start){
  const b = gate("A game is already running here"), err = formErr();
  const use = el("button", {class: "btn", onclick: async () => { const done = busy(use, "Opening it…"); try { await connectHere(address, after); } catch (e){ done(); drawUse(); err.textContent = e.message; } }});
  const drawUse = () => use.replaceChildren(el("span", {}, "Open the game that's running", el("small", {}, "The Planet X server program on this computer has it. Choose this if you're not sure.")));
  drawUse();
  const own = el("button", {class: "btn", onclick: async () => { await start(own, true); if (own.isConnected) foundGame(after, address, start); }}, el("span", {}, "Start a separate game", el("small", {}, "A new, empty game in this app, beside the other one.")));
  put(b, el("div", {class: "choice"}, use, own), err, el("button", {class: "btn linkish", onclick: () => showServerAddress(after)}, "Back"));
}
function joinGame(after, back){
  const b = gate("Join a game");
  const main = el("input", {class: "field", id: "sAddr", placeholder: "https://…/?invite=…", value: Invited.waiting || Device.hubs[0] || "", autocapitalize: "none", spellcheck: "false"});
  const err = formErr(), go = el("button", {class: "btn primary", style: "padding:12px;margin-top:6px"}, "Continue");
  put(b, el("label", {class: "lab", for: "sAddr"}, "Paste the whole invitation"), main, el("p", {class: "note"}, "The whole message, with the link in it. The code alone doesn't say where the game is."),
    go, err, back ? el("button", {class: "btn linkish", onclick: () => showServerAddress(after)}, "Back") : null);
  go.onclick = async () => {
    err.textContent = "";
    if (Invited.only(main.value)) return err.textContent = "That's only the code. It doesn't say where the game is. Paste the whole invitation: it has a link that starts with http.";
    const addr = Invited.read(main.value); if (!addr) return err.textContent = "Paste the link your Dungeon Master sent.";
    const done = busy(go, "Looking for the table…");
    Invited.waiting = ""; Device.setHubs([addr]);
    await Device.pickHub();
    if (!await Server.loadConfig()){ done(); return err.textContent = Invited.why(Device.hub); }
    after();
  };
  main.addEventListener("keydown", e => { if (e.key === "Enter"){ e.preventDefault(); go.click(); } });
  main.focus();
}

function showSignIn(after, mode){
  const c = Server.cfg || {};
  mode = mode || (c.firstRun || Invited.code ? "new" : "in");
  const b = gate(c.firstRun ? "Make your Dungeon Master account. It runs this game." : mode === "new" ? "Make your account to join the table." : "Sign in to your table.");
  const login = el("input", {class: "field", id: "aLogin", maxlength: 32, autocomplete: "username", placeholder: "user name", autocapitalize: "none", spellcheck: "false"});
  const pw = passField("aPass", mode === "new" ? "at least 8 characters" : "");
  pw.inp.autocomplete = mode === "new" ? "new-password" : "current-password";
  const display = el("input", {class: "field", id: "aName", maxlength: 40, placeholder: "the name people see"});
  const invite = el("input", {class: "field", id: "aInv", maxlength: 20, placeholder: "ABCD-EFGH", value: Invited.code, autocapitalize: "characters"});
  const pin = el("input", {type: "checkbox"});
  const err = formErr(), go = el("button", {class: "btn primary", style: "padding:12px;margin-top:6px"}, mode === "new" ? "Create my account" : "Sign in");
  const needInvite = mode === "new" && !c.firstRun && c.registration === "invite";
  put(b, [
    el("label", {class: "lab", for: "aLogin"}, "User name"), login,
    el("label", {class: "lab", for: "aPass"}, "Password"), pw.row,
    mode === "new" ? el("label", {class: "lab", for: "aName"}, "Your own name (not your character's)") : null, mode === "new" ? display : null,
    needInvite ? el("label", {class: "lab", for: "aInv"}, "Invite code") : null, needInvite ? invite : null,
    needInvite ? el("p", {class: "note", style: "margin:0"}, "Your Dungeon Master sends you one.") : null,
    !Device.desktop ? el("label", {class: "chk"}, pin, el("span", {}, "Lock this phone's copy with a PIN")) : null,
    go, err,
    c.firstRun ? null : mode === "new"
      ? el("button", {class: "btn linkish", onclick: () => showSignIn(after, "in")}, "I already have an account")
      : c.registration !== "closed" ? el("button", {class: "btn linkish", onclick: () => showSignIn(after, "new")}, "Make a new account") : el("p", {class: "note"}, "This table isn't taking new accounts."),
    /Android/.test(navigator.userAgent) && !Device.app && Invited.code && mode === "new" ? el("a", {class: "btn", style: "text-align:center;text-decoration:none", href: `intent://join?u=${encodeURIComponent(location.origin)}&c=${encodeURIComponent(Invited.code)}#Intent;scheme=planetx;package=app.planetx;end`}, "Open it in the Planet X app instead") : null,
    PLAIN_HTTP && !Device.multiHub ? el("p", {class: "note"}, "Everything works in this browser except your camera and microphone. For calls, use the Planet X app.") : null,
    Device.multiHub ? el("button", {class: "btn linkish", onclick: () => showServerAddress(() => showSignIn(after))}, "Change the server's address") : null].filter(Boolean));
  go.onclick = async () => {
    err.textContent = "";
    const done = busy(go, "One moment…");
    try {
      const j = await Server.api(mode === "new" ? "/hub/auth/register" : "/hub/auth/login",
        {login: login.value.trim(), password: pw.inp.value, display: display.value.trim(), invite: invite.value.trim(), device: navigator.userAgent.slice(0, 120)});
      if (!Device.desktop && pin.checked){
        const p = prompt("Choose a PIN (at least 4 characters):");
        if (p && p.trim().length >= 4) await Device.setPin(p);
      }
      Server.token = j.token; Server.me = j.me; Invited.code = ""; try { sessionStorage.removeItem("sl.invite"); } catch {}
      await Server.loadConfig(); await Server.adoptMe();
      after();
    } catch (e){ err.textContent = e.message; done(); }
  };
  for (const f of [login, pw.inp, display, invite]) f.addEventListener("keydown", e => { if (e.key === "Enter"){ e.preventDefault(); go.click(); } });
  login.focus();
}

/* ================================================================ profile */
function openProfile(){
  modal("Your profile", body => {
    const m = Server.me || {};
    const name = el("input", {class: "field", value: m.display || Me.name, maxlength: 40});
    const about = el("textarea", {class: "field", rows: 4, maxlength: 600, placeholder: "A few words about you (friends can see this)"}); about.value = m.about || "";
    let avatar = m.avatar || Me.avatar || "";
    const av = el("div", {class: "setrow", style: "justify-content:flex-start;gap:14px"});
    const drawAv = () => av.replaceChildren(avatarEl({name: name.value, avatar}, {size: "lg"}),
      el("button", {class: "btn", onclick: () => pickImage(async f => { avatar = await squareImage(f, 192); drawAv(); })}, "Change picture"),
      avatar ? el("button", {class: "btn", onclick: () => { avatar = ""; drawAv(); }}, "Remove") : "");
    drawAv();
    const err = formErr();
    const cur = passField("pCur", "current password"), nw = passField("pNew", "new password");
    put(body, av, el("label", {class: "lab"}, "Name"), name, el("label", {class: "lab"}, "About you"), about,
      el("p", {class: "note"}, "At this table you are", ` · ${PX.roleName(m.role)}`),
      el("div", {class: "setrow", style: "justify-content:flex-end"}, el("button", {class: "btn primary", onclick: async e => {
        const done = busy(e.currentTarget, "Saving…"); err.textContent = "";
        try {
          const j = await Server.api("/hub/me", {display: name.value.trim(), about: about.value, avatar});
          Server.me = j.me; Me.avatar = avatar; await Server.adoptMe(); await Me.save(); await Me.publishAll(); renderAll(); toast("Saved."); closeModal();
        } catch (x){ err.textContent = x.message; done(); }
      }}, "Save")), err,
      el("section", {}, el("h3", {}, "Password"), cur.row, nw.row,
        el("div", {class: "setrow", style: "justify-content:flex-end"}, el("button", {class: "btn", onclick: async e => {
          const done = busy(e.currentTarget, "Changing…");
          try { await Server.api("/hub/me", {password: cur.inp.value, newPassword: nw.inp.value}); toast("Password changed."); cur.inp.value = nw.inp.value = ""; }
          catch (x){ toast(x.message, 5000); }
          done();
        }}, "Change password"))),
      el("section", {}, el("div", {class: "setrow"}, el("span", {}, `Signed in as ${m.login || ""}`), el("button", {class: "btn danger", onclick: () => Server.signOut()}, "Sign out"))));
  });
}

/* ================================================================ friends */
async function openFriends(){
  if (!Server.on("friends")) return toast("Friends are switched off on this server.");
  let data;
  try { data = await Server.api("/hub/friends"); } catch (e){ return toast(e.message, 5000); }
  modal("Friends", body => {
    const add = el("input", {class: "field", placeholder: "Friend code, like K7QM-2XPA (or K7QM-2XPA@https://their.server)", style: "flex:1 1 260px"});
    const copy = (t) => { navigator.clipboard?.writeText(t).then(() => toast("Copied."), () => toast(t, 8000)); };
    const refresh = () => { closeModal(); openFriends(); };
    const act = (path, b) => async e => { const done = busy(e.currentTarget, "…"); try { await Server.api("/hub/friends/" + path, b); refresh(); } catch (x){ toast(x.message, 6000); done(); } };
    const fs = data.friends || [];
    const row = f => el("div", {class: "friend"},
      avatarEl({name: f.display || f.name, avatar: f.avatar}),
      el("div", {class: "who"}, el("b", {}, f.display || f.name || f.code), el("span", {}, f.code + (f.server ? " @ " + f.server.replace(/^https?:\/\//, "") : ""))),
      el("div", {class: "rowacts"},
        f.state === "incoming" ? [el("button", {class: "btn primary", onclick: act("answer", {code: f.code, server: f.server, accept: true})}, "Accept"),
                                  el("button", {class: "btn", onclick: act("answer", {code: f.code, server: f.server, accept: false})}, "Decline")]
        : f.state === "outgoing" ? [el("span", {class: "note", style: "margin:0"}, "Waiting for them"), el("button", {class: "btn", onclick: act("remove", {code: f.code, server: f.server})}, "Cancel")]
        : [el("button", {class: "btn", onclick: () => showFriendProfile(f)}, "Profile"),
           Server.on("librarySharing") && (Server.isAdmin() || Server.cfg?.membersShare) && MediaHub.libs.some(l => !l.from) ? el("button", {class: "btn", onclick: () => shareLibs(f)}, f.sharedLibs?.length ? `Sharing ${f.sharedLibs.length}` : "Share libraries") : null,
           el("button", {class: "btn danger", onclick: async e => { if (await ask(`Remove ${f.display || f.name} from your friends?`, "Remove")) act("remove", {code: f.code, server: f.server})(e); }}, "Remove")]));
    put(body, 
      el("section", {}, el("h3", {}, "Your friend code"),
        el("div", {class: "setrow"}, el("span", {class: "phrase", style: "margin:0"}, data.code), el("button", {class: "btn", onclick: () => copy(data.code)}, "Copy")),
        el("p", {class: "note"}, "People on this server add you with the code alone. People on another server need the long version: ",
          el("span", {class: "codebox"}, data.address), " ", el("button", {class: "btn", style: "padding:2px 8px;font-size:12px", onclick: () => copy(data.address)}, "Copy")),
        data.privateAddress ? el("p", {class: "note"}, "This address only works for people on the same home network or Tailscale as this server. " + (Server.isAdmin() ? "If friends elsewhere reach it another way (a domain name, or your Tailscale https address), put that in Admin › Server › This server's address." : "The server's admin can set the address friends elsewhere should use.")) : null),
      el("section", {}, el("h3", {}, "Add a friend"),
        el("div", {class: "setrow"}, add, el("button", {class: "btn primary", onclick: async e => {
          if (!add.value.trim()) return;
          const done = busy(e.currentTarget, "Asking…");
          try { await Server.api("/hub/friends/add", {address: add.value.trim()}); toast("Friend request sent."); refresh(); } catch (x){ toast(x.message, 6000); done(); }
        }}, "Add"))),
      fs.some(f => f.state === "incoming") ? el("section", {}, el("h3", {}, "Asking to be your friend"), ...fs.filter(f => f.state === "incoming").map(row)) : null,
      el("section", {}, el("h3", {}, "Friends"), ...(fs.filter(f => f.state === "friends").map(row)), fs.some(f => f.state === "friends") ? null : el("p", {class: "note"}, "No friends yet. Give someone your code.")),
      fs.some(f => f.state === "outgoing") ? el("section", {}, el("h3", {}, "Waiting"), ...fs.filter(f => f.state === "outgoing").map(row)) : null,
      (data.shared || []).length ? el("section", {}, el("h3", {}, "Libraries friends share with you"),
        el("p", {class: "note"}, (data.shared || []).map(s => `${s.fromName}: ${s.libs.length} ${s.libs.length === 1 ? "library" : "libraries"}`).join(" · "), ". They show up in Watch, Read and Music.")) : null);
  }, {wide: true});
}
async function showFriendProfile(f){
  let p; try { p = await Server.api(`/hub/profile?code=${encodeURIComponent(f.code)}&server=${encodeURIComponent(f.server || "")}`); } catch (e){ return toast(e.message, 5000); }
  modal(p.display || f.name, body => put(body, 
    el("div", {class: "setrow", style: "justify-content:flex-start;gap:16px"}, avatarEl({name: p.display, avatar: p.avatar}, {size: "lg"}),
      el("div", {}, el("b", {style: "font-size:1.2em"}, p.display), el("div", {class: "note", style: "margin:0"}, p.code + (f.server ? " @ " + f.server.replace(/^https?:\/\//, "") : "")))),
    p.about ? el("p", {style: "white-space:pre-wrap"}, p.about) : el("p", {class: "note"}, "No about text yet."),
    History.section(p.history)));
}
function shareLibs(f){
  const own = MediaHub.libs.filter(l => !l.from);
  const picked = new Set(f.sharedLibs || []);
  modal("Share with " + (f.display || f.name), body => {
    put(body, el("p", {class: "note"}, "They'll see these in their Watch, Read and Music tabs, played from this server. They can't change or delete anything."),
      ...own.map(l => el("label", {class: "chk"}, el("input", {type: "checkbox", checked: picked.has(l.id), onchange: e => e.target.checked ? picked.add(l.id) : picked.delete(l.id)}), el("span", {}, `${l.name} (${l.kind})`))),
      el("div", {class: "setrow", style: "justify-content:flex-end"}, el("button", {class: "btn primary", onclick: async e => {
        const done = busy(e.currentTarget, "Sharing…");
        try { await Server.api("/hub/friends/share", {code: f.code, server: f.server, libs: [...picked]}); toast(picked.size ? "Shared." : "Stopped sharing."); closeModal(); openFriends(); }
        catch (x){ toast(x.message, 6000); done(); }
      }}, "Save")));
  });
}

/* ================================================================ history
   What you watched, listened to and read, which your friends see on your profile (titles only).
   Settings › Your account switches it off; then nothing is recorded at all. */
const History = {
  last: "",
  add(kind, title, detail = ""){
    if (!title || !Server.token || Server.me?.hideHistory) return;
    const k = kind + "|" + title + "|" + detail; if (k === this.last) return; this.last = k;
    Server.api("/hub/history", {kind, title: String(title).slice(0, 120), detail: String(detail).slice(0, 120)}).catch(() => {});
  },
  // the profile section: "Watching", "Listening to", "Reading"
  section(items){
    if (!items || !items.length) return null;
    const KIND = [["watch", "Watching"], ["music", "Listening to"], ["read", "Reading"]];
    const ago = t => { const d = Date.now() / 1000 - t; return d < 3600 ? `${Math.max(1, d / 60 | 0)} min ago` : d < 86400 ? `${d / 3600 | 0} h ago` : d < 7 * 86400 ? `${d / 86400 | 0} d ago` : new Date(t * 1000).toLocaleDateString(); };
    return el("section", {class: "hist"}, ...KIND.map(([k, label]) => {
      const xs = items.filter(x => x.kind === k).slice(0, 6);
      return xs.length ? el("div", {}, el("h3", {}, label), ...xs.map(x => el("div", {class: "hist-row"}, el("b", {}, x.title), x.detail ? el("span", {}, " · " + x.detail) : null, el("small", {class: "note"}, "  " + ago(x.at))))) : null;
    }).filter(Boolean));
  },
};

/* ================================================================ feedback */
function openFeedback(){
  if (!Server.on("feedback")) return toast("Feedback is switched off on this server.");
  modal("Report a problem or suggest something", body => {
    let kind = "problem";
    const kinds = el("div", {class: "setrow", style: "justify-content:flex-start"});
    const drawKinds = () => kinds.replaceChildren(...[["problem", "Something's wrong"], ["idea", "An idea"]].map(([k, l]) => el("button", {class: "btn", "aria-pressed": kind === k, onclick: () => { kind = k; drawKinds(); }}, l)));
    drawKinds();
    const text = el("textarea", {class: "field", rows: 7, maxlength: 5000, placeholder: "What happened, or what would you like? For a problem: what you were doing, and what you expected."});
    const err = formErr();
    put(body, kinds, text,
      el("p", {class: "note"}, "This goes to the admins of your server, with your name, the app's version and what kind of device this is. Nothing else."),
      Server.cfg?.updateRepo ? el("p", {class: "note"}, "For problems with Planet X itself, you can also open an issue on ",
        el("a", {href: `https://github.com/${Server.cfg.updateRepo}/issues`, target: "_blank", rel: "noopener noreferrer"}, "GitHub"), ".") : null,
      el("div", {class: "setrow", style: "justify-content:flex-end"}, el("button", {class: "btn primary", onclick: async e => {
        if (!text.value.trim()) return err.textContent = "Write something first.";
        const done = busy(e.currentTarget, "Sending…");
        const platform = (Device.desktop ? "Desktop app" : Device.app ? "Android app" : "Browser") + " · " + navigator.userAgent.slice(0, 160);
        try { await Server.api("/hub/feedback", {kind, text: text.value, version: APP_VERSION, platform}); toast("Sent. Thank you."); closeModal(); }
        catch (x){ err.textContent = x.message; done(); }
      }}, "Send")), err);
  });
}

/* ================================================================ choosing a folder on the server's computer
   A window with the drives and usual places on the left, and the folders to click through on the right. */
function pickFolder(from, done){
  const base = p => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
  const side = el("nav", {class: "fp-side", "aria-label": "Places"}), crumbs = el("div", {class: "fp-crumbs"}), list = el("div", {class: "fp-list"}), foot = el("div", {class: "fp-at"});
  let at = "", turn = 0, places = [], names = [];
  const use = el("button", {class: "btn primary", disabled: true, onclick: () => { const p = at; close(); done(p, names); }}, "Use this folder");
  const box = el("div", {class: "modal glass fp", role: "dialog", "aria-modal": "true", "aria-label": "Choose a folder"},
    el("header", {}, el("h2", {}, "Choose a folder"), el("button", {class: "btn icon", "aria-label": "Close", onclick: () => close()}, icon("x"))),
    el("div", {class: "fp-body"}, side, el("div", {class: "fp-main"}, crumbs, list)),
    el("footer", {class: "fp-foot"}, foot, el("button", {class: "btn", onclick: () => close()}, "Cancel"), use));
  const scrim = el("div", {class: "scrim fp-scrim", onclick: e => { if (e.target === scrim) close(); }}, box);
  const onKey = e => { if (e.key === "Escape"){ e.stopPropagation(); e.preventDefault(); close(); } };
  const close = () => { removeEventListener("keydown", onKey, true); scrim.remove(); };
  const drawSide = () => side.replaceChildren(...places.map(([label, p]) => el("button", {class: "fp-place", "aria-current": p === at ? "true" : null, title: p, onclick: () => go(p)}, label)));
  async function go(p){
    const me = ++turn; list.replaceChildren(el("p", {class: "note"}, "Looking…"));
    let r; try { r = await Server.api("/hub/admin/libs", {action: "browse", path: p}); } catch (x){ r = {path: p, error: x.message}; }
    if (me !== turn) return false;
    at = r.path || ""; use.disabled = !at || !!r.error; foot.textContent = at || "Open a drive or a folder"; foot.title = at;
    // the way here, every part of it clickable
    const win = /^[a-z]:|^\\\\/i.test(at), sep = win ? "\\" : "/", trail = [["This computer", ""]];
    if (/^[a-z]:/i.test(at)){ let x = at.slice(0, 3); trail.push([at.slice(0, 2), x]); for (const n of at.slice(3).split(sep).filter(Boolean)){ x = x.replace(/\\$/, "") + sep + n; trail.push([n, x]); } }
    else if (win) trail.push([at, at]);
    else { let x = ""; for (const n of at.split("/").filter(Boolean)){ x += "/" + n; trail.push([n, x]); } }
    crumbs.replaceChildren(...trail.flatMap(([n, x], i) => [i ? el("span", {}, "›") : null, el("button", {class: "wcrumb", onclick: () => go(x)}, n)]).filter(Boolean));
    drawSide();
    const dirs = r.dirs || [], files = names = r.files || [];
    list.replaceChildren(...[r.error ? el("p", {class: "note"}, r.error) : null,
      ...dirs.map(d => el("button", {class: "fp-row", onclick: () => go(d)}, el("i", {}, r.path ? "📁" : "💽"), el("span", {}, r.path ? base(d) : d))),
      ...files.map(f => el("button", {class: "fp-row file", title: "Use the folder this file is in", onclick: () => use.click()}, el("i", {}, /\.(mp3|m4a|flac|ogg|opus|wav)$/i.test(f) ? "🎵" : /\.(mp4|mkv|webm|mov|avi|m4v)$/i.test(f) ? "🎞" : "📖"), el("span", {}, f))),
      !dirs.length && !files.length && !r.error ? el("p", {class: "note"}, "No folders, books or music in here.") : null].filter(Boolean));
    list.scrollTop = 0; return r;
  }
  addEventListener("keydown", onKey, true); $("#overlay").append(scrim);
  (async () => { const top = await go(""); if (!top) return;
    places = [...(top.places || []).map(p => [(/onedrive/i.test(p) ? "OneDrive " : "") + base(p), p]), ...(top.drives || []).map(d => [d, d])]; drawSide();
    if (from) await go(from); })();
}

/* ================================================================ admin: where the data lives */
function dataDirSection(){
  const box = el("div", {}, el("p", {class: "note"}, "Looking…"));
  const draw = async (st) => {
    if (!st) try { st = await Server.api("/hub/admin/datadir"); } catch (x){ box.replaceChildren(el("p", {class: "note"}, x.message)); return; }
    const path = el("input", {class: "field", placeholder: "D:\\Planet X data", style: "flex:1;min-width:160px"});
    box.replaceChildren(
      el("p", {class: "note"}, "Accounts, rooms, chat pictures and files are kept in:"),
      el("div", {class: "codebox", style: "word-break:break-all"}, st.current),
      ...(st.fromFlag ? [el("p", {class: "note"}, "This was set with the --data start-up option, so change it there (in the .bat or .service file). Stop the server and copy the folder's contents to the new place first.")]
      : st.pending ? [el("p", {class: "note"}, "It will move to " + st.pending + " the next time the server starts. Restart the server to do it now. The old folder stays as a backup you can delete afterwards."),
          el("div", {class: "setrow", style: "justify-content:flex-end"}, el("button", {class: "btn", onclick: async () => { try { draw(await Server.api("/hub/admin/datadir", {action: "cancel"})); } catch (x){ toast(x.message); } }}, "Don't move it"))]
      : [el("p", {class: "note"}, "To keep it somewhere else (another drive, say), pick an empty folder. The server copies everything there the next time it starts, and keeps the old folder as a backup."),
         el("div", {class: "setrow"}, path, el("button", {class: "btn", onclick: () => pickFolder(path.value.trim(), p => { path.value = p; })}, "📁 Choose a folder…")),
         el("div", {class: "setrow", style: "justify-content:flex-end"}, el("button", {class: "btn primary", onclick: async () => { try { draw(await Server.api("/hub/admin/datadir", {action: "move", path: path.value.trim()})); toast("Restart the server to move its data there."); } catch (x){ toast(x.message, 7000); } }}, "Move the data here"))]));
  };
  draw();
  return el("section", {}, el("h3", {}, "Where the server keeps its data"), box);
}

/* ================================================================ admin: media folders */
const LIB_KINDS = [["video", "Videos (Watch tab)"], ["music", "Music"], ["books", "PDFs and ebooks (Library tab)"], ["comics", "Comics (Library tab)"]];
function libsTab(sec, m){
  const call = async (body, btn) => {
    const done = btn ? busy(btn, "Saving…") : () => {};
    try { const r = await Server.api("/hub/admin/libs", body); done(); MediaHub.load(); return r; } catch (x){ done(); toast(x.message, 7000); return null; }
  };
  const draw = m => {
    sec.replaceChildren();
    put(sec, el("div", {class: "setrow"}, el("label", {}, m.ffmpeg ? "✓ ffmpeg found: every video can be played" : "⚠ ffmpeg not found: MKV files and videos with Dolby or DTS sound won't play"),
      null),
      m.ffmpeg ? null : el("p", {class: "note"}, m.os === "windows" ? "Download the \"release essentials\" zip from gyan.dev/ffmpeg/builds, and copy ffmpeg.exe and ffprobe.exe from its bin folder into the same folder as PlanetXServer.exe. Then restart the server." : "On the server run:  sudo apt install ffmpeg   then restart the server."));
    put(sec, el("p", {class: "note"}, "Folders on the server's computer that people can use at the table. Pick a folder, say what's in it, and it shows up in the Library or Music for everyone. Subfolders inside it show up as folders too."));
    const kindSel = (v, on) => el("select", {class: "field", style: "width:auto", onchange: e => on(e.target.value)}, ...LIB_KINDS.map(([k, l]) => el("option", {value: k, selected: k === v}, l)));
    if ((m.fixed || []).length){
      put(sec, el("label", {class: "lab"}, "Set when the server was started"));
      for (const l of m.fixed) put(sec, el("div", {class: "friend"}, el("div", {class: "who"}, el("b", {}, l.name), el("span", {}, `${(LIB_KINDS.find(k => k[0] === l.kind) || [, l.kind])[1]} · ${l.path}`))));
      put(sec, el("p", {class: "note"}, "These come from the server's start-up options (--video, --music and so on). Change them there, or remove them there and add them here instead."));
    }
    const adder = el("div", {class: "libadd"}); put(sec, adder);
    put(sec, el("label", {class: "lab"}, "Your media folders"));
    if (!(m.added || []).length) put(sec, el("p", {class: "note"}, "None yet. Add one above."));
    for (const l of m.added || []){
      const e = {id: l.id, name: l.name, kind: l.kind, path: l.path, upload: !!l.upload};
      const name = el("input", {class: "field", value: l.name, maxlength: 60, style: "flex:1;min-width:120px"}); name.oninput = () => e.name = name.value;
      const up = el("input", {type: "checkbox", class: "switch", checked: e.upload, onchange: ev => e.upload = ev.target.checked});
      put(sec, el("div", {class: "libedit" + (l.missing ? " off" : "")},
        el("div", {class: "setrow"}, name, kindSel(e.kind, v => e.kind = v)),
        el("div", {class: "note lib-at"}, l.path + (l.missing ? "  (the server can't find this folder right now, so it's hidden)" : "")),
        el("div", {class: "setrow"}, el("label", {}, "People with upload rights may add files here"), up),
        el("div", {class: "setrow", style: "justify-content:flex-end"},
          el("button", {class: "btn", onclick: ev => { const row = ev.currentTarget.closest(".libedit"); pickFolder(l.missing ? "" : e.path, p => { e.path = p; row.querySelector(".lib-at").textContent = p + "  (press Save to use this folder)"; }); }}, "Change folder…"),
          el("button", {class: "btn", onclick: async () => { if (await ask(`Stop sharing "${l.name}"? The files stay on the computer.`, "Remove", "Keep it")) { const r = await call({action: "remove", id: l.id}); if (r) draw(r); } }}, "Remove"),
          el("button", {class: "btn primary", onclick: async ev => { const r = await call({action: "edit", ...e}, ev.currentTarget); if (r){ toast("Saved."); draw(r); } }}, "Save"))));
    }
    // add a folder
    const n = {name: "", kind: "books", path: "", upload: false};
    const path = el("input", {class: "field", placeholder: m.sep === "\\" ? "D:\\D&D books" : "/home/me/dnd-books", style: "flex:1;min-width:160px"}); path.oninput = () => n.path = path.value;
    const name = el("input", {class: "field", placeholder: "Name people see, like Rulebooks", maxlength: 60}); name.oninput = () => n.name = name.value;
    const kind = kindSel(n.kind, v => n.kind = v);
    // what's in the folder says what kind it is; it can still be changed by hand
    const guess = fs => { const c = {music: 0, video: 0, comics: 0, books: 0}; for (const f of fs) c[/\.(mp3|m4a|flac|ogg|opus|wav)$/i.test(f) ? "music" : /\.(mp4|mkv|webm|mov|avi|m4v)$/i.test(f) ? "video" : /\.cb[zr7]$/i.test(f) ? "comics" : "books"]++; return Object.keys(c).sort((a, b) => c[b] - c[a])[0]; };
    const choose = () => pickFolder(n.path, (p, files) => { path.value = n.path = p; if (files.length) kind.value = n.kind = guess(files); if (!name.value) name.value = n.name = p.replace(/[\\/]+$/, "").split(/[\\/]/).pop(); });
    put(adder, el("label", {class: "lab"}, "Add a folder"),
      el("div", {class: "setrow"}, el("button", {class: "btn primary", onclick: choose}, "📁 Choose a folder…"), path), name,
      el("div", {class: "setrow"}, el("label", {}, "What's in it"), kind),
      el("div", {class: "setrow"}, el("label", {}, "People with upload rights may add files here"), el("input", {type: "checkbox", class: "switch", onchange: e => n.upload = e.target.checked})),
      el("div", {class: "setrow", style: "justify-content:flex-end"}, el("button", {class: "btn primary", onclick: async ev => { const r = await call({action: "add", ...n}, ev.currentTarget); if (r){ toast("Added. It's in the " + (n.kind === "video" ? "Watch" : n.kind === "music" ? "Music" : "Library") + " tab now."); draw(r); } }}, "Add folder")));
  };
  draw(m || {fixed: [], added: []});
}

/* ================================================================ admin panel */
async function openAdmin(tab = "join"){
  if (!Server.isMod()) return;
  let st;
  try { st = await Server.api("/hub/admin/state"); } catch (e){ return toast(e.message, 5000); }
  const admin = st.you === "admin";
  const tabs = admin ? [["join", "Invite players"], ["people", "People"], ["rooms", "Campaigns"], ["features", "Tabs and features"], ["libs", "Books and music"], ["server", "Server"], ["media", "Chat files"], ["feedback", "Feedback"], ["bugs", "Bug reports"], ...(st.settings.features.serverFiles ? [["sfolders", "Server files"]] : [])]
    : [["join", "Invite players"], ["people", "People"], ["feedback", "Feedback"]];
  if (!tabs.some(t => t[0] === tab)) tab = tabs[0][0];
  const s = JSON.parse(JSON.stringify(st.settings));
  const save = async (btn, msg = "Saved.") => {
    const done = btn ? busy(btn, "Saving…") : () => {};
    try { await Server.api("/hub/admin/settings", s); await Server.loadConfig(); toast(msg); if (R()) roomLayout(R()); renderAll(); } catch (x){ toast(x.message, 6000); }
    done();
  };
  const reopen = t => { closeModal(); openAdmin(t || tab); };
  modal("Run the game", body => {
    put(body, el("div", {class: "side-tabs admin-tabs"}, ...tabs.map(([k, l]) => el("button", {class: "btn", "aria-pressed": k === tab, onclick: () => reopen(k)}, l))));
    const sec = el("section", {}); put(body, sec);
    const field = (label, val, on, attrs = {}) => { const i = el("input", {class: "field", value: val ?? "", ...attrs}); i.oninput = () => on(i.value); return [el("label", {class: "lab"}, label), i]; };
    const sw = (label, val, on) => el("div", {class: "setrow"}, el("label", {}, label), el("input", {type: "checkbox", class: "switch", checked: !!val, onchange: e => on(e.target.checked)}));
    const saveBtn = () => el("div", {class: "setrow", style: "justify-content:flex-end"}, el("button", {class: "btn primary", onclick: e => save(e.currentTarget)}, "Save"));
    if (tab === "server"){
      put(sec, el("p", {class: "note"}, `${st.edition === "open" ? "Planet X" : "Planet X Locked"} ${st.version} · ${st.users.length} ${st.users.length === 1 ? "account" : "accounts"} · ${st.storedMB} MB of chat files stored`),
        ...field("Server name", s.name, v => s.name = v, {maxlength: 60}),
        ...field("Message everyone sees when they sign in (optional)", s.motd, v => s.motd = v, {maxlength: 500}),
        el("label", {class: "lab"}, "New accounts"),
        el("select", {class: "field", onchange: e => s.registration = e.target.value},
          ...[["invite", "Only with an invite code"], ["open", "Anyone who can reach the server"], ["closed", "Nobody (closed)"]].map(([v, l]) => el("option", {value: v, selected: s.registration === v}, l))),
        ...field("The address players use (Invite players fills this in)", s.publicURL, v => s.publicURL = v, {placeholder: "https://planetx.example.com"}),
        ...field("Project on GitHub, for the update check", s.updateRepo, v => s.updateRepo = v, {placeholder: "AuroraDizon/planetx"}),
        ...field("Largest file people can send, in MB", s.maxMB, v => s.maxMB = +v || 100, {type: "number", min: 1, max: 4096}),
        st.edition === "open" ? sw("Players may start campaigns too (otherwise only Dungeon Masters)", s.membersRooms, v => s.membersRooms = v) : null,
        el("label", {class: "lab"}, "Voice channels (one per line)"),
        (() => { const t = el("textarea", {class: "field", rows: 4}); t.value = (s.voiceChannels || []).join("\n"); t.oninput = () => s.voiceChannels = t.value.split("\n").map(x => x.trim()).filter(Boolean); return t; })(),
        saveBtn(),
        el("div", {class: "setrow"}, el("button", {class: "btn", onclick: () => Server.checkUpdate(true)}, "Check for updates")),
        dataDirSection());
    } else if (tab === "features"){
      put(sec, el("p", {class: "note"}, "Switch parts of Planet X on or off for everyone on this server. Each campaign can still switch its own tabs off (Settings)."),
        ...st.allFeatures.map(f => sw(FEATURE_LABELS[f] || f, s.features[f] !== false, v => s.features[f] = v)), saveBtn());
    } else if (tab === "sfolders"){
      ServerFiles.adminFolders(sec);
    } else if (tab === "libs"){
      libsTab(sec, st.media);
    } else if (tab === "media"){
      const days = (label, k) => el("div", {class: "setrow"}, el("label", {}, label), el("select", {onchange: e => s[k] = +e.target.value},
        ...[[0, "Keep them"], [1, "1 day"], [3, "3 days"], [7, "1 week"], [14, "2 weeks"], [30, "30 days"], [90, "90 days"], [365, "1 year"]].map(([v, l]) => el("option", {value: v, selected: (s[k] || 0) === v}, l))));
      put(sec, el("p", {class: "note"}, "Videos can't be sent in chat; use the Watch libraries for those. Pictures and files sent in chat can be cleared off the server after a while to save space. Notebook pictures, profile pictures and forum posts are always kept."),
        days("Clear chat pictures after", "pruneImagesDays"), days("Clear other chat files after", "pruneFilesDays"),
        el("p", {class: "note"}, `Stored now: ${st.storedMB} MB.`),
        el("div", {class: "setrow", style: "justify-content:flex-end"},
          el("button", {class: "btn", onclick: async e => { await save(e.currentTarget, "Saved."); try { await Server.api("/hub/admin/prune", {}); toast("Clearing old files now."); } catch (x){ toast(x.message); } }}, "Save and clear old ones now"),
          el("button", {class: "btn primary", onclick: e => save(e.currentTarget)}, "Save")));
    } else if (tab === "people"){
      for (const u of st.users){
        const role = el("select", {class: "field", style: "width:auto", disabled: !admin, onchange: async e => { try { await Server.api("/hub/admin/user", {id: u.id, role: e.target.value}); toast("Changed."); } catch (x){ toast(x.message, 6000); reopen(); } }},
          ...["member", "dm", ...(u.role === "manager" ? ["manager"] : []), "admin"].map(r => el("option", {value: r, selected: u.role === r}, r === "manager" ? "manager" : PX.roleName(r))));
        const libs = st.libs.filter(l => l.upload);
        put(sec, el("div", {class: "friend" + (u.disabled ? " off" : "")},
          avatarEl({name: u.display, avatar: u.avatar}),
          el("div", {class: "who"}, el("b", {}, u.display), el("span", {}, `${u.login} · ${u.lastSeen ? "seen " + agoText(Date.now() / 1000 - u.lastSeen) : "never seen"}${u.disabled ? " · switched off" : ""}`)),
          el("div", {class: "rowacts"}, role,
            (admin || u.role === "member") ? el("button", {class: "btn", onclick: async () => { try { await Server.api("/hub/admin/user", {id: u.id, disabled: !u.disabled}); reopen(); } catch (x){ toast(x.message, 6000); } }}, u.disabled ? "Switch on" : "Switch off") : null,
            admin ? el("button", {class: "btn", onclick: async () => { const p = await askText(`New password for ${u.display}`, "", `New password for ${u.login} (at least 8 characters). Tell it to them, and they can change it in Settings.`); if (p){ try { await Server.api("/hub/admin/user", {id: u.id, password: p}); toast("Password changed. They're signed out everywhere, and can sign in with the new one.", 6000); } catch (x){ toast(x.message, 6000); } } reopen("people"); }}, "Password") : null,
            admin && libs.length ? el("button", {class: "btn", onclick: () => uploadRights(u, libs, reopen)}, "Uploads") : null,
            admin ? el("button", {class: "btn danger", onclick: async () => { if (!await ask(`Delete ${u.display}'s account? Their messages and characters stay in the campaigns.`, "Delete")) return; try { await Server.api("/hub/admin/user", {id: u.id, delete: true}); reopen(); } catch (x){ toast(x.message, 6000); } }}, "Delete") : null)));
      }
    } else if (tab === "join"){
      joinTab(sec, st, admin, reopen);
    } else if (tab === "rooms"){
      put(sec, el("p", {class: "note"}, st.edition === "open" ? "Every campaign on this server. You can step into any of them." : "Campaigns on this server. In Planet X Locked the server can't see their names or what's in them, only that they exist."),
        ...st.rooms.sort((a, b) => b.made - a.made).map(r => el("div", {class: "friend"}, el("div", {class: "who"}, el("b", {}, r.name || "A locked campaign"), el("span", {}, `${r.members} ${r.members === 1 ? "person" : "people"} · started ${new Date(r.made * 1000).toLocaleDateString()}`)),
          st.edition === "open" && !Rooms.byId(r.id) ? el("div", {class: "rowacts"}, el("button", {class: "btn", onclick: async () => { try { await Server.api("/hub/rooms/join", {id: r.id}); await Server.syncRooms(); toast("You're in."); reopen(); } catch (x){ toast(x.message); } }}, "Join")) : null)));
    } else if (tab === "bugs"){
      BugReport.adminTab(sec);
    } else if (tab === "feedback"){
      const fb = st.feedback || [];
      put(sec, fb.length ? null : el("p", {class: "note"}, "Nothing yet."),
        ...fb.map(f => el("div", {class: "feedback" + (f.done ? " done" : "")},
          el("div", {class: "fb-h"}, el("b", {}, f.kind === "idea" ? "💡 Idea" : "⚠ Problem"), ` from ${f.name} · ${new Date(f.at * 1000).toLocaleString()} · version ${f.version || "?"}`),
          el("p", {style: "white-space:pre-wrap;margin:6px 0"}, f.text), el("p", {class: "note", style: "margin:0"}, f.platform),
          el("div", {class: "setrow", style: "justify-content:flex-end"},
            el("button", {class: "btn", onclick: async () => { await Server.api("/hub/admin/feedback", {id: f.id, done: !f.done}); reopen(); }}, f.done ? "Not done" : "Mark done"),
            admin ? el("button", {class: "btn danger", onclick: async () => { await Server.api("/hub/admin/feedback", {id: f.id, delete: true}); reopen(); }}, "Delete") : null))));
    }
  }, {wide: true});
}
/* Inviting players: one button makes a message to send them. It also shows how they can reach this
   computer, and opens the way in from other homes (Tailscale Funnel) when nothing else does. */
function joinTab(sec, st, admin, reopen){
  const s = st.settings, camps = visibleRooms().filter(r => !isVault(r)), box = el("div", {class: "joinpart"}), ways = el("div", {class: "joinpart"}); let reach = null, dm = false, uses = 1, room = R() && !isVault(R()) ? R().id : camps[0]?.id || "";
  const lanPick = () => { const l = reach?.lans || [], w = localStorage.getItem("sl.lanpick"); return l.find(x => x.name === w)?.url || reach?.lan || ""; };
  const local = () => Device.desktop || /127\.0\.0\.1|localhost/.test(Device.hub || location.origin);
  const address = () => s.publicURL || reach?.public || (local() && reach ? lanPick() || reach.tailnet : local() ? "" : Device.hub || location.origin) || "";
  const home = a => /^http:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
  const tail = a => /^http:\/\/100\./.test(a);
  const text = (i, at) => { const a = at || address(), c = Rooms.byId(i.room || room); return `You're invited to ${c ? c.title : "our game"} on Planet X!\n\n${a}/?invite=${i.code}\n\nOpen the link in a browser and make your account, or paste this whole message into the Planet X app under “Join a game”.${home(a) ? " This link only works on the same Wi-Fi as the game." : tail(a) ? " This link only works with Tailscale switched on, on the same Tailscale network as the game." : ""}${home(a) || tail(a) ? " For video calls use the app: a browser won't turn on the camera at this address." : ""}`; };
  const send = async (i, at) => { try { await navigator.clipboard.writeText(text(i, at)); toast("Copied. Paste it into a message to your player.", 5000); } catch { modal("Send this to your player", b => { const t = el("textarea", {class: "field", rows: 8}); t.value = text(i, at); b.append(t); t.select(); }); } };
  /* without a public address the link stops at the front door, so ask before it's sent to somebody else's home */
  const copy = async i => {
    if (!address()) return modal("One step first", b => b.append(el("p", {}, "This computer has no address your players can reach yet. Set up “Players in other homes” on this page, or join a home network, then copy the invitation again.")));
    if (!home(address()) && !tail(address())) return send(i);
    const wifi = lanPick() || (home(address()) ? address() : ''), ts = reach?.tailnet;
    modal("Where is your player?", b => b.append(el("div", {class: "choice"}, ...[
      wifi ? el("button", {class: "btn", onclick: () => { closeModal(); send(i, wifi); }}, el("span", {}, "On the same Wi-Fi as this computer", el("small", {}, "Copies the invitation."))) : null,
      ts ? el("button", {class: "btn", onclick: () => { closeModal(); send(i, ts); }}, el("span", {}, "On my Tailscale network", el("small", {}, "Their device has Tailscale switched on, with your account or as somebody you invited there."))) : null,
      el("button", {class: "btn", onclick: () => { closeModal(); if (admin) reopen("join"); toast(admin ? "First follow “Players in other homes” here. Then copy the invitation again: it gets a link that works anywhere." : "Ask the Dungeon Master to set up “Players in other homes” first.", 12000); }}, el("span", {}, "In another home", el("small", {}, "Or not sure. That needs one more step first.")))].filter(Boolean))));
  };
  const make = async e => { const done = busy(e.currentTarget, "Writing it…"); try { const j = await Server.api("/hub/admin/invite", {maxUses: uses, days: 14, role: dm ? "dm" : "", room}); st.invites = j.invites; await copy(j.invites.at(-1)); draw(); } catch (x){ toast(x.message, 5000); } done(); };
  const draw = () => box.replaceChildren(el("h3", {}, "Invite somebody"),
    el("div", {class: "setrow start wrap"}, el("select", {class: "field", style: "width:auto", "aria-label": "Campaign", onchange: e => room = e.target.value}, ...camps.map(r => el("option", {value: r.id, selected: r.id === room}, r.title)), el("option", {value: "", selected: !room}, "No campaign yet")), el("select", {class: "field", style: "width:auto", "aria-label": "How many people", onchange: e => uses = +e.target.value}, ...[[1, "One person"], [6, "Up to 6 people"], [0, "Any number of people"]].map(([v, l]) => el("option", {value: v, selected: v === uses}, l))),
      admin ? el("label", {class: "chk", style: "margin:0"}, el("input", {type: "checkbox", checked: dm, onchange: e => dm = e.target.checked}), "As another Dungeon Master") : null),
    el("button", {class: "btn primary", style: "margin-top:8px", onclick: make}, "Copy an invitation"), el("p", {class: "note"}, "Send the whole message, not only the code: the link in it says where the game is. It works for two weeks. Each person makes their own name and password, and lands in the campaign you picked."),
    ...((st.invites || []).length ? [el("h3", {}, "Open invitations")] : []), ...(st.invites || []).map(i => el("div", {class: "friend"}, el("div", {class: "who"}, el("b", {class: "codebox"}, i.code), el("span", {}, `${Rooms.byId(i.room)?.title || "no campaign"} · used ${i.uses}${i.maxUses ? " of " + i.maxUses : ""}${i.expires ? " · until " + new Date(i.expires * 1000).toLocaleDateString() : ""}${i.role === "dm" ? " · Dungeon Master" : ""}`)),
      el("div", {class: "rowacts"}, el("button", {class: "btn", onclick: () => copy(i)}, "Copy the invitation"), el("button", {class: "btn danger", onclick: async () => { const j = await Server.api("/hub/admin/invite", {delete: i.code}); st.invites = j.invites; draw(); }}, "Delete")))));
  let timer = 0; const look = async () => { if (!sec.isConnected) return; try { reach = await Server.api("/hub/reach"); } catch { return; } if (reach.public) s.publicURL = reach.public; drawWays(); if (reach.busy) timer = setTimeout(look, 1500); };
  const link = (u, t) => el("button", {class: "btn", onclick: () => Links.open ? Links.open(u) : window.open(u, "_blank", "noopener")}, t);
  const act = a => async e => { busy(e.currentTarget, "One moment…"); try { reach = await Server.api("/hub/reach", {action: a}); } catch (x){ toast(x.message, 6000); } setTimeout(look, 400); };
  const drawWays = () => { const r = reach, on = r.public;
    ways.replaceChildren(el("h3", {}, "Players in other homes"), ...(on ? [el("p", {}, "✓ Players anywhere can join at ", el("b", {class: "codebox"}, r.public)), el("p", {class: "note"}, r.funnel ? "This works while this computer is on and Planet X is running. Players don't install anything extra." : "This is the address set in the Server tab."), r.funnel && !r.running ? el("p", {class: "err"}, "Tailscale isn't running on this computer, so nobody can get in from outside right now. Open Tailscale and sign in.") : null, r.msg ? el("p", {class: "note"}, "⚠ " + r.msg) : null, r.funnel ? el("button", {class: "btn", onclick: act("off")}, "Close it again") : null]
      : r.busy ? r.approve ? [el("p", {}, el("b", {}, "One step left: "), "Tailscale asks you to allow this once."), el("ol", {class: "steps"}, el("li", {}, "Press the button. A Tailscale page opens."), el("li", {}, "Sign in there if it asks, and allow Funnel."), el("li", {}, "Come back here. This page carries on by itself.")), Object.assign(link(r.approve, "Open Tailscale's page"), {className: "btn primary"}), el("p", {class: "note"}, "Waiting for you to allow it…")] : [el("p", {}, r.msg || "Opening the way in…")]
      : [el("p", {class: "note"}, "A free program called Tailscale gives this computer a safe web address, without touching your router. Only this computer needs it; your players just open a link."),
        !r.installed ? el("div", {}, el("p", {}, "1. Install Tailscale and sign in (Google or Microsoft works). 2. Come back here."), el("div", {class: "setrow start wrap"}, link("https://tailscale.com/download", "Get Tailscale"), el("button", {class: "btn", onclick: look}, "I've installed it"))) : !r.running ? el("div", {}, el("p", {}, "Tailscale is installed but not signed in. Open it from the icons near the clock and sign in."), el("button", {class: "btn", onclick: look}, "I've signed in")) : el("button", {class: "btn primary", onclick: act("on")}, "Let players join from anywhere"),
        r.msg ? el("p", {class: "err"}, r.msg) : null]).filter(Boolean),
      ...(r.lan ? [el("h3", {}, "Players on the same Wi-Fi"), el("p", {}, "They can use ", el("b", {class: "codebox"}, lanPick())), (r.lans || []).length > 1 ? el("label", {class: "setrow start wrap"}, "This computer is on more than one network. Players use the one on", el("select", {class: "field", style: "width:auto", onchange: e => { localStorage.setItem("sl.lanpick", e.target.value); drawWays(); }}, ...r.lans.map(x => el("option", {value: x.name, selected: x.url === lanPick()}, x.name)))) : null,
        r.vpn ? el("p", {class: "note"}, `A VPN is on here (${r.vpn}). If players on your Wi-Fi can't get in, turn it off while you play, or look in it for a setting such as “Allow LAN connections”.`) : null, r.os !== "windows" ? null : r.firewall ? el("p", {class: "note"}, "✓ Windows Firewall lets them in.") : el("div", {}, el("p", {class: "note"}, "If they can't get in, Windows Firewall is probably blocking them. Press this on the computer that hosts the game, and choose Yes when Windows asks."), el("button", {class: "btn", onclick: act("firewall")}, "Let players on this Wi-Fi in"))].filter(Boolean) : []), ...(r.tailnet ? [el("h3", {}, "Players on your Tailscale network"), el("p", {}, "They can use ", el("b", {class: "codebox"}, r.tailnet)), el("p", {class: "note"}, "Only for devices that have Tailscale switched on, with your account or as somebody you invited there.")] : [])); };
  put(sec, box, ways); draw(); if (admin) look(); else ways.hidden = true;
}
function uploadRights(u, libs, reopen){
  const picked = new Set(u.upload || []);
  modal(`What ${u.display} may upload to`, body => put(body, 
    ...libs.map(l => el("label", {class: "chk"}, el("input", {type: "checkbox", checked: picked.has(l.name) || picked.has("*"), onchange: e => e.target.checked ? picked.add(l.name) : picked.delete(l.name)}), el("span", {}, `${l.name} (${l.kind})`))),
    el("div", {class: "setrow", style: "justify-content:flex-end"}, el("button", {class: "btn primary", onclick: async () => {
      picked.delete("*");
      try { await Server.api("/hub/admin/user", {id: u.id, upload: [...picked]}); toast("Saved."); reopen("people"); } catch (x){ toast(x.message); }
    }}, "Save"))));
}

/* ================================================================ room members (Planet X edition) */
async function roomMembersSection(r){
  if (!Server.open || isVault(r)) return null;
  const sec = el("section", {}, el("h3", {}, "People in this campaign"));
  const list = el("div", {});
  const draw = () => list.replaceChildren(...(r.members || []).map(m => el("div", {class: "friend"}, avatarEl({name: m.display, avatar: m.avatar}),
    el("div", {class: "who"}, el("b", {}, m.display), el("span", {}, m.id === r.owner ? "started the campaign" : "")),
    (r.owner === Server.me?.id || Server.isMod()) && m.id !== Server.me?.id ? el("div", {class: "rowacts"}, el("button", {class: "btn", onclick: async () => {
      if (!await ask(`Take ${m.display} out of “${r.title}”?`, "Take them out")) return;
      try { await Server.api("/hub/rooms/remove", {id: r.id, user: m.id}); await Server.syncRooms(); closeModal(); openSettings(); } catch (x){ toast(x.message); }
    }}, "Remove")) : null)));
  draw();
  let people = [];
  try { people = (await Server.api("/hub/people")).people || []; } catch {}
  const pick = el("select", {class: "field", style: "flex:1 1 200px"}, el("option", {value: ""}, "Add someone from this server…"),
    ...people.filter(p => !(r.members || []).some(m => m.id === p.id)).map(p => el("option", {value: p.id}, `${p.display} (${p.login})`)));
  put(sec, list, el("div", {class: "setrow"}, pick, el("button", {class: "btn primary", onclick: async () => {
    if (!pick.value) return;
    try { await Server.api("/hub/rooms/invite", {id: r.id, user: pick.value}); await Server.syncRooms(); toast("Added."); closeModal(); openSettings(); } catch (x){ toast(x.message); }
  }}, "Add")));
  return sec;
}

/* header buttons */
function serverButtons(){
  $("#friendsBtn").hidden = !Server.on("friends");
  $("#adminBtn").hidden = !Server.isMod();
  if (typeof ServerFiles !== "undefined") ServerFiles.check(); // also shows or hides the Terminal button
  $("#voiceBtn").hidden = !Server.on("voice");
  $("#callBtn").hidden = !Server.on("calls");
  $("#bmBtn").hidden = !Server.on("bookmarks");
  $("#splitBtn").hidden = !Server.on("split");
}
$("#friendsBtn").onclick = () => openFriends();
$("#adminBtn").onclick = () => openAdmin();
