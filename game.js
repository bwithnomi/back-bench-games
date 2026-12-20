// Hand Cricket — play vs computer, or online with a friend (through free public relays, see relay.js).
// Rules: both players throw 1–6 at the same time. Same number = batter OUT.
// Different = batter scores the number they threw. 👍 thumb = 6, like in school.
// House rules (chosen before a match): an overs limit, a fist that counts as 0
// (the batter's fist scores the bowler's number), and no same number three times in a row.

const PEER_PREFIX = "hand-cricket-school-v1-";

// ---------------- Game engine (pure, used by host / local) ----------------

const DEFAULT_RULES = { overs: 0, zero: false, norepeat: false };
const OVER_OPTIONS = [0, 1, 2, 5];
const MILESTONES = ["hattrick", "duck", "century", "fifty", "lastball"]; // in order of importance
const rid = () => Math.random().toString(36).slice(2, 10);

function newState(names, wickets, caller, rules) {
  return {
    phase: "toss-call", // toss-call → toss-throw → toss-choice → play → over
    names, wickets, caller,
    rules: { ...DEFAULT_RULES, ...(rules || {}) },
    call: null, tossWinner: null,
    batting: null, innings: 1,
    score: [0, 0], outs: [0, 0], balls: [0, 0],
    logs: [[], []],
    hist: [[], []], // each player's last two throws, for the no-three-in-a-row rule
    target: null,
    picks: [null, null],
    last: null, winner: null,
    seq: 0,
    mid: rid(), // match id, so a finished match is only counted once in the records
  };
}

// Older saved matches don't have the newer fields.
function fixState(s) {
  if (!s) return s;
  s.rules = { ...DEFAULT_RULES, ...(s.rules || {}) };
  if (!Array.isArray(s.hist)) s.hist = [[], []];
  if (!s.mid) s.mid = rid();
  return s;
}

const lowest = (s) => (s.rules && s.rules.zero ? 0 : 1);

