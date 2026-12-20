// Hand Cricket — play vs computer, or online with a friend (through free public relays, see relay.js).
// Rules: both players throw 1–6 at the same time. Same number = batter OUT.
// Different = batter scores the number they threw. 👍 thumb = 6, like in school.

const PEER_PREFIX = "hand-cricket-school-v1-";

// ---------------- Game engine (pure, used by host / local) ----------------

function newState(names, wickets, caller) {
  return {
    phase: "toss-call", // toss-call → toss-throw → toss-choice → play → over
    names, wickets, caller,
    call: null, tossWinner: null,
    batting: null, innings: 1,
    score: [0, 0], outs: [0, 0], balls: [0, 0],
    logs: [[], []],
    target: null,
    picks: [null, null],
    last: null, winner: null,
    seq: 0,
  };
}

// Returns a new state, or null if the action isn't allowed right now.
function apply(state, p, a) {
  const s = JSON.parse(JSON.stringify(state));
  switch (a.type) {
    case "call":
      if (s.phase !== "toss-call" || p !== s.caller) return null;
      if (a.choice !== "odd" && a.choice !== "even") return null;
      s.call = a.choice; s.phase = "toss-throw"; s.last = null;
      break;
    case "pick":
      if (s.phase !== "toss-throw" && s.phase !== "play") return null;
      if (s.picks[p] != null || !(a.n >= 1 && a.n <= 6)) return null;
      s.picks[p] = a.n | 0;
      if (s.picks[0] != null && s.picks[1] != null) resolve(s);
      break;
    case "choose":
      if (s.phase !== "toss-choice" || p !== s.tossWinner) return null;
      s.batting = a.bat ? p : 1 - p;
      s.phase = "play";
      s.last = { kind: "start" };
      break;
    case "rematch":
      if (s.phase !== "over") return null;
      { const n = newState(s.names, s.wickets, 1 - s.caller); n.seq = s.seq + 1; return n; }
    default:
      return null;
  }
  s.seq++;
  return s;
}

function resolve(s) {
  const picks = s.picks.slice();
  s.picks = [null, null];

  if (s.phase === "toss-throw") {
    const sum = picks[0] + picks[1];
    const parity = sum % 2 ? "odd" : "even";
    s.tossWinner = parity === s.call ? s.caller : 1 - s.caller;
    s.last = { kind: "toss", picks, sum, parity };
    s.phase = "toss-choice";
    return;
  }

  const bat = s.batting, bowl = 1 - bat;
  const runs = picks[bat];
  const out = picks[0] === picks[1];
  s.balls[bat]++;
  if (out) s.outs[bat]++; else s.score[bat] += runs;
  s.logs[bat].push(out ? "W" : String(runs));
  s.last = { kind: "ball", picks, out, runs: out ? 0 : runs, batter: bat };

  if (s.innings === 2 && s.score[bat] >= s.target) {
    s.phase = "over"; s.winner = bat; s.last.end = "chased"; return;
  }
  if (s.outs[bat] >= s.wickets) {
    if (s.innings === 1) {
      s.innings = 2; s.target = s.score[bat] + 1; s.batting = bowl; s.last.end = "innings";
    } else {
      s.phase = "over";
      s.winner = s.score[bat] === s.target - 1 ? -1 : bowl; // -1 = tie
      s.last.end = "allout";
    }
  }
}

// Hide the opponent's pending pick before sending state to the guest.
function sanitize(s) { return { ...s, picks: s.picks.map((x) => x != null) }; }

// ---------------- Controller ----------------

const G = {
  screen: "home",       // home | lobby | joining | game
  mode: null,           // cpu | host | guest
  me: 0,
  state: null,
  peer: null, conn: null,
  code: null,
  name: "",
  error: "",
  seenSeq: -1,
  wickets: 3,
  token: 0,             // bumped on every new game / leave, so old timers and peers go quiet
  cpuBusy: false,
  oppLeft: false,
  confirmLeave: false,
  hostReady: false,     // host: room is registered and friends can join
  resuming: false,      // host: reopening the same room after a refresh
  lastSeen: 0,          // last message from the other player
  lastAck: 0,           // host: id of the last guest action handled
  actId: 0,             // guest: id of the last action sent
  waitId: 0,            // guest: action still waiting for the host's answer
  pending: null,        // guest: own throw while waiting
  reconnecting: false, tries: 0,
  rcTimer: 0, joinTimer: 0,
};

const $app = document.getElementById("app");
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Storage can be blocked (private modes, embedded pages): never let that break the game.
const store = {
  get(k, area = "sessionStorage") { try { return JSON.parse(window[area].getItem(k)); } catch { return null; } },
  set(k, v, area = "sessionStorage") { try { window[area].setItem(k, JSON.stringify(v)); } catch {} },
  del(k, area = "sessionStorage") { try { window[area].removeItem(k); } catch {} },
};
const savedName = () => { try { return localStorage.getItem("hc-name") || ""; } catch { return ""; } };
// A stable id for this browser, so the host can tell a returning friend from a stranger.
const CID = (() => {
  let id = store.get("hc-cid", "localStorage");
  if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set("hc-cid", id, "localStorage"); }
  return String(id);
})();
const urlRoom = parseCode(new URLSearchParams(location.search).get("room") || "");

function parseCode(v) {
  v = String(v || "").trim();
  const m = v.match(/[?&]room=([A-Za-z0-9]{4})/);
  if (m) v = m[1];
  return v.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 4);
}

function myName() {
  const el = document.getElementById("name");
  const n = ((el && el.value) || savedName()).trim().slice(0, 16) || "Player";
  try { localStorage.setItem("hc-name", n); } catch {}
  return n;
}
function wicketsChoice() { return G.wickets; }

// Remember the match in this tab, so a refresh doesn't end it.
function save() {
  if (G.mode === "cpu" || G.mode === "host") store.set("hc-game", { mode: G.mode, code: G.code, state: G.state, name: G.name, wickets: G.wickets, guestCid: G.guestCid });
  else if (G.mode === "guest") store.set("hc-game", { mode: "guest", code: G.code, name: G.name });
}

function newToken() {
  G.token++;
  clearTimeout(G.rcTimer); clearTimeout(G.joinTimer);
  G.cpuBusy = false; G.confirmLeave = false; G.reconnecting = false; G.tries = 0;
  G.waitId = 0; G.pending = null; G.actId = 0; G.lastAck = 0; G.hostReady = false; G.resuming = false;
  return G.token;
}

function act(a) {
  if (G.mode === "guest") {
    if (!G.conn || !G.conn.open || G.waitId) return; // one action at a time
    G.waitId = ++G.actId;
    if (a.type === "pick") G.pending = a.n;
    G.lastActMsg = { type: "action", a, id: G.waitId };
    try { G.conn.send(G.lastActMsg); } catch { G.waitId = 0; G.pending = null; }
    render();
  } else {
    hostApply(G.me, a);
  }
}

function hostApply(p, a) {
  if (!G.state) return false;
  const next = apply(G.state, p, a);
  if (!next) return false;
  G.state = next;
  save();
  broadcast();
  render();
  if (G.mode === "cpu") cpuTurn();
  return true;
}

function send(msg) {
  if (G.conn && G.conn.open) { try { G.conn.send(msg); } catch {} }
}
function broadcast() {
  if (G.mode === "host" && G.state) send({ type: "state", s: sanitize(G.state), ack: G.lastAck });
}

// ---------------- Computer opponent ----------------

function cpuTurn() {
  const s = G.state, c = 1;
  if (G.cpuBusy || !s || G.mode !== "cpu") return;
  const tok = G.token;
  const later = (ms, a) => {
    G.cpuBusy = true;
    setTimeout(() => { if (tok !== G.token) return; G.cpuBusy = false; hostApply(c, a); }, ms);
  };
  if (s.phase === "toss-call" && s.caller === c) later(700, { type: "call", choice: Math.random() < 0.5 ? "odd" : "even" });
  else if ((s.phase === "toss-throw" || s.phase === "play") && s.picks[0] != null && s.picks[c] == null)
    later(650, { type: "pick", n: 1 + Math.floor(Math.random() * 6) });
  else if (s.phase === "toss-choice" && s.tossWinner === c) later(900, { type: "choose", bat: Math.random() < 0.5 });
}

function startCpu(state) {
  cleanupPeer();
  newToken();
  G.mode = "cpu"; G.me = 0; G.error = ""; G.oppLeft = false; G.code = null;
  G.name = state ? state.names[0] : myName();
  G.state = state || newState([G.name, "Computer"], wicketsChoice(), 0);
  G.screen = "game"; G.seenSeq = -1;
  save();
  render();
  cpuTurn();
}

// ---------------- Online (free public relays via relay.js, no server of our own) ----------------

function genCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = ""; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}

function noPeerLib() {
  if (typeof Peer === "undefined") { G.error = "Couldn't load the online part of the game. Check your internet and refresh."; G.screen = "home"; render(); return true; }
  return false;
}

// ----- Host: the room creator's browser runs the match -----

function createRoom() { startHost({}); }

function startHost({ code, state, resuming }) {
  if (noPeerLib()) return;
  cleanupPeer();
  newToken();
  G.mode = "host"; G.me = 0; G.error = ""; G.seenSeq = -1; G.guestCid = "";
  G.code = code || genCode();
  G.name = state ? state.names[0] : myName();
  G.state = state || null;
  G.resuming = !!resuming;
  G.oppLeft = !!state;
  G.screen = state ? "game" : "lobby";
  save();
  render();
  openHostPeer(0);
}