// The number this player isn't allowed to throw right now (no same number three times in a row).
function banned(s, p) {
  if (!s.rules || !s.rules.norepeat || s.phase !== "play") return null;
  const h = s.hist[p] || [];
  return h.length >= 2 && h[h.length - 1] === h[h.length - 2] ? h[h.length - 1] : null;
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
      if (s.picks[p] != null || !Number.isInteger(a.n) || a.n < lowest(s) || a.n > 6 || a.n === banned(s, p)) return null;
      s.picks[p] = a.n;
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
      { const n = newState(s.names, s.wickets, 1 - s.caller, s.rules); n.seq = s.seq + 1; return n; }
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
  const out = picks[0] === picks[1];
  // With the fist rule, a batter's fist (0) scores whatever the bowler threw.
  const runs = out ? 0 : picks[bat] === 0 ? picks[bowl] : picks[bat];
  const before = s.score[bat];
  let sinceWicket = 0;
  for (let i = s.logs[bat].length - 1; i >= 0 && s.logs[bat][i] !== "W"; i--) sinceWicket += +s.logs[bat][i];

  s.balls[bat]++;
  if (out) s.outs[bat]++; else s.score[bat] += runs;
  s.logs[bat].push(out ? "W" : String(runs));
  for (const p of [0, 1]) { s.hist[p].push(picks[p]); if (s.hist[p].length > 2) s.hist[p].shift(); }

  const ms = [];
  if (out && s.logs[bat].length >= 3 && s.logs[bat].slice(-3).every((b) => b === "W")) ms.push("hattrick");
  if (out && sinceWicket === 0) ms.push("duck");
  if (!out && Math.floor(s.score[bat] / 100) > Math.floor(before / 100)) ms.push("century");
  else if (!out && Math.floor(s.score[bat] / 50) > Math.floor(before / 50)) ms.push("fifty");
  s.last = { kind: "ball", picks, out, runs, batter: bat, ms };

  const lastBall = !!s.rules.overs && s.balls[bat] >= s.rules.overs * 6;
  if (s.innings === 2 && s.score[bat] >= s.target) {
    s.phase = "over"; s.winner = bat; s.last.end = "chased";
    if (lastBall) ms.push("lastball");
    return;
  }
  const allOut = s.outs[bat] >= s.wickets;
  if (allOut || lastBall) {
    if (s.innings === 1) {
      s.innings = 2; s.target = s.score[bat] + 1; s.batting = bowl; s.last.end = "innings";
    } else {
      s.phase = "over";
      s.winner = s.score[bat] === s.target - 1 ? -1 : bowl; // -1 = tie
      s.last.end = allOut ? "allout" : "overs";
      if (lastBall && s.target - 1 - s.score[bat] <= 3) ms.push("lastball"); // a close finish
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
  rules: { overs: 0, zero: false, norepeat: false }, // house rules for new matches
  cpuLevel: "sneaky", cpuPrev: {},
  rk: null, rkTok: -1,  // the result currently on screen
  count: null,          // "Ek, do, teen" countdown before a result is shown
  slam: null, shown: null, bubble: null, recNote: null,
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
// House rules and the computer's level are remembered between visits.
(() => {
  const r = store.get("hc-rules", "localStorage") || {};
  G.rules = { overs: OVER_OPTIONS.includes(r.overs) ? r.overs : 0, zero: r.zero === true, norepeat: r.norepeat === true };
  if ([1, 2, 3, 5, 10].includes(r.wickets)) G.wickets = r.wickets;
  G.cpuLevel = store.get("hc-cpu", "localStorage") === "easy" ? "easy" : "sneaky";
})();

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
  G.count = null; G.slam = null; G.shown = null; G.bubble = null; G.teaseOpen = false;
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
  const ballsBefore = G.state.balls[0] + G.state.balls[1];
  const next = apply(G.state, p, a);
  if (!next) return false;
  if (G.mode === "cpu" && next.last && next.last.kind === "ball" && next.balls[0] + next.balls[1] > ballsBefore) cpuLearn(next.last);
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
// Easy throws at random. Sneaky remembers which numbers you like (overall and after each number)
// and uses that: it guesses your shot when bowling and avoids your favourite balls when batting.

const MEM_KEY = "hc-cpu-mem";
function cpuMem() {
  const m = store.get(MEM_KEY, "localStorage");
  const ok = (a) => Array.isArray(a) && a.length === 7;
  if (m && ok(m.bat) && ok(m.bowl) && m.tbat && m.tbowl) return m;
  return { bat: Array(7).fill(0), bowl: Array(7).fill(0), tbat: {}, tbowl: {} };
}

function cpuLearn(L) {
  const role = L.batter === 0 ? "bat" : "bowl";
  const n = L.picks[0], m = cpuMem();
  m[role][n] += 1;
  const prev = G.cpuPrev[role];
  if (prev != null) {
    const t = m["t" + role];
    if (!Array.isArray(t[prev]) || t[prev].length !== 7) t[prev] = Array(7).fill(0);
    t[prev][n] += 1;
  }
  G.cpuPrev[role] = n;
  // Fade old habits so it keeps up when you change.
  if (m[role].reduce((a, b) => a + b, 0) > 150) m[role] = m[role].map((x) => x * 0.8);
  store.set(MEM_KEY, m, "localStorage");
}

// How likely the human is to throw each number next, in this role.
function humanOdds(s, role) {
  const m = cpuMem(), lo = lowest(s);
  const f = m[role], prev = G.cpuPrev[role];
  const t = prev != null && Array.isArray(m["t" + role][prev]) ? m["t" + role][prev] : null;
  const sum = (a) => a.slice(lo).reduce((x, y) => x + y, 0);
  const ft = sum(f), tt = t ? sum(t) : 0;
  const odds = Array(7).fill(0);
  for (let n = lo; n <= 6; n++) {
    odds[n] = 1 + (ft ? (6 * f[n]) / ft : 0) * Math.min(1, ft / 12) + (tt ? (4 * t[n]) / tt : 0) * Math.min(1, tt / 6);
  }
  const b = banned(s, 0);
  if (b != null) odds[b] = 0;
  const total = odds.reduce((x, y) => x + y, 0);
  return odds.map((x) => x / total);
}

function pickWeighted(opts, w) {
  const t = w.reduce((a, b) => a + b, 0);
  if (!(t > 0)) return opts[Math.floor(Math.random() * opts.length)];
  let r = Math.random() * t;
  for (let i = 0; i < opts.length; i++) { r -= w[i]; if (r <= 0) return opts[i]; }
  return opts[opts.length - 1];
}

function cpuPick(s) {
  const lo = lowest(s), ban = banned(s, 1);
  const opts = [];
  for (let n = lo; n <= 6; n++) if (n !== ban) opts.push(n);
  if (G.cpuLevel === "easy" || s.phase !== "play" || Math.random() < 0.25) return opts[Math.floor(Math.random() * opts.length)];
  if (s.batting === 0) {
    // Bowling: throw where the human's shot is likely to be.
    const p = humanOdds(s, "bat");
    return pickWeighted(opts, opts.map((n) => p[n] * p[n]));
  }
  // Batting: go for runs, but stay away from the balls the human likes to bowl.
  const p = humanOdds(s, "bowl");
  const need = s.innings === 2 ? s.target - s.score[1] : Infinity;
  const value = opts.map((n) => Math.min(n === 0 ? 3.5 : n, need + 0.5) * (1 - p[n]) - p[n] * 5);
  const top = Math.max(...value);
  return pickWeighted(opts, value.map((v) => Math.exp((v - top) * 0.7)));
}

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
    later(450, { type: "pick", n: cpuPick(s) });
  else if (s.phase === "toss-choice" && s.tossWinner === c) later(900, { type: "choose", bat: Math.random() < 0.5 });
}

// The computer has a mouth on it.
function cpuBanter(s) {
  const L = s.last;
  if (G.mode !== "cpu" || !L || L.kind !== "ball" || s.phase === "over") return;
  const tok = G.token, say = (i, chance) => {
    if (Math.random() < chance) setTimeout(() => { if (tok === G.token) showBubble(1, i); }, 1300);
  };
  if (L.out && L.batter === 0) say(4, 0.45);            // got you out: "Hehe!"
  else if (!L.out && L.batter === 1 && L.runs === 6) say(0, 0.4); // hit a six: "Chal oye!"
  else if (!L.out && L.batter === 0 && L.runs === 6) say(3, 0.3); // you hit a six: "Kya baat hai!"
}

function startCpu(state) {
  cleanupPeer();
  newToken();
  G.mode = "cpu"; G.me = 0; G.error = ""; G.oppLeft = false; G.code = null;
  G.cpuPrev = {};
  G.name = state ? state.names[0] : myName();
  G.state = state ? fixState(state) : newState([G.name, "Computer"], wicketsChoice(), 0, G.rules);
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
      if (!G.state) G.state = newState([G.name, guest], wicketsChoice(), 1, G.rules); // friend calls the toss
      else G.state.names[1] = guest;
      G.screen = "game"; G.oppLeft = false;
      save(); broadcast(); render();
      return;
    }
    if (conn !== G.conn) return;
    G.lastSeen = Date.now();
    if (G.oppLeft) { G.oppLeft = false; render(); }
    if (d.type === "ping") send({ type: "pong" });
    else if (d.type === "tease") hearTease(1, d.i);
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
  if (d.type === "tease") { hearTease(0, d.i); return; }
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
  const hand = (x) => { x = Number(x); return Number.isInteger(x) && x >= 0 && x <= 6 ? x : 1; };
  const R = s.rules && typeof s.rules === "object" ? s.rules : {};
  const pi = (x) => (x === 0 || x === 1 ? x : null);
  const pair = (a, f) => [f(a && a[0]), f(a && a[1])];
  const L = s.last && typeof s.last === "object" ? s.last : null;
  const ends = ["chased", "innings", "allout", "overs"];
  return {
    phase: s.phase,
    names: pair(s.names, (n) => String(n == null ? "" : n).slice(0, 16) || "Player"),
    wickets: Math.min(10, Math.max(1, num(s.wickets) || 1)),
    caller: s.caller === 1 ? 1 : 0,
    rules: { overs: Math.min(20, num(R.overs)), zero: R.zero === true, norepeat: R.norepeat === true },
    hist: pair(s.hist, (h) => (Array.isArray(h) ? h.slice(-2).map(hand) : [])),
    mid: String(s.mid || "").replace(/[^a-z0-9]/gi, "").slice(0, 16),
    call: s.call === "odd" || s.call === "even" ? s.call : null,
    tossWinner: pi(s.tossWinner), batting: pi(s.batting),
    innings: s.innings === 2 ? 2 : 1,
    score: pair(s.score, num), outs: pair(s.outs, num), balls: pair(s.balls, num),
    logs: pair(s.logs, (l) => (Array.isArray(l) ? l.slice(0, 2000).map((b) => (b === "W" ? "W" : String(die(b)))) : [])),
    target: s.target == null ? null : num(s.target),
    picks: pair(s.picks, (x) => !!x),
    last: L && ["toss", "start", "ball"].includes(L.kind) ? {
      kind: L.kind, picks: pair(L.picks, hand), ms: Array.isArray(L.ms) ? L.ms.filter((m) => MILESTONES.includes(m)).slice(0, 5) : [], sum: num(L.sum), parity: L.parity === "odd" ? "odd" : "even",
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
const TEASES = ["Chal oye!", "Aaja, aaja!", "Bach gaya!", "Kya baat hai!", "Hehe!"];
const COUNT_WORDS = ["Ek!", "Do!", "Teen!"];
const STAMPS = {
  hattrick: ["Hat-trick!", "three wickets in a row"],
  duck: ["Anda!", "out for a duck"],
  century: ["Century!", ""],
  fifty: ["Fifty!", ""],
  lastball: ["Last ball!", ""],
};
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const overs = (b) => `${Math.floor(b / 6)}.${b % 6}`;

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

// ----- hands, drawn like a ballpoint sketch -----
// 0 = fist, 1–4 = that many fingers, 5 = open hand, 6 = thumbs up.
function handSVG(n) {
  if (n === 6) {
    // Thumbs up: a sideways fist, curled fingers stacked on the left, thumb on top.
    let curls = "";
    for (const y of [50, 66, 82, 98]) curls += `<rect x="22" y="${y}" width="38" height="15" rx="7.5"/>`;
    return `<svg class="hand" viewBox="0 0 100 120" aria-hidden="true"><g>` +
      `<rect x="40" y="4" width="17" height="56" rx="8.5"/>` +
      `<path d="M36 48 L70 48 Q82 48 82 62 L82 100 Q82 114 68 114 L36 114 Z"/>${curls}` +
      `<path d="M44 12 Q48.5 9 53 12" stroke-width="2.4"/></g></svg>`;
  }
  const F = [[24, 16], [38, 7], [52, 11], [66, 22]];
  const up = n >= 1 && n <= 5 ? Math.min(n, 4) : 0;
  let back = "", front = "";
  if (n === 5) back = `<rect x="4" y="50" width="14" height="40" rx="7" transform="rotate(-38 18 88)"/>`;
  const palm = `<path d="M20 58 Q20 50 28 50 L76 50 Q82 50 82 58 L82 94 Q82 114 60 114 L42 114 Q20 114 20 94 Z"/>`;
  F.forEach(([x, top], i) => {
    front += i < up
      ? `<rect x="${x}" y="${top}" width="13" height="${60 - top}" rx="6.5"/>`
      : `<rect x="${x}" y="40" width="13" height="22" rx="6.5"/>`;
  });
  if (n !== 5) front += `<path d="M21 84 Q36 70 58 72 Q66 73 63 80 Q46 82 22 96"/>`;
  return `<svg class="hand" viewBox="0 0 100 120" aria-hidden="true"><g>${back}${palm}${front}</g></svg>`;
}

// ----- margin doodles -----
const DOODLES = [
  `<svg viewBox="0 0 40 90"><path d="M17 4h6v22l4 5v46q0 8-7 8t-7-8V31l4-5z"/><path d="M20 34v44"/><circle cx="33" cy="12" r="5"/><path d="M28 20l-6 8M36 20l-2 6"/></svg>`,
  `<svg viewBox="0 0 44 80"><path d="M10 26v50M22 26v50M34 26v50M8 24h12"/><path d="M24 18l10-8M30 22l8-2"/><circle cx="40" cy="8" r="3"/></svg>`,
  `<svg viewBox="0 0 44 44"><path d="M22 3l5 13 14 1-11 9 4 14-12-8-12 8 4-14L3 17l14-1z"/></svg>`,
  `<svg viewBox="0 0 44 70"><path d="M10 6h24v14q0 14-12 14T10 20zM10 10H4q0 10 8 12M34 10h6q0 10-8 12M22 34v14M12 58h20l-2-10H14z"/></svg>`,
];
function doodlesHtml() {
  return `<div class="doodles" aria-hidden="true">${DOODLES.map((d, i) => `<span style="top:${170 + i * 330}px">${d}</span>`).join("")}</div>`;
}

function todayLine() {
  const d = new Date(), p = (n) => String(n).padStart(2, "0");
  return `Date: ${p(d.getDate())}/${p(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`;
}

// ----- home -----
function circlePick(name, legend, options, current, label = (o) => o) {
  return `<fieldset class="circle-pick"><legend>${legend}</legend>
    <div class="opts">${options.map((o) => `<label><input type="radio" name="${name}" value="${o}" ${current === o ? "checked" : ""}><span>${label(o)}</span></label>`).join("")}</div>
  </fieldset>`;
}
function tickBox(name, checked, text) {
  return `<label class="tick"><input type="checkbox" name="${name}" ${checked ? "checked" : ""}><span class="box" aria-hidden="true"></span><span>${text}</span></label>`;
}

function renderHome() {
  const code = G.lastCode || urlRoom;
  const invite = urlRoom && !G.error ? urlRoom : "";
  const R = G.rules;
  $app.innerHTML = `
    ${doodlesHtml()}
    <p class="dateline pencil">${todayLine()}</p>
    <h1>Hand Cricket</h1>
    <p class="lede">Throw a number from 1 to 6. If the bowler throws the same one, you're out.</p>
    ${G.error ? `<p class="err" role="alert">${esc(G.error)}</p>` : ""}
    ${invite ? `<p class="invited">You're invited to room <strong>${esc(invite)}</strong>. Write your name, then join.</p>` : ""}

    <div class="line name-line"><label for="name">Name:</label><input type="text" id="name" maxlength="16" value="${esc(savedName())}" placeholder="write your name" autocomplete="nickname"></div>
    ${invite ? `<button class="ink" data-a="join">Join room ${esc(invite)}</button><p class="pencil">Your friend's house rules apply.</p>` : ""}

    <h2>House rules</h2>
    ${circlePick("wk", "Wickets:", WICKET_OPTIONS, G.wickets)}
    ${circlePick("ov", "Overs:", OVER_OPTIONS, R.overs, (o) => (o ? o : "no limit"))}
    ${tickBox("zero", R.zero, "Fist counts as 0. A batter's fist scores the bowler's number.")}
    ${tickBox("norepeat", R.norepeat, "No throwing the same number three times in a row.")}

    <h2>Play a friend</h2>
    <p>Start a room and send your friend the link.</p>
    <button class="${invite ? "pen" : "ink"}" data-a="create">Start a room</button>
    <div class="join">
      <label for="code">Got a code?</label>
      <input type="text" id="code" placeholder="ABCD" value="${esc(code)}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go">
      <button class="pen" data-a="join">Join</button>
    </div>

    <h2>Practice</h2>
    ${circlePick("lvl", "Computer:", ["easy", "sneaky"], G.cpuLevel)}
    <p class="pencil">Sneaky remembers the numbers you like to throw.</p>
    <button class="pen" data-a="cpu">Play the computer</button>

    ${recordHtml()}

    <h2>How to play</h2>
    <ol class="how">
      <li>Call odd or even, then both throw. The total decides the toss.</li>
      <li>The toss winner picks bat or bowl.</li>
      <li>Each ball, both throw 1 to 6 at once. Same number and the batter is out.</li>
      <li>Otherwise the batter scores what they threw. A thumb 👍 is 6.</li>
      <li>When the batter runs out of wickets or overs, swap. Beat their score to win.</li>
    </ol>
    <p class="pencil">Press 1 to 6 on your keyboard to throw. If a teacher walks in, tap Teacher! during a match, and tap the page number to come back. ${muteHtml()}</p>`;
}

function muteHtml() {
  const label = { desi: "Desi", classic: "Classic", off: "Off" }[Sound.mode];
  return `<button class="text mute" data-a="mute" title="Change sound: Desi, Classic or Off">Sound: ${label}</button>`;
}

// ----- records, kept in this browser -----
function records() {
  const r = store.get("hc-records", "localStorage");
  if (r && typeof r === "object" && r.h2h && Array.isArray(r.mids)) return r;
  return { played: 0, won: 0, lost: 0, tied: 0, best: null, sixes: 0, h2h: {}, mids: [] };
}

function recordMatch(s) {
  if (!s.mid) return null;
  if (G.recNote && G.recNote.mid === s.mid) return G.recNote;
  const r = records();
  if (r.mids.includes(s.mid)) return null;
  const me = G.me, vs = s.names[1 - me];
  const res = s.winner === -1 ? "t" : s.winner === me ? "w" : "l";
  r.played++;
  r[{ w: "won", l: "lost", t: "tied" }[res]]++;
  const h = r.h2h[vs] || (r.h2h[vs] = { w: 0, l: 0, t: 0 });
  h[res]++;
  r.sixes += s.logs[me].filter((b) => b === "6").length;
  const newBest = s.score[me] > 0 && (!r.best || s.score[me] > r.best.score);
  if (newBest) r.best = { score: s.score[me], vs };
  r.mids = [...r.mids, s.mid].slice(-40);
  const names = Object.keys(r.h2h);
  if (names.length > 30) delete r.h2h[names[0]];
  store.set("hc-records", r, "localStorage");
  G.recNote = { mid: s.mid, newBest: newBest && r.played > 1, h: { ...h }, vs };
  return G.recNote;
}

function tallyText(h, vs) {
  return `You ${h.w}, ${esc(vs)} ${h.l}${h.t ? `, ${plural(h.t, "tie")}` : ""}`;
}

function recordHtml() {
  const r = records();
  if (!r.played) return "";
  const rivals = Object.entries(r.h2h)
    .sort((a, b) => (b[1].w + b[1].l + b[1].t) - (a[1].w + a[1].l + a[1].t))
    .slice(0, 4);
  return `<h2>Your record</h2>
    <p>${r.played} ${r.played === 1 ? "match" : "matches"}: ${r.won} won, ${r.lost} lost${r.tied ? `, ${r.tied} tied` : ""}.
    ${r.best ? `Best score ${r.best.score}, against ${esc(r.best.vs)}.` : ""} ${r.sixes ? `${plural(r.sixes, "six")} hit.` : ""}</p>
    <ul class="rivals">${rivals.map(([vs, h]) => `<li>Against ${esc(vs)}: ${tallyText(h, vs)}</li>`).join("")}</ul>`;
}

// ----- lobby -----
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
    <p class="pencil">House rules: ${rulesText({ wickets: G.wickets, rules: G.rules })}.</p>
    <p class="${G.error ? "err" : "pencil"}" role="status">${G.error ? esc(G.error) : G.hostReady ? "Waiting for your friend to join. Keep this page open." : "Opening the room…"}</p>
    <button class="text" data-a="home">Cancel</button>`;
}

function rulesText(s) {
  const r = s.rules || DEFAULT_RULES, bits = [plural(s.wickets, "wicket")];
  if (r.overs) bits.push(plural(r.overs, "over"));
  if (r.zero) bits.push("fist is 0");
  if (r.norepeat) bits.push("no triples");
  return bits.join(", ");
}

// ----- game -----
function teamHtml(s, i) {
  const playing = s.phase === "play";
  const batting = playing && s.batting === i;
  const hasBatted = s.balls[i] > 0 || batting;
  const name = esc(s.names[i]) + (i === G.me ? " (you)" : "");
  let meta = "yet to bat";
  if (hasBatted) meta = (s.rules.overs ? `${overs(s.balls[i])} of ${plural(s.rules.overs, "over")}` : plural(s.balls[i], "ball")) + (batting ? ", batting" : "");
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
    const bat = L.batter;
    if (L.out) { text = `Out! Both threw ${L.picks[0]}.`; cls = "out"; }
    else if (L.runs === 6) { text = "<span>Six!</span>"; cls = "boundary"; }
    else if (L.runs === 4) { text = "<span>Four!</span>"; cls = "boundary"; }
    else text = `${plural(L.runs, "run")}`;
    const add = (t) => { text += (/[.!]<?\/?\w*>?$/.test(text) ? " " : ". ") + t; };
    if (!L.out && L.picks[bat] === 0) add("The fist scores the bowler's number.");
    if (L.end === "innings") add(`Innings over. Target ${s.target}.`);
    return { text, cls };
  }
  return { text: "", cls: "" };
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
    const n = Math.max(1, Math.ceil(balls.length / 6));
    for (let o = 0; o < n; o++) {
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

// Which result is on screen; a new one gets the "Ek, do, teen" countdown before it's shown.
function resultKey(s) {
  const L = s.last;
  if (!L || (L.kind !== "ball" && L.kind !== "toss")) return null;
  return `${s.mid}|${s.innings}|${s.balls[0]}|${s.balls[1]}|${L.kind}|${s.tossWinner}`;
}

function startCount(rk) {
  const tok = G.token;
  G.count = { rk, step: 0 };
  Sound.play("tick", 0);
  const step = (n) => setTimeout(() => {
    if (tok !== G.token || !G.count || G.count.rk !== rk) return;
    if (n < 3) { G.count.step = n; Sound.play("tick", n); }
    else { G.count = null; G.slam = rk; }
    render();
  }, n * 270);
  step(1); step(2); step(3);
}

function bubbleHtml(who) {
  return G.bubble && G.bubble.who === who ? `<span class="bubble" role="status">${esc(TEASES[G.bubble.i])}</span>` : "";
}

function renderGame() {
  const s = G.state;
  if (!s) return;
  const me = G.me, opp = 1 - me;
  const offline = G.mode === "guest" && (!G.conn || !G.conn.open);
  const myPicked = G.mode === "guest" ? (!!s.picks[me] || G.pending != null) : s.picks[me] != null;
  const oppPicked = !!s.picks[opp];
  const throwing = s.phase === "toss-throw" || s.phase === "play";

  // Countdown: a fresh result waits for "Ek, do, teen" (not on the first draw, a refresh or a reconnect).
  const rk = resultKey(s);
  if (rk !== G.rk) {
    const firstDraw = G.rkTok !== G.token;
    G.rk = rk; G.rkTok = G.token;
    if (rk && !firstDraw) { if (reduceMotion()) G.slam = rk; else startCount(rk); }
  }
  const counting = !!(G.count && G.count.rk === rk);
  const slam = !counting && G.slam === rk && rk != null;
  if (slam) G.slam = null;
  // While counting, show the scoreboard as it was, so the result isn't spoiled.
  const view = counting && G.shown ? G.shown : s;
  if (!counting) { G.shown = s; playSounds(s); }
  if (s.phase === "over" && !counting) recordMatch(s);

  // Throw area: fists while waiting or counting, hands once both have thrown.
  const L = s.last;
  const showPicks = !counting && L && (L.kind === "ball" || L.kind === "toss") && !(throwing && myPicked);
  let arenaCls = "";
  if (counting) arenaCls = "count";
  else if (throwing && myPicked) arenaCls = "shake";
  else if (showPicks && slam) arenaCls = "reveal";
  if (showPicks && L.kind === "ball" && L.out) arenaCls += " out";
  const oppLabel = esc(s.names[opp]) + (throwing && !showPicks && !counting && oppPicked ? " has thrown" : "");
  const handBox = (who, n, label) => `
    <div class="throw ${who}">${bubbleHtml(who === "mine" ? me : opp)}
      <span class="mark ${n == null ? "fist" : ""}">${handSVG(n == null ? 0 : n)}${n == null ? "" : `<span class="num">${n}</span>`}</span>
      <div class="who">${label}</div>
    </div>`;
  const top = showPicks && L.kind === "ball" ? MILESTONES.find((m) => (L.ms || []).includes(m)) : null;
  const stamp = top ? `<div class="stamp ${slam ? "in" : ""}" role="status">${STAMPS[top][0]}${STAMPS[top][1] ? `<small>${STAMPS[top][1]}</small>` : ""}</div>` : "";
  const arena = `
    <div class="arena ${arenaCls}" aria-live="polite">
      ${handBox("mine", showPicks ? L.picks[me] : null, "you")}
      <div class="vs">vs</div>
      ${handBox("them", showPicks ? L.picks[opp] : null, oppLabel)}
      ${stamp}
    </div>`;

  const call = counting ? { text: `<span class="cnt">${COUNT_WORDS[G.count.step]}</span>`, cls: "counting" } : callHtml(s);
  const lock = offline || counting || (G.mode === "guest" && G.waitId) ? "disabled" : "";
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

  if (counting && s.phase === "over") {
    // the result waits for the count
  } else if (s.phase === "toss-call") {
    if (s.caller === me) {
      prompt = "Call the toss.";
      controls += `<div class="choices"><button class="ink" data-a="call" data-v="odd" ${lock}>Odd</button><button class="ink" data-a="call" data-v="even" ${lock}>Even</button></div>`;
    } else prompt = `${esc(s.names[opp])} is calling odd or even…`;
  } else if (throwing || (counting && s.phase === "toss-choice")) {
    if (s.phase === "toss-throw") prompt = `${s.caller === me ? "You" : esc(s.names[opp])} called ${s.call}. Throw for the toss.`;
    else if (s.phase === "play") prompt = s.batting === me ? "You're batting. Throw your shot." : "You're bowling. Guess their number.";
    if (myPicked && throwing) prompt = `Waiting for ${esc(s.names[opp])} to throw…`;
    if (offline || counting) prompt = "";
    const ban = banned(s, me);
    const nums = [];
    for (let n = lowest(s); n <= 6; n++) nums.push(n);
    controls += `<div class="picks" style="--n:${nums.length}" role="group" aria-label="Throw a number">${nums.map((n) => {
      const off = myPicked || offline || counting || n === ban;
      const why = n === ban ? ` title="Not three times in a row"` : "";
      return `<button class="finger ${n === ban ? "banned" : ""}" data-a="pick" data-v="${n}" ${off ? "disabled" : ""}${why} aria-label="Throw ${n}${n === 0 ? ", fist" : ""}${n === ban ? ", not allowed: three in a row" : ""}">${handSVG(n)}<span>${n}</span></button>`;
    }).join("")}</div>`;
    if (ban != null && !myPicked && !counting) controls += `<p class="pencil rule-note">You can't throw ${ban} a third time in a row.</p>`;
  } else if (s.phase === "toss-choice") {
    if (s.tossWinner === me) {
      prompt = "Bat or bowl first?";
      controls += `<div class="choices"><button class="ink" data-a="choose" data-v="bat" ${lock}>Bat first</button><button class="pen" data-a="choose" data-v="bowl" ${lock}>Bowl first</button></div>`;
    } else prompt = `${esc(s.names[opp])} is choosing to bat or bowl…`;
  } else if (s.phase === "over") {
    controls += resultHtml(s, lock);
  }

  let chase = "";
  if (view.innings === 2 && view.phase === "play") {
    const need = view.target - view.score[view.batting];
    const left = view.rules.overs ? view.rules.overs * 6 - view.balls[view.batting] : 0;
    chase = `<p class="chase">${view.batting === me ? "You need" : `${esc(view.names[view.batting])} needs`} ${plural(need, "run")}${left ? ` off ${plural(left, "ball")}` : ""} to win.</p>`;
  }

  const canTease = (G.mode === "cpu" || (!offline && !G.oppLeft && G.conn && G.conn.open));
  const teases = !canTease ? "" : G.teaseOpen
    ? `<div class="teases" role="group" aria-label="Say something to ${esc(s.names[opp])}">${TEASES.map((t, i) => `<button class="tease" data-a="tease" data-v="${i}">${t}</button>`).join("")}<button class="text say" data-a="say" aria-expanded="true">close</button></div>`
    : `<div class="teases"><button class="text say" data-a="say" aria-expanded="false">Say something to ${esc(s.names[opp])}</button></div>`;
  // The full house rules, under the play area rather than crowding the header.
  const r = s.rules, extra = r.overs || r.zero || r.norepeat || G.mode === "cpu";
  const rulesLine = extra ? `<p class="pencil rules-line">House rules: ${rulesText(s)}.${G.mode === "cpu" ? ` Computer: ${G.cpuLevel}.` : ""}</p>` : "";

  $app.innerHTML = `
    <div class="gamehead">
      <h1 class="small">Hand Cricket</h1>
      <span class="pencil">${G.mode === "cpu" ? "vs computer" : `room ${esc(G.code)}`}, ${plural(s.wickets, "wicket")}</span>
      <span class="tools">${muteHtml()}<button class="text" data-a="teacher" title="Hide the game behind a maths page">Teacher!</button><button class="leave" data-a="leave">Leave</button></span>
    </div>
    ${G.confirmLeave ? `<div class="confirm" role="alertdialog" aria-label="Leave this match?"><p>Leave this match? ${G.mode === "cpu" ? "The score will be lost." : "Your friend's game ends too."}</p>
      <div class="choices"><button class="pen" data-a="home">Yes, leave</button><button class="ink" data-a="stay">Keep playing</button></div></div>` : ""}
    <div class="board">${teamHtml(view, me)}${teamHtml(view, opp)}</div>
    ${chase}
    ${arena}
    <p class="call ${call.cls}">${call.text}</p>
    <p class="prompt">${prompt}</p>
    ${controls}
    ${teases}
    ${rulesLine}
    ${sheetHtml(view)}`;
}

function resultHtml(s, lock) {
  const me = G.me, w = s.winner;
  let head, cls;
  if (w === -1) { head = "It's a tie"; cls = "win"; }
  else if (w === me) { head = "You win!"; cls = "win"; }
  else { head = `${esc(s.names[w])} wins`; cls = "lose"; }
  let how = "Scores level.";
  if (w >= 0) {
    const left = s.wickets - s.outs[w], margin = s.score[w] - s.score[1 - w];
    how = s.last.end === "chased" ? `Won with ${plural(left, "wicket")} left.` : `Won by ${plural(margin, "run")}.`;
  }
  const note = G.recNote && G.recNote.mid === s.mid ? G.recNote : null;
  const trophy = w === me ? `<span class="trophy" aria-hidden="true">${DOODLES[3]}</span>` : "";
  return `<div class="result">${trophy}<h2 class="${cls}">${head}</h2><p class="pencil">${how}</p>
    ${note && note.newBest ? `<p class="best">Your best score ever: ${s.score[me]}!</p>` : ""}
    ${note ? `<p class="pencil">Head to head: ${tallyText(note.h, note.vs)}.</p>` : ""}
    <div class="choices">
      <button class="ink" data-a="rematch" ${G.oppLeft || lock ? "disabled" : ""}>Play again</button>
      <button class="pen" data-a="card">${navigator.canShare ? "Share scorecard" : "Save scorecard"}</button>
    </div></div>`;
}

// ----- teases -----
function tease(i) {
  if (!(i >= 0 && i < TEASES.length) || Date.now() - (G.lastTease || 0) < 1500) return;
  G.lastTease = Date.now();
  G.teaseOpen = false;
  showBubble(G.me, i);
  if (G.mode === "host" || G.mode === "guest") send({ type: "tease", i });
  else if (G.mode === "cpu" && Math.random() < 0.5) {
    const tok = G.token, back = [0, 1, 4][Math.floor(Math.random() * 3)];
    setTimeout(() => { if (tok === G.token) showBubble(1, back); }, 1400);
  }
}

function hearTease(who, i) {
  i = Number(i);
  if (!Number.isInteger(i) || i < 0 || i >= TEASES.length || Date.now() - (G.lastHeard || 0) < 800) return;
  G.lastHeard = Date.now();
  showBubble(who, i);
}

function showBubble(who, i) {
  const id = (G.bubble ? G.bubble.id : 0) + 1, tok = G.token;
  G.bubble = { who, i, id };
  Sound.play("tease", i);
  render();
  setTimeout(() => { if (G.token === tok && G.bubble && G.bubble.id === id) { G.bubble = null; render(); } }, 2600);
}

// ----- scorecard picture -----
function cardLine(s) {
  const w = s.winner;
  if (w !== -1 && w !== 0 && w !== 1) return `${s.names[0]} vs ${s.names[1]} at hand cricket`;
  if (w === -1) return `${s.names[0]} and ${s.names[1]} tied at hand cricket!`;
  const l = 1 - w, margin = s.score[w] - s.score[l], left = s.wickets - s.outs[w];
  return `${s.names[w]} beat ${s.names[l]} at hand cricket by ${s.last.end === "chased" ? plural(left, "wicket") : plural(margin, "run")}!`;
}

async function drawCard(s) {
  try { await Promise.all([document.fonts.load("700 60px Kalam"), document.fonts.load("400 30px Kalam")]); } catch {}
  const W = 1080, H = 1350, L = 54, M = 150;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  const ink = "#1d3b8f", red = "#c0282d", pencil = "#5d6573", hi = "#ffe14d";
  g.fillStyle = "#2c4a7c"; g.fillRect(0, 0, W, H);
  // A page torn out of the exercise book.
  g.save();
  g.beginPath(); g.moveTo(44, 70);
  for (let x = 44; x <= W - 44; x += 22) g.lineTo(x, 58 + Math.random() * 16);
  g.lineTo(W - 44, H - 50); g.lineTo(44, H - 50); g.closePath();
  g.shadowColor = "rgba(0,0,0,.3)"; g.shadowBlur = 30; g.shadowOffsetY = 8;
  g.fillStyle = "#f2f5f9"; g.fill();
  g.restore();
  g.save(); g.clip();
  g.strokeStyle = "#bfd0e8"; g.lineWidth = 2;
  for (let y = 4 * L; y < H - 50; y += L) { g.beginPath(); g.moveTo(44, y); g.lineTo(W - 44, y); g.stroke(); }
  g.strokeStyle = "#d65a5a"; g.lineWidth = 3;
  g.beginPath(); g.moveTo(M - 30, 60); g.lineTo(M - 30, H - 50); g.stroke();
  g.restore();

  const text = (t, x, y, { size = 34, bold = false, color = ink, align = "left" } = {}) => {
    g.font = `${bold ? 700 : 400} ${size}px Kalam, cursive`; g.fillStyle = color; g.textAlign = align;
    g.fillText(t, x, y);
    return g.measureText(t).width;
  };
  const tw = text("Hand Cricket", M, 4 * L - 10, { size: 76, bold: true });
  g.strokeStyle = red; g.lineWidth = 3;
  for (const dy of [6, 14]) { g.beginPath(); g.moveTo(M, 4 * L + dy); g.lineTo(M + tw, 4 * L + dy); g.stroke(); }
  text(todayLine(), W - 80, 3 * L - 30, { size: 30, color: pencil, align: "right" });

  // Headline, wrapped onto the ruled lines.
  const words = cardLine(s).split(" ");
  let line = "", y = 6 * L - 10;
  g.font = "700 46px Kalam, cursive";
  for (const wd of words) {
    if (g.measureText(line + wd).width > W - M - 90 && line) { text(line.trim(), M, y, { size: 46, bold: true }); y += L; line = ""; }
    line += wd + " ";
  }
  text(line.trim(), M, y, { size: 46, bold: true });

  const order = s.batting == null ? [0, 1] : [1 - s.batting, s.batting];
  let row = Math.round((y + 10) / L) + 2;
  for (const i of order) {
    text(`${s.names[i]} batting`, M, row * L - 12, { size: 38, bold: true });
    text(`${s.score[i]}`, W - 170, row * L - 12, { size: 52, bold: true, align: "right" });
    text(`/${s.outs[i]}`, W - 166, row * L - 12, { size: 52, bold: true, color: red });
    row++;
    const balls = s.logs[i], maxRows = 4, nOv = Math.ceil(balls.length / 6);
    for (let o = 0; o < Math.min(nOv, maxRows); o++) {
      const yb = row * L;
      if (o === maxRows - 1 && nOv > maxRows) {
        text(`… and ${plural(balls.length - o * 6, "more ball")}`, M + 10, yb - 14, { size: 30, color: pencil });
        row++; break;
      }
      balls.slice(o * 6, o * 6 + 6).forEach((b, k) => {
        const x = M + k * 72;
        if (b === "4" || b === "6") { g.fillStyle = hi; g.fillRect(x + 4, yb - L + 8, 64, L - 14); }
        if (b === "W") {
          g.strokeStyle = red; g.lineWidth = 3; g.beginPath(); g.arc(x + 36, yb - 24, 20, 0, Math.PI * 2); g.stroke();
          text("W", x + 36, yb - 13, { size: 28, bold: true, color: red, align: "center" });
        } else text(b, x + 36, yb - 12, { size: 34, bold: true, align: "center" });
      });
      row++;
    }
    row++;
  }
  // Fill the rest of the page: the match's milestone stamps and a trophy for the winner.
  const bandTop = row * L - 20, bandBottom = H - 140, room = bandBottom - bandTop;
  const stamps = matchStamps(s);
  if (room > 110) {
    const tScale = Math.min(3.2, (room - 30) / 66);
    let tx = W - 110;
    if ((s.winner === 0 || s.winner === 1) && tScale > 1.2) {
      const d = DOODLES[3].match(/d="([^"]+)"/)[1];
      g.save();
      g.translate(W - 120 - 44 * tScale, bandBottom - 66 * tScale - 30);
      g.scale(tScale, tScale);
      g.strokeStyle = ink; g.lineWidth = 2.4 / tScale * 1.6; g.lineJoin = "round"; g.lineCap = "round";
      g.stroke(new Path2D(d));
      g.restore();
      text(s.names[s.winner], W - 120 - 22 * tScale, bandBottom - 8, { size: 30, bold: true, align: "center" });
      tx = W - 160 - 44 * tScale;
    }
    let sx = M + 10, sy = bandTop + 70;
    stamps.slice(0, 6).forEach(([word, who]) => {
      g.font = "700 40px Kalam, cursive";
      const w = Math.max(g.measureText(word).width, 120) + 40;
      if (sx + w > tx) { sx = M + 10; sy += 120; }
      if (sy > bandBottom - 20) return;
      g.save();
      g.translate(sx + w / 2, sy); g.rotate(-0.13 + (sx % 3) * 0.04);
      g.strokeStyle = red; g.lineWidth = 4;
      g.beginPath(); g.ellipse(0, 4, w / 2, 46, 0, 0, Math.PI * 2); g.stroke();
      text(word, 0, 6, { size: 40, bold: true, color: red, align: "center" });
      text(who, 0, 36, { size: 22, color: red, align: "center" });
      g.restore();
      sx += w + 30;
    });
  }
  text("Play me at hand-cricket-school.vercel.app", M, H - 90, { size: 32, color: pencil });
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error("no image"))), "image/png"));
}