function openHostPeer(attempt) {
  const tok = G.token;
  try { G.peer && G.peer.destroy(); } catch {}
  const peer = new Peer(PEER_PREFIX + G.code);
  G.peer = peer; G.hostReady = false;
  const alive = () => tok === G.token && G.peer === peer;

  peer.on("open", () => {
    if (!alive()) return;
    G.hostReady = true; G.error = ""; G.resuming = false;
    render();
  });
  peer.on("disconnected", () => {
    // Lost the matchmaking server (the game itself can carry on). Re-register so a friend can rejoin.
    if (!alive()) return;
    setTimeout(() => { if (alive() && !peer.destroyed && peer.disconnected) { try { peer.reconnect(); } catch {} } }, 2000);
  });
  peer.on("error", (e) => {
    if (!alive()) return;
    const t = e.type || "";
    if (t === "peer-unavailable") return;
    if (t === "unavailable-id") {
      // After a refresh the server can hold the old room for a few seconds.
      if (G.resuming && attempt < 12) { setTimeout(() => alive() && openHostPeer(attempt + 1), 2500); return; }
      if (!G.state && attempt < 3) { G.code = genCode(); save(); render(); openHostPeer(attempt + 1); return; }
      G.error = `Couldn't reopen room ${G.code}. Leave and start a new room.`;
      render(); return;
    }
    if (peer.destroyed || !peer.open) {
      G.error = "Can't reach the game server. Retrying…";
      render();
      setTimeout(() => alive() && openHostPeer(attempt + 1), 4000);
      return;
    }
    // Other errors on a live peer (e.g. a brief network blip) are handled by "disconnected".
  });
  peer.on("connection", (conn) => onHostConnection(conn, tok));
}

function onHostConnection(conn, tok) {
  conn.on("data", (d) => {
    if (tok !== G.token || !d || typeof d !== "object") return;
    if (d.type === "hello") {
      const cur = G.conn;
      const cid = String(d.cid || "");
      const same = cid && cid === G.guestCid; // same friend back (refresh or new tab)
      const curAlive = !same && cur && cur !== conn && cur.open && Date.now() - G.lastSeen < 12000;
      if (curAlive) { try { conn.send({ type: "full" }); } catch {} setTimeout(() => { try { conn.close(); } catch {} }, 800); return; }
      if (cur && cur !== conn) {
        try { cur.send({ type: "replaced" }); } catch {}
        setTimeout(() => { try { cur.close(); } catch {} }, 800);
      }
      G.conn = conn; G.lastSeen = Date.now(); G.lastAck = 0; G.guestCid = cid;
      const guest = String(d.name || "Friend").slice(0, 16) || "Friend";
      if (!G.state) G.state = newState([G.name, guest], wicketsChoice(), 1); // friend calls the toss
      else G.state.names[1] = guest;
      G.screen = "game"; G.oppLeft = false;
      save(); broadcast(); render();
      return;
    }
    if (conn !== G.conn) return;
    G.lastSeen = Date.now();
    if (G.oppLeft) { G.oppLeft = false; render(); }
    if (d.type === "ping") send({ type: "pong" });
    else if (d.type === "action" && d.a && typeof d.a === "object") {
      const id = Number(d.id) || 0;
      if (id && id <= G.lastAck) { broadcast(); return; } // a re-sent copy we already handled
      G.lastAck = id;
      if (!hostApply(1, d.a)) broadcast(); // refused: still answer, so the friend's screen unlocks
    }
  });
  conn.on("close", () => {
    if (tok !== G.token || G.conn !== conn) return;
    G.conn = null; G.oppLeft = true; render();
  });
  conn.on("error", () => {});
}

// ----- Guest -----

function joinRoom(codeArg) {
  if (noPeerLib()) return;
  const el = document.getElementById("code");
  const code = parseCode(codeArg || (el ? el.value : ""));
  if (code.length !== 4) { G.error = "Enter the 4-letter room code."; render(); return; }
  const name = G.resumeName || myName();
  G.resumeName = "";
  cleanupPeer();
  newToken();
  G.mode = "guest"; G.me = 1; G.code = code; G.name = name; G.error = ""; G.seenSeq = -1;
  G.screen = "joining"; G.oppLeft = false;
  save();
  render();
  connectGuest();
}

function connectGuest() {
  const tok = G.token, code = G.code;
  try { G.peer && G.peer.destroy(); } catch {}
  G.conn = null;
  // Pick our own id: asking the free server for one is the step that fails when it's busy.
  const peer = new Peer(PEER_PREFIX + "g-" + Math.random().toString(36).slice(2, 12));
  G.peer = peer;
  const alive = () => tok === G.token && G.peer === peer;
  clearTimeout(G.joinTimer);
  G.joinTimer = setTimeout(() => { if (alive() && !(G.conn && G.conn.open)) guestFail("timeout"); }, 15000);

  peer.on("error", (e) => { if (alive() && !(G.conn && G.conn.open)) guestFail(e.type || "error"); });
  peer.on("open", () => {
    if (!alive()) return;
    const conn = peer.connect(PEER_PREFIX + code, { reliable: true });
    G.conn = conn;
    conn.on("open", () => {
      if (!alive() || G.conn !== conn) return;
      clearTimeout(G.joinTimer);
      G.actId = 0; G.waitId = 0; G.pending = null; G.tries = 0; G.reconnecting = false;
      G.lastSeen = Date.now();
      conn.send({ type: "hello", name: G.name, cid: CID });
    });
    conn.on("data", (d) => { if (alive() && G.conn === conn) onGuestData(d); });
    conn.on("close", () => { if (alive() && G.conn === conn) guestLost(); });
    conn.on("error", () => {});
  });
}

function onGuestData(d) {
  if (!d || typeof d !== "object") return;
  G.lastSeen = Date.now();
  if (d.type === "ping") { send({ type: "pong" }); return; }
  if (d.type === "full") { guestFail("full"); return; }
  if (d.type === "replaced") { goHome("This match is now open in another tab or window."); return; }
  if (d.type !== "state") return;
  const s = cleanState(d.s);
  if (!s) return;
  G.state = s;
  if (G.waitId && Number(d.ack) >= G.waitId) { G.waitId = 0; G.pending = null; }
  G.screen = "game"; G.oppLeft = false; G.error = "";
  render();
}

// Connection dropped mid-game: keep the scoreboard up and quietly try again.
function guestLost() {
  if (G.mode !== "guest") return;
  try { G.conn && G.conn.close(); } catch {}
  G.conn = null; G.oppLeft = true; G.waitId = 0; G.pending = null;
  if (!G.state) { guestFail("closed"); return; }
  scheduleReconnect();
}

function scheduleReconnect() {
  G.tries++;
  if (G.tries > 40) { G.reconnecting = false; render(); return; } // about two minutes
  G.reconnecting = true;
  clearTimeout(G.rcTimer);
  const tok = G.token;
  G.rcTimer = setTimeout(() => { if (tok === G.token) connectGuest(); }, 2500);
  render();
}

function retryConnect() { G.tries = 0; G.oppLeft = true; scheduleReconnect(); }

function guestFail(type) {
  clearTimeout(G.joinTimer);
  if (type === "full") {
    const code = G.code;
    goHome(`Room ${code} already has two players.`);
    return;
  }
  if (G.state) { G.oppLeft = true; scheduleReconnect(); return; } // mid-game: keep trying
  // The free matchmaking server sometimes refuses for a moment: retry quietly before giving up.
  if (type !== "peer-unavailable" && type !== "closed" && G.tries < 3) {
    G.tries++;
    const tok = G.token;
    clearTimeout(G.rcTimer);
    G.rcTimer = setTimeout(() => { if (tok === G.token) connectGuest(); }, 1500 * G.tries);
    return;
  }
  const code = G.code;
  const msg =
    type === "peer-unavailable" ? `Room ${code} not found. Check the code. Your friend must keep their page open.` :
    type === "timeout" ? `Couldn't reach room ${code}. Ask your friend to keep the page open, then try again.` :
    type === "closed" ? `Room ${code} closed the connection. Try again.` :
    "Couldn't connect. Check your internet and try again.";
  goHome(msg, code);
}

// Only trust the shape of what the other browser sends.
function cleanState(s) {
  if (!s || typeof s !== "object") return null;
  const PH = ["toss-call", "toss-throw", "toss-choice", "play", "over"];
  if (!PH.includes(s.phase)) return null;
  const num = (x) => (Number.isFinite(+x) ? Math.max(0, Math.floor(+x)) : 0);
  const die = (x) => { x = x | 0; return x >= 1 && x <= 6 ? x : 1; };
  const pi = (x) => (x === 0 || x === 1 ? x : null);
  const pair = (a, f) => [f(a && a[0]), f(a && a[1])];
  const L = s.last && typeof s.last === "object" ? s.last : null;
  const ends = ["chased", "innings", "allout"];
  return {
    phase: s.phase,
    names: pair(s.names, (n) => String(n == null ? "" : n).slice(0, 16) || "Player"),
    wickets: Math.min(10, Math.max(1, num(s.wickets) || 1)),
    caller: s.caller === 1 ? 1 : 0,
    call: s.call === "odd" || s.call === "even" ? s.call : null,
    tossWinner: pi(s.tossWinner), batting: pi(s.batting),
    innings: s.innings === 2 ? 2 : 1,
    score: pair(s.score, num), outs: pair(s.outs, num), balls: pair(s.balls, num),
    logs: pair(s.logs, (l) => (Array.isArray(l) ? l.slice(0, 2000).map((b) => (b === "W" ? "W" : String(die(b)))) : [])),
    target: s.target == null ? null : num(s.target),
    picks: pair(s.picks, (x) => !!x),
    last: L && ["toss", "start", "ball"].includes(L.kind) ? {
      kind: L.kind, picks: pair(L.picks, die), sum: num(L.sum), parity: L.parity === "odd" ? "odd" : "even",
      out: !!L.out, runs: num(L.runs), batter: pi(L.batter), end: ends.includes(L.end) ? L.end : undefined,
    } : null,
    winner: s.winner === -1 ? -1 : pi(s.winner),
    seq: num(s.seq),
  };
}