// Milestones across the whole match, worked out from the scoresheet.
function matchStamps(s) {
  const out = [];
  for (const i of [0, 1]) {
    let since = 0, total = 0, run = 0;
    for (const b of s.logs[i]) {
      if (b === "W") {
        run++;
        if (since === 0) out.push(["Anda!", s.names[i]]);
        if (run === 3) out.push(["Hat-trick!", s.names[1 - i]]);
        since = 0;
      } else {
        run = 0;
        const before = total; total += +b; since += +b;
        if (Math.floor(total / 100) > Math.floor(before / 100)) out.push(["Century!", s.names[i]]);
        else if (Math.floor(total / 50) > Math.floor(before / 50)) out.push(["Fifty!", s.names[i]]);
      }
    }
    const sixes = s.logs[i].filter((b) => b === "6").length;
    if (sixes >= 3) out.push([`${sixes} sixes`, s.names[i]]);
  }
  if (s.last && (s.last.ms || []).includes("lastball")) out.push(["Last ball!", "what a finish"]);
  // The same stamp for the same player once, with a count: "Anda! ×3".
  const merged = [];
  for (const [word, who] of out) {
    const m = merged.find((x) => x[0] === word && x[1] === who);
    if (m) m[2]++; else merged.push([word, who, 1]);
  }
  return merged.map(([word, who, n]) => [n > 1 ? `${word} ×${n}` : word, who]);
}

async function shareCard(btn) {
  const s = G.state;
  if (!s || s.phase !== "over") return;
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = "Drawing…";
  try {
    const blob = await drawCard(s);
    const file = new File([blob], "hand-cricket-scorecard.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text: cardLine(s), title: "Hand Cricket" }); btn.textContent = label; btn.disabled = false; return; }
      catch (e) { if (e && e.name === "AbortError") { btn.textContent = label; btn.disabled = false; return; } }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    btn.textContent = "Saved!";
  } catch {
    btn.textContent = "Couldn't draw it";
  }
  btn.disabled = false;
}

// ----- teacher! -----
function toggleTeacher(on) {
  let el = document.getElementById("teacher");
  if (!on) {
    if (el) el.remove();
    Sound.hush = false;
    document.title = "Hand Cricket";
    $app.querySelector('[data-a="teacher"]')?.focus();
    return;
  }
  if (el) return;
  Sound.hush = true;
  document.title = "Maths homework";
  el = document.createElement("div");
  el.id = "teacher";
  el.innerHTML = `<div class="page">
    <p class="dateline pencil">${todayLine()}</p>
    <h1 class="small">Mathematics</h1>
    <h2>Exercise 6.3: Simplify</h2>
    <ol class="sums">
      <li>3x + 5x − 2x = 6x <i>✓</i></li>
      <li>4(a + 3) − 2a = 4a + 12 − 2a = 2a + 12 <i>✓</i></li>
      <li>12y² ÷ 3y = 4y <i>✓</i></li>
      <li>7m − (2m − 5) = 7m − 2m + 5 = 5m + 5 <i>✓</i></li>
    </ol>
    <h2>Exercise 6.4: Solve for x</h2>
    <ol class="sums">
      <li>2x + 7 = 19, so 2x = 12, so x = 6 <i>✓</i></li>
      <li>5x − 3 = 2x + 9, so 3x = 12, so x = 4 <i>✓</i></li>
      <li>x/3 + 4 = 9, so x/3 = 5, so x = 15 <i>✓</i></li>
    </ol>
    <p class="remark">Good work! ★</p>
    <button class="pageno" data-a="back" aria-label="Back to the game">47</button></div>`;
  el.addEventListener("click", (e) => { if (e.target.closest('[data-a="back"]')) toggleTeacher(false); });
  document.body.appendChild(el);
  el.tabIndex = -1;
  el.focus({ preventScroll: true });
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
  const ms = L && L.kind === "ball" ? MILESTONES.find((m) => (L.ms || []).includes(m)) : null;
  if (s.phase === "over" && L && L.kind === "ball") {
    if (L.out) Sound.play("out"); else Sound.play("runs", L.runs);
    const close = ms === "lastball";
    if (close) Sound.play("milestone", "lastball", 0.5);
    Sound.play(s.winner === -1 ? "tie" : s.winner === me ? "win" : "lose", close ? 1.5 : 0.25);
    return;
  }
  if (L && L.kind === "ball") {
    if (L.out) Sound.play("out");
    else if (L.runs >= 4) Sound.play("boundary", L.runs === 6);
    else Sound.play("runs", L.runs);
    if (ms) Sound.play("milestone", ms, L.runs >= 4 || L.out ? 0.95 : 0.2);
    if (L.end === "innings") Sound.play("innings");
    cpuBanter(s);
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
    case "tease": return tease(parseInt(v, 10));
    case "say": G.teaseOpen = !G.teaseOpen; render(); return $app.querySelector(G.teaseOpen ? ".tease" : ".say")?.focus();
    case "teacher": return toggleTeacher(true);
    case "card": return shareCard(b);
  }
});