// Heartbeat: notice a friend who vanished without saying goodbye (closed tab, lost signal).
setInterval(() => {
  if ((G.mode !== "host" && G.mode !== "guest") || !G.conn || !G.conn.open) return;
  send({ type: "ping" });
  // A throw still unanswered after a few seconds may have been lost on the way: send it again.
  if (G.mode === "guest" && G.waitId && G.lastActMsg && G.lastActMsg.id === G.waitId) send(G.lastActMsg);
  if (Date.now() - G.lastSeen > 15000) {
    if (G.mode === "host") { if (!G.oppLeft) { G.oppLeft = true; render(); } }
    else guestLost();
  }
}, 4000);

function cleanupPeer() {
  try { G.conn && G.conn.close(); } catch {}
  try { G.peer && G.peer.destroy(); } catch {}
  G.conn = null; G.peer = null; G.state = null; G.pending = null; G.waitId = 0;
}

function goHome(error = "", code = "") {
  cleanupPeer();
  newToken();
  store.del("hc-game");
  G.screen = "home"; G.mode = null; G.error = error; G.oppLeft = false; G.lastCode = code;
  history.replaceState(null, "", location.pathname);
  render();
}

function inMatch() {
  return G.screen === "game" && G.state && G.state.phase !== "over";
}

async function shareInvite(btn) {
  const link = btn.dataset.link;
  const text = `Play hand cricket with me! Room ${G.code}`;
  if (navigator.share) {
    try { await navigator.share({ title: "Hand Cricket", text, url: link }); return; } catch (e) { if (e && e.name === "AbortError") return; }
  }
  copyText(link, btn);
}

function copyText(text, btn) {
  const done = () => { btn.textContent = "Copied!"; };
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(done, () => fallback());
  } else fallback();
  function fallback() {
    const t = document.createElement("textarea");
    t.value = text; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch {}
    t.remove();
    if (ok) done(); else btn.textContent = "Copy the link above";
  }
}

// ---------------- Rendering ----------------

const WICKET_OPTIONS = [1, 2, 3, 5, 10];
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function render() {
  if (G.screen === "home") return renderHome();
  if (G.screen === "lobby") return renderLobby();
  if (G.screen === "joining") {
    $app.innerHTML = `
      <h1 class="small">Hand Cricket</h1>
      <h2>Joining room ${esc(G.code)}</h2>
      <p class="pencil" role="status">Connecting to your friend…</p>
      <button class="text" data-a="home">Cancel</button>`;
    return;
  }
  renderGame();
}

function renderHome() {
  const code = G.lastCode || urlRoom;
  const invite = urlRoom && !G.error ? urlRoom : "";
  $app.innerHTML = `
    <h1>Hand Cricket</h1>
    <p class="lede">Throw a number from 1 to 6. If the bowler throws the same one, you're out.</p>
    ${G.error ? `<p class="err" role="alert">${esc(G.error)}</p>` : ""}
    ${invite ? `<p class="invited">You're invited to room <strong>${esc(invite)}</strong>. Write your name, then join.</p>` : ""}

    <div class="line"><label for="name">Name:</label><input type="text" id="name" maxlength="16" value="${esc(savedName())}" placeholder="write your name" autocomplete="nickname"></div>
    ${invite ? `<button class="ink" data-a="join">Join room ${esc(invite)}</button>` : ""}
    <fieldset class="circle-pick"><legend>Wickets:</legend>
      <div class="opts">${WICKET_OPTIONS.map((n) => `<label><input type="radio" name="wk" value="${n}" ${G.wickets === n ? "checked" : ""}><span>${n}</span></label>`).join("")}</div>
    </fieldset>

    <h2>Play a friend</h2>
    <p>Start a room and send your friend the link.</p>
    <button class="${invite ? "pen" : "ink"}" data-a="create">Start a room</button>
    <div class="join">
      <label for="code">Got a code?</label>
      <input type="text" id="code" placeholder="ABCD" value="${esc(code)}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go">
      <button class="pen" data-a="join">Join</button>
    </div>

    <h2>Practice</h2>
    <button class="pen" data-a="cpu">Play the computer</button>

    <h2>How to play</h2>
    <ol class="how">
      <li>Call odd or even, then both throw. The total decides the toss.</li>
      <li>The toss winner picks bat or bowl.</li>
      <li>Each ball, both throw 1 to 6 at once. Same number and the batter is out.</li>
      <li>Otherwise the batter scores what they threw. A thumb 👍 is 6.</li>
      <li>When the batter runs out of wickets, swap. Beat their score to win.</li>
    </ol>
    <p class="pencil">Tip: press 1 to 6 on your keyboard to throw. ${muteHtml()}</p>`;
}

function muteHtml() {
  const label = { desi: "Desi", classic: "Classic", off: "Off" }[Sound.mode];
  return `<button class="text mute" data-a="mute" title="Change sound: Desi, Classic or Off">Sound: ${label}</button>`;
}

function renderLobby() {
  const link = `${location.origin}${location.pathname}?room=${G.code}`;
  $app.innerHTML = `
    <h1 class="small">Hand Cricket</h1>
    <h2>Send this code to your friend</h2>
    <div class="bigcode" aria-label="Room code ${esc(G.code.split("").join(" "))}">${esc(G.code)}</div>
    <p class="invite">${esc(link)}</p>
    <div class="row">
      ${navigator.share ? `<button class="ink" data-a="share" data-link="${esc(link)}">Share invite</button>` : ""}
      <button class="${navigator.share ? "pen" : "ink"}" data-a="copy" data-link="${esc(link)}">Copy invite link</button>
    </div>
    <p class="${G.error ? "err" : "pencil"}" role="status">${G.error ? esc(G.error) : G.hostReady ? "Waiting for your friend to join. Keep this page open." : "Opening the room…"}</p>
    <button class="text" data-a="home">Cancel</button>`;
}

function teamHtml(s, i) {
  const playing = s.phase === "play";
  const batting = playing && s.batting === i;
  const hasBatted = s.balls[i] > 0 || batting;
  const name = esc(s.names[i]) + (i === G.me ? " (you)" : "");
  let meta = "yet to bat";
  if (hasBatted) meta = `${plural(s.balls[i], "ball")}${batting ? ", batting" : ""}`;
  else if (playing) meta = "bowling";
  return `<div class="team">
    <div class="name">${batting ? `<mark>${name}</mark>` : name}</div>
    <div class="score">${hasBatted ? `${s.score[i]}<span class="w">/${s.outs[i]}</span>` : "&ndash;"}</div>
    <div class="meta">${meta}</div>
  </div>`;
}

function callHtml(s) {
  const L = s.last, me = G.me, opp = 1 - me;
  if (!L) return { text: "", cls: "" };
  if (L.kind === "toss") {
    const who = s.tossWinner === me ? "You win the toss" : `${esc(s.names[opp])} wins the toss`;
    return { text: `${L.picks[0]} + ${L.picks[1]} = ${L.sum}, ${L.parity}. ${who}.`, cls: "" };
  }
  if (L.kind === "start") return { text: s.batting === me ? "You're batting first." : `${esc(s.names[s.batting])} is batting first.`, cls: "" };
  if (L.kind === "ball") {
    let text, cls = "";
    if (L.out) { text = `Out! Both threw ${L.picks[0]}.`; cls = "out"; }
    else if (L.runs === 6) { text = "<span>Six!</span>"; cls = "boundary"; }
    else if (L.runs === 4) { text = "<span>Four!</span>"; cls = "boundary"; }
    else text = `${plural(L.runs, "run")}`;
    if (L.end === "innings") text += ` Target ${s.target}.`;
    return { text, cls };
  }
  return { text: "", cls: "" };
}

function markHtml(n) {
  return n === 6 ? `6<sup>👍</sup>` : String(n);
}

function sheetHtml(s) {
  // The second-innings batter stays in s.batting once the match is over.
  const order = s.batting == null ? [] : s.innings === 2 ? [1 - s.batting, s.batting] : [s.batting];
  const parts = [];
  for (const i of order) {
    const balls = s.logs[i];
    if (!balls.length && !(s.phase === "play" && s.batting === i)) continue;
    const rows = [];
    let total = 0;
    const overs = Math.max(1, Math.ceil(balls.length / 6));
    for (let o = 0; o < overs; o++) {
      const slice = balls.slice(o * 6, o * 6 + 6);
      slice.forEach((b) => { if (b !== "W") total += +b; });
      const cells = [];
      for (let k = 0; k < 6; k++) {
        const b = slice[k];
        if (b == null) cells.push(`<span class="b"></span>`);
        else if (b === "W") cells.push(`<span class="b W"><span>W</span></span>`);
        else cells.push(`<span class="b r${b}">${b}</span>`);
      }
      rows.push(`<div class="over"><span class="ov" title="Over ${o + 1}">${o + 1}</span>${cells.join("")}<span class="tot">${slice.length ? `= ${total}` : ""}</span></div>`);
    }
    parts.push(`<h3>${esc(s.names[i])}${i === G.me ? " (you)" : ""} batting</h3>${rows.join("")}`);
  }
  return parts.length ? `<h2>Scoresheet</h2>${parts.join("")}` : "";
}

function renderGame() {
  const s = G.state;
  if (!s) return;
  const me = G.me, opp = 1 - me;
  const offline = G.mode === "guest" && (!G.conn || !G.conn.open);
  const myPicked = G.mode === "guest" ? (!!s.picks[me] || G.pending != null) : s.picks[me] != null;
  const oppPicked = !!s.picks[opp];
  const throwing = s.phase === "toss-throw" || s.phase === "play";
  const fresh = s.seq !== G.seenSeq;
  G.seenSeq = s.seq;
  playSounds(s);

  // Throw area: fists while waiting, numbers once both have thrown.
  const L = s.last;
  const showPicks = L && (L.kind === "ball" || L.kind === "toss") && !(throwing && myPicked);
  let arenaCls = "";
  if (throwing && myPicked) arenaCls = "shake";
  else if (showPicks && fresh) arenaCls = "reveal";
  if (showPicks && L.kind === "ball" && L.out) arenaCls += " out";
  const mine = showPicks ? markHtml(L.picks[me]) : null;
  const theirs = showPicks ? markHtml(L.picks[opp]) : null;
  const oppLabel = esc(s.names[opp]) + (throwing && !showPicks && oppPicked ? " has thrown" : "");
  const arena = `
    <div class="arena ${arenaCls}" aria-live="polite">
      <div class="throw"><span class="mark ${mine ? "" : "fist"}">${mine || "✊"}</span><div class="who">you</div></div>
      <div class="vs">vs</div>
      <div class="throw"><span class="mark ${theirs ? "" : "fist"}">${theirs || "✊"}</span><div class="who">${oppLabel}</div></div>
    </div>`;

  const call = callHtml(s);
  const lock = offline || (G.mode === "guest" && G.waitId) ? "disabled" : "";
  let prompt = "", controls = "";

  if (G.mode === "host" && G.error) {
    controls += `<p class="notice" role="alert">${esc(G.error)}</p>`;
  } else if (G.oppLeft && G.mode === "host") {
    controls += `<p class="notice" role="status">${esc(s.names[1])} isn't connected. They can rejoin with code ${esc(G.code)}${G.hostReady ? "" : " once the room reopens"}.</p>`;
  } else if (G.oppLeft && G.mode === "guest") {
    controls += G.reconnecting
      ? `<p class="notice" role="status">Lost the connection. Reconnecting to ${esc(s.names[0])}…</p>`
      : `<p class="notice" role="alert">Couldn't reconnect to ${esc(s.names[0])}. <button class="text" data-a="retry">Try again</button></p>`;
  }

  if (s.phase === "toss-call") {
    if (s.caller === me) {
      prompt = "Call the toss.";
      controls += `<div class="choices"><button class="ink" data-a="call" data-v="odd" ${lock}>Odd</button><button class="ink" data-a="call" data-v="even" ${lock}>Even</button></div>`;
    } else prompt = `${esc(s.names[opp])} is calling odd or even…`;
  } else if (throwing) {
    if (s.phase === "toss-throw") {
      prompt = `${s.caller === me ? "You" : esc(s.names[opp])} called ${s.call}. Throw for the toss.`;
    } else {
      prompt = s.batting === me ? "You're batting. Throw your shot." : "You're bowling. Guess their number.";
    }
    if (myPicked) prompt = `Waiting for ${esc(s.names[opp])} to throw…`;
    if (offline) prompt = "";
    controls += `<div class="picks" role="group" aria-label="Throw a number">${[1, 2, 3, 4, 5, 6].map((n) =>
      `<button class="finger" data-a="pick" data-v="${n}" ${myPicked || offline ? "disabled" : ""} aria-label="Throw ${n}">${n}${n === 6 ? "<small aria-hidden=\"true\">👍</small>" : ""}</button>`).join("")}</div>`;
  } else if (s.phase === "toss-choice") {
    if (s.tossWinner === me) {
      prompt = "Bat or bowl first?";
      controls += `<div class="choices"><button class="ink" data-a="choose" data-v="bat" ${lock}>Bat first</button><button class="pen" data-a="choose" data-v="bowl" ${lock}>Bowl first</button></div>`;
    } else prompt = `${esc(s.names[opp])} is choosing to bat or bowl…`;
  } else if (s.phase === "over") {
    const w = s.winner;
    let head, cls;
    if (w === -1) { head = "It's a tie"; cls = "win"; }
    else if (w === me) { head = "You win!"; cls = "win"; }
    else { head = `${esc(s.names[w])} wins`; cls = "lose"; }
    let how = "Scores level.";
    if (w >= 0) {
      const left = s.wickets - s.outs[w], margin = s.score[w] - s.score[1 - w];
      how = s.last.end === "chased" ? `Won with ${plural(left, "wicket")} left.` : `Won by ${plural(margin, "run")}.`;
    }
    controls += `<div class="result"><h2 class="${cls}">${head}</h2><p class="pencil">${how}</p>
      <button class="ink" data-a="rematch" ${G.oppLeft || lock ? "disabled" : ""}>Play again</button></div>`;
  }

  let chase = "";
  if (s.innings === 2 && s.phase === "play") {
    const need = s.target - s.score[s.batting];
    chase = `<p class="chase">${s.batting === me ? "You need" : `${esc(s.names[s.batting])} needs`} ${plural(need, "run")} to win.</p>`;
  }

  $app.innerHTML = `
    <div class="gamehead">
      <h1 class="small">Hand Cricket</h1>
      <span class="pencil">${G.mode === "cpu" ? "vs computer" : `room ${esc(G.code)}`}, ${plural(s.wickets, "wicket")}</span>
      ${muteHtml()}
      <button class="text" data-a="leave">Leave</button>
    </div>
    ${G.confirmLeave ? `<div class="confirm" role="alertdialog" aria-label="Leave this match?"><p>Leave this match? ${G.mode === "cpu" ? "The score will be lost." : "Your friend's game ends too."}</p>
      <div class="choices"><button class="pen" data-a="home">Yes, leave</button><button class="ink" data-a="stay">Keep playing</button></div></div>` : ""}
    <div class="board">${teamHtml(s, me)}${teamHtml(s, opp)}</div>
    ${chase}
    ${arena}
    <p class="call ${call.cls}">${call.text}</p>
    <p class="prompt">${prompt}</p>
    ${controls}
    ${sheetHtml(s)}`;
}