$app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.name === "wk") G.wickets = parseInt(t.value, 10);
  else if (t.name === "ov") G.rules.overs = parseInt(t.value, 10);
  else if (t.name === "zero") G.rules.zero = t.checked;
  else if (t.name === "norepeat") G.rules.norepeat = t.checked;
  else if (t.name === "lvl") { G.cpuLevel = t.value === "easy" ? "easy" : "sneaky"; store.set("hc-cpu", G.cpuLevel, "localStorage"); return; }
  else return;
  store.set("hc-rules", { ...G.rules, wickets: G.wickets }, "localStorage");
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
  if (document.getElementById("teacher")) {
    if (e.key === "Escape") toggleTeacher(false);
    return; // nothing reaches the game while the maths page is up
  }
  if (G.screen !== "game" || e.target.tagName === "INPUT") return;
  if (e.key === "Escape" && G.confirmLeave) { G.confirmLeave = false; render(); return; }
  // Ignore held keys (auto-repeat would throw the next ball) and browser shortcuts like Cmd+1.
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^[0-6]$/.test(e.key)) {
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
    const r = startHost({ code: saved.code, state: saved.state && saved.state.phase ? fixState(saved.state) : null, resuming: true });
    G.guestCid = saved.guestCid || ""; save();
    return r;
  }
  if (saved && saved.mode === "guest" && saved.code) { G.resumeName = saved.name || ""; return joinRoom(saved.code); }
  render();
}
boot();