// ---------------- Sounds ----------------

// Play a sound when something new happens (not on the first draw, a refresh or a reconnect).
function playSounds(s) {
  const L = s.last, me = G.me, opp = 1 - me;
  const key = `${G.token}|${s.phase}|${s.innings}|${s.balls[0]}|${s.balls[1]}|${s.call}|${s.tossWinner}|${s.batting}|${s.caller}`;
  const oppPicked = !!s.picks[opp];
  const first = G.soundKey == null || G.soundKey.split("|")[0] !== String(G.token);
  const changed = key !== G.soundKey;
  const oppNow = oppPicked && !G.soundOpp;
  G.soundKey = key; G.soundOpp = oppPicked;
  if (first) return;
  if (!changed) { if (oppNow) Sound.play("click"); return; }
  if (s.phase === "over" && L && L.kind === "ball") {
    if (L.out) Sound.play("out"); else Sound.play("runs", L.runs);
    Sound.play(s.winner === -1 ? "tie" : s.winner === me ? "win" : "lose");
    return;
  }
  if (L && L.kind === "ball") {
    if (L.out) Sound.play("out");
    else if (L.runs >= 4) Sound.play("boundary", L.runs === 6);
    else Sound.play("runs", L.runs);
    if (L.end === "innings") Sound.play("innings");
    return;
  }
  if (L && L.kind === "toss" && s.phase === "toss-choice") { Sound.play("toss"); return; }
  Sound.play("click");
}

// ---------------- Events ----------------

$app.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-a]");
  if (!b || b.disabled) return;
  const a = b.dataset.a, v = b.dataset.v;
  switch (a) {
    case "cpu": return startCpu();
    case "create": return createRoom();
    case "join": return joinRoom(b.closest(".join") ? "" : urlRoom);
    case "home": return goHome();
    case "leave":
      if (inMatch()) { G.confirmLeave = true; render(); $app.querySelector('[data-a="stay"]')?.focus(); return; }
      return goHome();
    case "stay": G.confirmLeave = false; return render();
    case "retry": return retryConnect();
    case "share": return shareInvite(b);
    case "copy": return copyText(b.dataset.link, b);
    case "call": return act({ type: "call", choice: v });
    case "pick": Sound.play("throw"); return act({ type: "pick", n: parseInt(v, 10) });
    case "mute": Sound.cycle(); return render();
    case "choose": return act({ type: "choose", bat: v === "bat" });
    case "rematch": return act({ type: "rematch" });
  }
});

$app.addEventListener("change", (e) => {
  if (e.target.name === "wk") G.wickets = parseInt(e.target.value, 10);
});

$app.addEventListener("input", (e) => {
  if (e.target.id !== "code") return;
  const v = parseCode(e.target.value);
  if (v !== e.target.value) e.target.value = v;
});

$app.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "code") joinRoom();
  if (e.key === "Enter" && e.target.id === "name" && urlRoom) joinRoom(urlRoom);
});

document.addEventListener("keydown", (e) => {
  if (G.screen !== "game" || e.target.tagName === "INPUT") return;
  if (e.key === "Escape" && G.confirmLeave) { G.confirmLeave = false; render(); return; }
  // Ignore held keys (auto-repeat would throw the next ball) and browser shortcuts like Cmd+1.
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^[1-6]$/.test(e.key)) {
    const btn = $app.querySelector(`button[data-a="pick"][data-v="${e.key}"]`);
    if (btn && !btn.disabled) btn.click();
  }
});

// Pick up where this tab left off after a refresh.
function boot() {
  const saved = store.get("hc-game");
  if (saved && saved.mode === "cpu" && saved.state && saved.state.phase) { G.wickets = saved.wickets || G.wickets; return startCpu(saved.state); }
  if (saved && saved.mode === "host" && saved.code) {
    if (typeof Peer === "undefined") return render();
    G.wickets = saved.wickets || G.wickets; G.name = saved.name || "";
    const r = startHost({ code: saved.code, state: saved.state && saved.state.phase ? saved.state : null, resuming: true });
    G.guestCid = saved.guestCid || ""; save();
    return r;
  }
  if (saved && saved.mode === "guest" && saved.code) { G.resumeName = saved.name || ""; return joinRoom(saved.code); }
  render();
}
boot();
