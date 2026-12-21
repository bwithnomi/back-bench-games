// Hand Cricket — play vs computer, or online with a friend (through free public relays, see relay.js).
// Rules: both players throw 1–6 at the same time. Same number = batter OUT.
// Different = batter scores the number they threw. 👍 thumb = 6, like in school.
// House rules (chosen before a match): an overs limit, a fist that counts as 0
// (the batter's fist scores the bowler's number), and no same number three times in a row.

const PEER_PREFIX = "hand-cricket-school-v1-";

// ---------------- Game engine (pure, used by host / local) ----------------

const DEFAULT_RULES = { overs: 0, zero: false, norepeat: false };
const OVER_OPTIONS = [0, 1, 2, 5];
const MILESTONES = ["calledit", "hattrick", "duck", "century", "fifty", "lastball"]; // in order of importance
const CALLS = 3; // wicket calls each bowler gets per match
const NICKS = ["Anda King", "Chhakka Sahab", "Tail-ender Sahab"];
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
    calls: [CALLS, CALLS], // "Bola tha na": wicket calls left
    pcall: [false, false], // a call made with this ball's throw (secret until the reveal)
    called: [0, 0],        // calls that came true
    nick: [null, null],    // nicknames earned in the last match
  };
}

// Older saved matches don't have the newer fields.
function fixState(s) {
  if (!s) return s;
  s.rules = { ...DEFAULT_RULES, ...(s.rules || {}) };
  if (!Array.isArray(s.hist)) s.hist = [[], []];
  if (!s.mid) s.mid = rid();
  if (!Array.isArray(s.calls)) s.calls = [CALLS, CALLS];
  if (!Array.isArray(s.pcall)) s.pcall = [false, false];
  if (!Array.isArray(s.called)) s.called = [0, 0];
  if (!Array.isArray(s.nick)) s.nick = [null, null];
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
      if (a.call === true && s.phase === "play" && p !== s.batting && s.calls[p] > 0) s.pcall[p] = true;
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
      { const n = newState(s.names, s.wickets, 1 - s.caller, s.rules); n.seq = s.seq + 1; n.nick = earnedNicks(s); return n; }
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
  const called = !!s.pcall[bowl];
  s.pcall = [false, false];
  if (called) s.calls[bowl]--;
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
  if (out && called) { ms.push("calledit"); s.called[bowl]++; }
  if (out && s.logs[bat].length >= 3 && s.logs[bat].slice(-3).every((b) => b === "W")) ms.push("hattrick");
  if (out && sinceWicket === 0) ms.push("duck");
  if (!out && Math.floor(s.score[bat] / 100) > Math.floor(before / 100)) ms.push("century");
  else if (!out && Math.floor(s.score[bat] / 50) > Math.floor(before / 50)) ms.push("fifty");
  s.last = { kind: "ball", picks, out, runs, batter: bat, ms, called };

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

// Nicknames a finished match gives out, carried into the rematch.
function earnedNicks(s) {
  return [0, 1].map((i) => {
    if (s.phase !== "over") return null;
    let since = 0, duck = false;
    for (const b of s.logs[i]) { if (b === "W") { if (since === 0) duck = true; since = 0; } else since += +b; }
    const sixes = s.logs[i].filter((b) => b === "6").length >= 3;
    if (sixes && s.winner === i) return NICKS[1]; // a winner's sixes beat their duck
    if (duck) return NICKS[0];
    if (sixes) return NICKS[1];
    if (s.winner === 1 - i) return NICKS[2];
    return null;
  });
}

// Hide the opponent's pending pick (and any wicket call) before sending state to the guest.
function sanitize(s) { return { ...s, picks: s.picks.map((x) => x != null), pcall: [false, false] }; }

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
  callArmed: false, myCall: false, // "Bola tha na": a wicket call for the next throw
  nudgeLvl: 0, waitKey: "", waitAt: 0, cpuNudged: 0, lastNudge: 0,
  sledge: null,                    // red-pen line written on the loser's page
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
  G.callArmed = false; G.myCall = false; G.nudgeLvl = 0; G.cpuNudged = 0; G.sledge = null;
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
    later(450, { type: "pick", n: cpuPick(s), call: G.cpuLevel === "sneaky" && s.phase === "play" && s.batting === 0 && s.calls[c] > 0 && Math.random() < 0.15 });
  else if (s.phase === "toss-choice" && s.tossWinner === c) later(900, { type: "choose", bat: Math.random() < 0.5 });
}

// The computer has a mouth on it.
function cpuBanter(s) {
  const L = s.last;
  if (G.mode !== "cpu" || !L || L.kind !== "ball" || s.phase === "over") return;
  const tok = G.token, pickOf = (a) => a[Math.floor(Math.random() * a.length)];
  const say = (keys, chance) => {
    if (Math.random() < chance) { const k = pickOf(keys); setTimeout(() => { if (tok === G.token) sayPhrase(1, k); }, 1300); return true; }
  };
  let said = false;
  if (L.out && L.batter === 0) said = say(["nikal", "pavilion", "hehe", "tata"], 0.5);
  else if (!L.out && L.batter === 1 && L.runs === 6) said = say(["oye", "hehe"], 0.4);
  else if (!L.out && L.batter === 0 && L.runs >= 4) said = say(["tukka", "kyabaat", "dikha"], 0.35);
  // Now and then it bluffs about its next throw.
  if (!said && s.phase === "play" && Math.random() < 0.12) {
    const n = lowest(s) + Math.floor(Math.random() * (7 - lowest(s)));
    setTimeout(() => { if (tok === G.token) showBubble(1, bluffText(n), ["tease", "bluff" + n]); }, 1700);
  }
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
    else if (hearFun(1, d)) return;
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
  G.joinTimer = setTimeout(() => { if (alive() && !(G.conn && G.conn.open)) guestFail("timeout"); }, 50000);
  if (G.screen === "joining") { G.joinSlow = false; setTimeout(() => { if (alive() && G.screen === "joining") { G.joinSlow = true; render(); } }, 6000); }

  peer.on("error", (e) => { if (alive() && !(G.conn && G.conn.open)) guestFail(e.type || "error"); });
  peer.on("open", () => {
    if (!alive()) return;
    // Keep knocking for a while: the friend who sent the link may still be in WhatsApp.
    const conn = peer.connect(PEER_PREFIX + code, { reliable: true, wait: 45000 });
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
  if (hearFun(0, d)) return;
  if (d.type !== "state") return;
  const s = cleanState(d.s);
  if (!s) return;
  if (G.state && s.mid === G.state.mid && s.seq < G.state.seq) return; // an older copy arriving late
  const same = G.screen === "game" && !G.oppLeft && !G.error && G.state && s.seq === G.state.seq && s.mid === G.state.mid
    && s.picks[0] === G.state.picks[0] && s.picks[1] === G.state.picks[1];
  G.state = s;
  const acked = G.waitId && Number(d.ack) >= G.waitId;
  if (acked) { G.waitId = 0; G.pending = null; }
  if (same && !acked) return; // a repeat of what's on screen: no need to redraw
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
  if (G.tries > 4) { G.reconnecting = false; render(); return; } // each try knocks for up to 45s: about 4 minutes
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
      out: !!L.out, runs: num(L.runs), batter: pi(L.batter), called: !!L.called, end: ends.includes(L.end) ? L.end : undefined,
    } : null,
    winner: s.winner === -1 ? -1 : pi(s.winner),
    seq: num(s.seq),
    calls: pair(s.calls, (x) => Math.min(CALLS, num(x))), pcall: [false, false],
    called: pair(s.called, num),
    nick: pair(s.nick, (x) => (NICKS.includes(x) ? x : null)),
  };
}

// Heartbeat: notice a friend who vanished without saying goodbye (closed tab, lost signal).
setInterval(() => {
  if ((G.mode !== "host" && G.mode !== "guest") || !G.conn || !G.conn.open) return;
  send({ type: "ping" });
  // The host repeats the current state, so one lost message can't leave the friend stuck.
  if (G.mode === "host" && G.state && !G.oppLeft) broadcast();
  // A throw still unanswered after a few seconds may have been lost on the way: send it again.
  if (G.mode === "guest" && G.waitId && G.lastActMsg && G.lastActMsg.id === G.waitId) send(G.lastActMsg);
  if (Date.now() - G.lastSeen > 15000) {
    if (G.mode === "host") { if (!G.oppLeft) { G.oppLeft = true; render(); } }
    else guestLost();
  }
}, 4000);

// ----- Add to Home Screen -----
const Install = { prompt: null };
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); Install.prompt = e; if (G.screen === "home") render(); });
addEventListener("appinstalled", () => { Install.prompt = null; if (G.screen === "home") render(); });
function installHtml() {
  if (standalone()) return "";
  if (Install.prompt) return `<p><button class="text" data-a="install">Add to Home Screen</button> <span class="pencil">opens like an app, and works offline against the computer</span></p>`;
  const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (iOS) return `<p class="pencil">Keep it like an app: tap Share, then Add to Home Screen.</p>`;
  return "";
}
function installApp() {
  const p = Install.prompt;
  if (!p) return;
  Install.prompt = null;
  p.prompt();
  (p.userChoice || Promise.resolve()).finally(() => { if (G.screen === "home") render(); });
}
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}

// ----- keep the screen on, and pick up where we left off after switching apps -----
const Wake = { lock: null, asking: false };
function syncWake() {
  const want = (G.screen === "lobby" || G.screen === "joining" || G.screen === "game") && document.visibilityState === "visible";
  if (!("wakeLock" in navigator)) return;
  if (want && !Wake.lock && !Wake.asking) {
    Wake.asking = true;
    navigator.wakeLock.request("screen").then((l) => {
      Wake.asking = false; Wake.lock = l;
      l.addEventListener("release", () => { if (Wake.lock === l) Wake.lock = null; });
      if (!(G.screen === "lobby" || G.screen === "joining" || G.screen === "game")) { Wake.lock = null; l.release().catch(() => {}); }
    }).catch(() => { Wake.asking = false; }); // e.g. battery saver: carry on without it
  } else if (!want && Wake.lock) {
    const l = Wake.lock; Wake.lock = null; l.release().catch(() => {});
  }
}

function backInFront() {
  if (document.visibilityState !== "visible") return;
  syncWake();
  if (!online()) return;
  if (window.relayWake) relayWake();
  if (G.mode === "host") {
    if (G.conn && G.conn.open) { send({ type: "ping" }); if (G.state) broadcast(); }
    return;
  }
  // Guest: if the line went quiet while we were away, knock again right now.
  const quiet = !G.conn || !G.conn.open || Date.now() - G.lastSeen > 6000;
  if (G.screen === "joining") { G.tries = 0; connectGuest(); }
  else if (G.state && quiet) { G.tries = 0; G.oppLeft = true; clearTimeout(G.rcTimer); G.reconnecting = true; render(); connectGuest(); }
  else if (G.conn && G.conn.open) send({ type: "ping" });
}
document.addEventListener("visibilitychange", backInFront);
addEventListener("pageshow", backInFront);
addEventListener("online", () => { backInFront(); if (G.screen === "home") render(); });
addEventListener("offline", () => { if (G.screen === "home") render(); });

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
  const text = `Hand cricket khelega? Room ${G.code}`;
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
// Teases, with the recorded clip each one plays.
const PHRASES = {
  oye: "Chal oye!", aaja: "Aaja, aaja!", bachgaya: "Bach gaya!", kyabaat: "Kya baat hai!", hehe: "Hehe!",
  nikal: "Chal nikal!", pavilion: "Pavilion jao!", tata: "Ta-ta bye bye!", tukka: "Tukka tha!",
  dikha: "Ek baar aur kar ke dikha!", bachke: "Ab bach ke dikha!", darr: "Darr gaya?", daal: "Daal na!",
  bas: "Bas itna hi?", practice: "Ghar ja ke practice kar!", badla: "Badla lunga!", agli: "Agli baar dekhna!",
  jaldi: "Jaldi kar!",
};
const OLD_TEASES = ["oye", "aaja", "bachgaya", "kyabaat", "hehe"]; // what older versions send
const bluffText = (n) => `Main ${n === 0 ? "mutthi" : n} daalunga!`;
const CPU_SLEDGES = ["Ghar ja ke practice kar!", "Phir aana, bachche!", "Computer se panga? Hehe!"];
const COUNT_WORDS = ["Ek!", "Do!", "Teen!"];
const STAMPS = {
  calledit: ["Bola tha na!", "called the wicket"],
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
  syncWake();
  if (G.screen === "home") {
    renderHome();
    if (!D.played) { D.played = true; setTimeout(() => runDemo(false), 500); }
    return;
  }
  if (G.screen === "lobby") return renderLobby();
  if (G.screen === "joining") {
    $app.innerHTML = `
      <h1 class="small">Hand Cricket</h1>
      <h2>Joining room ${esc(G.code)}</h2>
      <p class="pencil" role="status">${G.joinSlow
        ? `Waiting for your friend to open the game. If they just sent you the link, they may still be in WhatsApp. Wrong code? Cancel and check it.`
        : "Connecting to your friend…"}</p>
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
    <p class="dateline runline pencil"><a class="runhead" href="./">Back Bench, page 1</a><span>${todayLine()}</span></p>
    <h1>Hand Cricket</h1>
    ${demoHtml()}
    <p class="lede">Both throw 1 to 6 at once. Different numbers, the batter scores. Same number, out!</p>
    ${G.error ? `<p class="err" role="alert">${esc(G.error)}</p>` : ""}
    ${invite ? `<p class="invited">You're invited to room <strong>${esc(invite)}</strong>. Write your name, then join.</p>` : ""}

    <div class="line name-line"><label for="name">Name:</label><input type="text" id="name" maxlength="16" value="${esc(savedName())}" placeholder="write your name" autocomplete="nickname"></div>
    ${invite ? `<button class="ink" data-a="join">Join room ${esc(invite)}</button><p class="pencil">Your friend's house rules apply.</p>` : ""}

    <details class="rules-box" ${G.rulesOpen ? "open" : ""}>
      <summary><span class="h">House rules:</span> <span class="sum">${rulesText({ wickets: G.wickets, rules: R })}</span> <span class="chg pencil">${G.rulesOpen ? "done" : "change"}</span></summary>
      ${circlePick("wk", "Wickets:", WICKET_OPTIONS, G.wickets)}
      ${circlePick("ov", "Overs:", OVER_OPTIONS, R.overs, (o) => (o ? o : "no limit"))}
      ${tickBox("zero", R.zero, "Fist counts as 0. A batter's fist scores the bowler's number.")}
      ${tickBox("norepeat", R.norepeat, "No throwing the same number three times in a row.")}
    </details>

    <h2>Play a friend</h2>
    <p>Start a room and send your friend the link.</p>
    ${navigator.onLine === false ? `<p class="pencil" role="status">You're offline. Play the computer until you're back online.</p>` : ""}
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

    <details class="how-box">
    <summary>How to play</summary>
    <ol class="how">
      <li>Call odd or even, then both throw. The total decides the toss.</li>
      <li>The toss winner picks bat or bowl.</li>
      <li>Each ball, both throw 1 to 6 at once. Same number and the batter is out.</li>
      <li>Otherwise the batter scores what they threw. A thumbs up <span class="inline-hand" aria-hidden="true">${handSVG(6)}</span> is 6.</li>
      <li>When the batter runs out of wickets or overs, swap. Beat their score to win.</li>
    </ol>
    <p class="pencil">Press 1 to 6 on your keyboard to throw. Teacher coming? Tap Teacher! in a match, then the page number to come back.</p>
    </details>
    <p class="pencil sound-line">${muteHtml()}</p>
    <p class="other-game">Also on the back bench: <a href="dots.html">Dots and Boxes</a>, <a href="zero.html">Zero Kaata</a>, <a href="book.html">Book Cricket</a>, <a href="badshah.html">Badshah Wazir Chor Sipahi</a>, <a href="njjc.html">Naam Jagah Janwar Cheez</a>, <a href="phansi.html">Phansi</a>. <a class="contents" href="./">Contents</a></p>
    ${installHtml()}`;
}

// ----- the home page's demo throw: two fists, "Ek, do, teen", then a reveal -----
const DEMOS = [[4, 2, "4 runs!"], [6, 1, "Six!"], [3, 3, "Out! Both threw 3."], [5, 2, "5 runs!"]];
const D = { i: 0, step: "rest", played: false, tok: 0 };
function demoHtml() {
  const [a, b, line] = DEMOS[D.i];
  const shown = D.step === "show";
  const cls = D.step === "rest" ? "" : D.step === "show" ? "reveal" + (a === b ? " out" : "") : "count";
  const word = D.step.startsWith("c") ? COUNT_WORDS[+D.step.slice(1)] : shown ? `${line} <small class="pencil">tap for another</small>` : "Ek, do, teen…";
  const hand = (n, who, label) => `<span class="throw ${who}"><span class="mark ${shown ? "" : "fist"}">${handSVG(shown ? n : 0)}${shown ? `<span class="num">${n}</span>` : ""}</span><span class="who">${label}</span></span>`;
  return `<button class="demo" data-a="demo" aria-label="Show a throw">
    <span class="arena ${cls}">${hand(a, "mine", "batter")}<span class="vs">vs</span>${hand(b, "them", "bowler")}</span>
    <span class="demo-line ${shown && a === b ? "out" : ""} ${D.step.startsWith("c") ? "cnt" : ""}" aria-live="polite">${word}</span></button>`;
}
function drawDemo() { const el = $app.querySelector(".demo"); if (el) el.outerHTML = demoHtml(); }
function runDemo(next) {
  if (next) D.i = (D.i + 1) % DEMOS.length;
  const tok = ++D.tok;
  if (reduceMotion()) { D.step = "show"; return drawDemo(); }
  const at = (ms, step, snd) => setTimeout(() => {
    if (tok !== D.tok || G.screen !== "home") return;
    D.step = step; drawDemo();
    if (snd) Sound.play(...snd);
  }, ms);
  at(0, "c0", next && ["tick", 0]); at(300, "c1", next && ["tick", 1]); at(600, "c2", next && ["tick", 2]);
  const [a, b] = DEMOS[D.i];
  at(900, "show", next && (a === b ? ["out"] : a >= 4 ? ["boundary", a === 6] : ["runs", a]));
}

function muteHtml() {
  const on = Sound.mode !== "off";
  return `<button class="text mute" data-a="mute" aria-pressed="${on}" title="Turn sound ${on ? "off" : "on"}">Sound: ${on ? "on" : "off"}</button>`;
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
    <h2>Your room code</h2>
    <div class="bigcode" aria-label="Room code ${esc(G.code.split("").join(" "))}">${esc(G.code)}</div>
    <p class="invite">${esc(link)}</p>
    <div class="row">
      <a class="ink wa" href="https://wa.me/?text=${encodeURIComponent(`Hand cricket khelega? Room ${G.code}: ${link}`)}" target="_blank" rel="noopener">Send on WhatsApp</a>
      ${navigator.share ? `<button class="pen" data-a="share" data-link="${esc(link)}">Share another way</button>` : ""}
      <button class="pen" data-a="copy" data-link="${esc(link)}">Copy link</button>
    </div>
    <div class="arena shake lobby-arena" aria-hidden="true">
      <div class="throw mine"><span class="mark fist">${handSVG(0)}</span><div class="who">you</div></div>
      <div class="vs">vs</div>
      <div class="throw them waiting"><span class="mark">${handSVG(0)}</span><div class="who">your friend?</div></div>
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
  const name = esc(s.names[i]) + (i === G.me ? " (you)" : "") + (s.nick && s.nick[i] ? ` <span class="nick">“${esc(s.nick[i])}”</span>` : "");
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
  if (!G.bubble || G.bubble.who !== who) return "";
  return `<span class="bubble ${G.bubble.chicken ? "has-chicken" : ""}" role="status">${G.bubble.chicken ? CHICKEN : ""}${esc(G.bubble.text)}</span>`;
}
const CHICKEN = `<svg class="chicken" viewBox="0 0 60 60" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
  <path d="M17 31c0-9 6-15 13-15 6 0 10 4 10 9 0 3-1 5-3 7l8 3c-1 9-9 14-18 14-6 0-10-3-10-9z"/><path d="M40 21l7 2-7 3"/>
  <path d="M29 16c-2-4 2-7 4-4 1-4 6-3 4 2"/><circle cx="35" cy="21" r="1.3"/><path d="M22 34c4 1 7 4 8 8"/>
  <path d="M26 47l-1 7m0 0l-3 1m3-1l3 1M34 47l1 7m0 0l-3 1m3-1l3 1"/></g></svg>`;
const PAPER = `<svg viewBox="0 0 60 60" aria-hidden="true"><g stroke="#16307e" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
  <path fill="#f2f5f9" d="M30 6l9 5 10 1 3 11 4 9-5 9-2 10-11 3-9 2-9-5-9-3-2-10-5-8 4-9 2-11 10-2z"/>
  <path fill="none" d="M18 19l9 8 10-6M27 27l-2 12 11 6M37 21l9 13M25 39l-11 1M36 45l7-11" opacity=".7"/>
  <path fill="none" stroke="#bfd0e8" d="M12 30l36-8M14 40l33-8"/></g></svg>`;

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
    if (!firstDraw) G.myCall = false;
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
  const sub = top === "calledit" ? `${L.batter === me ? esc(s.names[opp]) : "you"} called it` : top ? STAMPS[top][1] : "";
  const stamp = top ? `<div class="stamp ${slam ? "in" : ""}" role="status">${STAMPS[top][0]}${sub ? `<small>${sub}</small>` : ""}</div>` : "";
  const arena = `
    <div class="arena ${arenaCls}" aria-live="polite">
      ${handBox("mine", showPicks ? L.picks[me] : null, "you")}
      <div class="vs">vs</div>
      ${handBox("them", showPicks ? L.picks[opp] : null, oppLabel)}
      ${stamp}
    </div>`;

  const call = counting ? { text: `<span class="cnt">${COUNT_WORDS[G.count.step]}</span>`, cls: "counting" } : callHtml(s);
  if (!counting && L && L.kind === "ball" && L.called && !L.out)
    call.text += ` <span class="missed">${L.batter === me ? `${esc(s.names[opp])}'s wicket call missed!` : "Your wicket call missed."}</span>`;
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
    else if (s.phase === "play") {
      const first = s.last && s.last.kind === "start"; // the line above already says who bats
      prompt = s.batting === me ? (first ? "Throw your shot." : "You're batting. Throw your shot.") : (first ? "Guess their number." : "You're bowling. Guess their number.");
    }
    if (myPicked && throwing) prompt = `Waiting for ${esc(s.names[opp])} to throw…${G.myCall ? " You called a wicket." : ""}`;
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
    // "Bola tha na": the bowler may secretly call a wicket with their throw.
    if (s.phase === "play" && s.batting === opp && !myPicked && !counting && !offline && s.calls[me] > 0)
      controls += `<p class="callit-row"><button class="callit ${G.callArmed ? "on" : ""}" data-a="callit" aria-pressed="${G.callArmed}">${G.callArmed ? "Wicket called! Now throw." : `Call a wicket this ball (${s.calls[me]} left)`}</button></p>`;
    // Friend taking too long? Hurry them up.
    if (myPicked && !oppPicked && throwing && G.nudgeLvl && G.mode !== "cpu" && !offline && !counting)
      controls += `<p class="nudge-row"><button class="pen nudge" data-a="nudge" data-v="${G.nudgeLvl}">${G.nudgeLvl === 2 ? "Darr gaya?" : "Jaldi kar!"}</button></p>`;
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
  let teases = "";
  if (canTease && G.teaseOpen) {
    if (G.bluffN == null || G.bluffN < lowest(s)) G.bluffN = lowest(s) + Math.floor(Math.random() * (7 - lowest(s)));
    const bluff = view.phase === "play" ? `<button class="tease" data-a="bluff" data-v="${G.bluffN}">${bluffText(G.bluffN)}</button>` : "";
    teases = `<div class="teases open" role="group" aria-label="Say something to ${esc(s.names[opp])}">
      <p class="lines-row">${teaseSet(view).map((k) => `<button class="tease" data-a="tease" data-v="${k}">${PHRASES[k]}</button>`).join("")}${bluff}</p>
      <p><button class="text paper" data-a="paper">Throw a paper ball</button> <button class="text say" data-a="say" aria-expanded="true">close</button></p></div>`;
  } else if (canTease) teases = `<div class="teases"><button class="text say" data-a="say" aria-expanded="false">Say something to ${esc(s.names[opp])}</button></div>`;
  // The full house rules, under the play area rather than crowding the header.
  const r = s.rules, extra = r.overs || r.zero || r.norepeat || G.mode === "cpu";
  const rulesLine = extra ? `<p class="pencil rules-line">House rules: ${rulesText(s)}.${G.mode === "cpu" ? ` Computer: ${G.cpuLevel}.` : ""}</p>` : "";

  const si = document.getElementById("sledge");
  const keep = si ? { v: si.value, f: document.activeElement === si, c: si.selectionStart } : null;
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
  const ns = keep && document.getElementById("sledge");
  if (ns) { ns.value = keep.v; if (keep.f) { ns.focus(); try { ns.setSelectionRange(keep.c, keep.c); } catch {} } }
}

// The teases on offer change with what just happened.
function teaseSet(s) {
  const me = G.me, opp = 1 - me, L = s.last;
  if (s.phase === "over") return s.winner === me ? ["practice", "tata", "hehe", "bas"] : s.winner === -1 ? ["agli", "kyabaat", "aaja"] : ["badla", "tukka", "agli"];
  if (L && L.kind === "ball") {
    if (L.out && L.batter === opp) return ["nikal", "pavilion", "tata", "hehe"];
    if (L.out && L.batter === me) return ["tukka", "agli", "kyabaat"];
    if (L.runs >= 4 && L.batter === opp) return ["tukka", "dikha", "kyabaat"];
    if (L.runs >= 4 && L.batter === me) return ["oye", "aaja", "hehe"];
  }
  if (s.phase === "play") {
    if (s.batting === me) return s.innings === 2 ? ["bas", "daal", "bachgaya", "oye"] : ["daal", "bachgaya", "oye", "aaja"];
    return ["bachke", "aaja", "darr", "hehe"];
  }
  return ["oye", "aaja", "hehe", "kyabaat"];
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
  let owes = "";
  if (note && note.h.w > note.h.l) owes = ` ${esc(note.vs)} owes you ${note.h.w - note.h.l}.`;
  else if (note && note.h.l > note.h.w) owes = ` You owe ${esc(note.vs)} ${note.h.l - note.h.w}.`;
  const lost = w === 1 - me;
  // Punishment lines for the loser, the same on both screens.
  const pl = punishLine(s);
  let punish = "";
  if (pl && lost) {
    // Write the lines once: a re-render carries on from where the pen was, instead of starting over.
    if (!G.plines || G.plines.mid !== s.mid) G.plines = { mid: s.mid, at: Date.now() };
    const gone = (Date.now() - G.plines.at) / 1000;
    punish = `<div class="lines"><p class="pencil">Punishment: write it 100 times.</p>${Array.from({ length: 3 }, (_, k) => `<span class="pline" style="animation-delay:${(k * 0.35 + 0.4 - gone).toFixed(2)}s">${esc(pl)}</span>`).join("")}<span class="pline more" style="animation-delay:${(1.45 - gone).toFixed(2)}s">…97 more to go</span></div>`;
  }
  else if (pl) punish = `<p class="pencil">${esc(s.names[1 - me])} has to write “${esc(pl)}” 100 times.</p>`;
  const nickLine = earnedNicks(s).map((n, i) => (n ? `<p class="pencil">${i === me ? "Your" : `${esc(s.names[i])}'s`} nickname next match: <span class="nick-new">${esc(n)}</span></p>` : "")).join("");
  // Red pen: the winner writes one line on the loser's page.
  const sl = G.sledge && G.sledge.mid === s.mid ? G.sledge : null;
  let sledge = "";
  if (sl && !sl.mine) sledge = `<p class="redpen">${esc(sl.t)}<small>– ${esc(s.names[1 - me])}</small></p>`;
  else if (sl) sledge = `<p class="pencil">You wrote on ${esc(s.names[1 - me])}'s page: <span class="redpen-inline">${esc(sl.t)}</span></p>`;
  else if (w === me && !lock) sledge = `<p class="sledge"><label for="sledge" class="pencil">Write on ${esc(s.names[1 - me])}'s page in red pen:</label>
      <input id="sledge" type="text" maxlength="40" autocomplete="off" placeholder="Better luck next time!"><button class="pen" data-a="sledge">Write it</button></p>`;
  return `<div class="result">${trophy}<h2 class="${cls}">${head}</h2><p class="pencil">${how}</p>
    ${note && note.newBest ? `<p class="best">Your best score ever: ${s.score[me]}!</p>` : ""}
    ${note ? `<p class="pencil">Head to head: ${tallyText(note.h, note.vs)}.${owes}</p>` : ""}
    ${sledge}
    <div class="choices">
      <button class="ink" data-a="rematch" ${lost ? 'data-v="badla"' : ""} ${G.oppLeft || lock ? "disabled" : ""}>${lost ? "Badla lena hai?" : "Play again"}</button>
      <button class="pen" data-a="card">${navigator.canShare ? "Share scorecard" : "Save scorecard"}</button>
    </div>
    ${nickLine}
    ${punish}</div>`;
}

function punishLine(s) {
  if (s.winner !== 0 && s.winner !== 1) return null;
  const w = s.names[s.winner], l = 1 - s.winner, L = s.last;
  const n = L && L.kind === "ball" ? L.picks[l] : 6; // the loser's last throw
  const lines = [`I will not lose to ${w} again.`, `I will not throw ${n === 0 ? "a fist" : n} again.`, `${w} is the hand cricket king.`, `I will practise before playing ${w}.`];
  let h = 0;
  for (const c of String(s.mid)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return lines[h % lines.length];
}

// ----- teases -----
const online = () => G.mode === "host" || G.mode === "guest";
const cooled = (k, ms) => { if (Date.now() - (G[k] || 0) < ms) return false; G[k] = Date.now(); return true; };
const cpuBack = (fn, ms = 1400) => { const tok = G.token; setTimeout(() => { if (tok === G.token) fn(); }, ms); };

function sayPhrase(who, k) { if (PHRASES[k]) showBubble(who, PHRASES[k], ["tease", k]); }

function tease(k, force) {
  if (!PHRASES[k] || (!cooled("lastTease", 1500) && !force)) return;
  G.teaseOpen = false;
  sayPhrase(G.me, k);
  if (online()) send({ type: "tease", k });
  else if (G.mode === "cpu" && Math.random() < 0.5) cpuBack(() => sayPhrase(1, ["oye", "aaja", "hehe", "agli"][Math.floor(Math.random() * 4)]));
}

function bluff(n) {
  if (!(n >= lowest(G.state) && n <= 6) || !cooled("lastTease", 1500)) return;
  G.teaseOpen = false;
  showBubble(G.me, bluffText(n), ["tease", "bluff" + n]);
  if (online()) send({ type: "bluff", n });
  else if (Math.random() < 0.4) cpuBack(() => sayPhrase(1, "hehe"));
}

function throwPaper() {
  if (!cooled("lastPaper", 2000)) return;
  G.teaseOpen = false; render();
  paperBall(true);
  if (online()) send({ type: "paper" });
  else if (Math.random() < 0.35) cpuBack(() => paperBall(false), 1200);
}

function paperBall(mine) {
  const el = document.createElement("div");
  el.className = "paperball " + (mine ? "away" : "incoming");
  el.innerHTML = PAPER;
  document.body.appendChild(el);
  Sound.play("paper", mine);
  if (!mine) try { navigator.vibrate && navigator.vibrate(60); } catch {}
  setTimeout(() => el.remove(), 1500);
}

function nudge(lvl) {
  if (!cooled("lastNudge", 3000)) return;
  const chicken = lvl === 2;
  showBubble(G.me, chicken ? PHRASES.darr : PHRASES.jaldi, null);
  send({ type: "nudge", chicken });
}

function getNudged(who, chicken) {
  document.body.classList.remove("nudged"); void document.body.offsetWidth;
  document.body.classList.add("nudged");
  setTimeout(() => document.body.classList.remove("nudged"), 700);
  try { navigator.vibrate && navigator.vibrate(chicken ? [120, 80, 120] : 220); } catch {}
  showBubble(who, chicken ? PHRASES.darr : PHRASES.jaldi, chicken ? ["tease", "darr"] : ["nudge"], chicken);
}

function writeSledge() {
  const el = document.getElementById("sledge"), s = G.state;
  const t = cleanLine(el && el.value);
  if (!t || !s || s.phase !== "over") { el && el.focus(); return; }
  G.sledge = { mid: s.mid, t, mine: true };
  if (online()) send({ type: "sledge", mid: s.mid, t });
  Sound.play("click");
  render();
}
const cleanLine = (t) => String(t || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);

// Teases, bluffs, paper balls, nudges and red-pen lines from the other player.
function hearFun(who, d) {
  const quick = () => cooled("lastHeard", 700);
  if (d.type === "tease") {
    const k = typeof d.k === "string" ? d.k : OLD_TEASES[Number(d.i)];
    if (PHRASES[k] && quick()) sayPhrase(who, k);
  } else if (d.type === "bluff") {
    const n = Number(d.n);
    if (Number.isInteger(n) && n >= 0 && n <= 6 && quick()) showBubble(who, bluffText(n), ["tease", "bluff" + n]);
  } else if (d.type === "paper") { if (quick()) paperBall(false); }
  else if (d.type === "nudge") { if (cooled("lastNudged", 1500)) getNudged(who, d.chicken === true); }
  else if (d.type === "sledge") {
    const t = cleanLine(d.t), s = G.state;
    if (t && s && s.phase === "over" && d.mid === s.mid && s.winner === who && !(G.sledge && G.sledge.mid === s.mid)) {
      G.sledge = { mid: s.mid, t, mine: false };
      Sound.play("click");
      render();
    }
  } else return false;
  return true;
}

function showBubble(who, text, snd, chicken = false) {
  const id = (G.bubble ? G.bubble.id : 0) + 1, tok = G.token;
  G.bubble = { who, text, id, chicken };
  if (snd) Sound.play(...snd);
  render();
  setTimeout(() => { if (G.token === tok && G.bubble && G.bubble.id === id) { G.bubble = null; render(); } }, chicken ? 3200 : 2600);
}

// Waiting on the other player: offer a nudge (online), or the computer nudges you.
setInterval(() => {
  const s = G.state;
  if (G.screen !== "game" || !s || document.getElementById("teacher")) return;
  const me = G.me, opp = 1 - me;
  const throwing = s.phase === "toss-throw" || s.phase === "play";
  const myPicked = G.mode === "guest" ? (!!s.picks[me] || G.pending != null) : s.picks[me] != null;
  const oppPicked = !!s.picks[opp];
  const key = `${G.token}|${s.seq}|${myPicked}|${oppPicked}|${!!G.count}`;
  if (key !== G.waitKey) {
    G.waitKey = key; G.waitAt = Date.now(); G.cpuNudged = 0;
    if (G.nudgeLvl) { G.nudgeLvl = 0; render(); }
    return;
  }
  if (!throwing || G.count) return;
  const t = (Date.now() - G.waitAt) / 1000;
  if (G.mode !== "cpu" && myPicked && !oppPicked) {
    const lvl = t > 12 ? 2 : t > 5 ? 1 : 0;
    if (lvl !== G.nudgeLvl) { G.nudgeLvl = lvl; render(); }
  } else if (G.mode === "cpu" && !myPicked && !G.confirmLeave) {
    if (t > 7 && G.cpuNudged === 0) { G.cpuNudged = 1; getNudged(1, false); }
    else if (t > 16 && G.cpuNudged === 1) { G.cpuNudged = 2; getNudged(1, true); }
  }
}, 1000);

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
    text(`${s.names[i]}${s.nick && s.nick[i] ? ` “${s.nick[i]}”` : ""} batting`, M, row * L - 12, { size: 38, bold: true });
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
  // Bottom of the page: the loser's punishment lines and new nicknames.
  const pl = punishLine(s), nk = earnedNicks(s).map((n, i) => (n ? `${s.names[i]} = ${n}` : null)).filter(Boolean);
  const extraRows = (pl ? 3 : 0) + (nk.length ? 1 : 0);
  let er = Math.floor((H - 90) / L) - extraRows;
  if (pl) {
    text(`Punishment for ${s.names[1 - s.winner]}:`, M, er * L - 12, { size: 30, bold: true, color: red }); er++;
    for (let k = 0; k < 2; k++) { text(pl, M, er * L - 12, { size: 32, color: pencil }); er++; }
  }
  if (nk.length) text(`New nickname: ${nk.join(", ")}`, M, er * L - 12, { size: 30, color: ink });
  const bandTop = row * L - 20, bandBottom = H - 140 - extraRows * L, room = bandBottom - bandTop;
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
  for (const i of [0, 1]) for (let k = 0; k < ((s.called && s.called[i]) || 0); k++) out.unshift(["Bola tha na!", s.names[i]]);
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
    if (G.mode === "cpu" && s.winner === 1) {
      const mid = s.mid;
      cpuBack(() => { if (G.state && G.state.mid === mid && !G.sledge) { G.sledge = { mid, t: CPU_SLEDGES[Math.floor(Math.random() * CPU_SLEDGES.length)], mine: false }; render(); } }, 3200);
    }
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
    case "demo": return runDemo(true);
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
    case "pick": {
      Sound.play("throw");
      const call = G.callArmed && G.state && G.state.phase === "play" && G.state.batting !== G.me;
      G.myCall = !!call; G.callArmed = false;
      return act(call ? { type: "pick", n: parseInt(v, 10), call: true } : { type: "pick", n: parseInt(v, 10) });
    }
    case "callit": G.callArmed = !G.callArmed; Sound.play("click"); render(); return $app.querySelector('[data-a="callit"]')?.focus();
    case "nudge": return nudge(parseInt(v, 10));
    case "bluff": return bluff(parseInt(v, 10));
    case "paper": return throwPaper();
    case "sledge": return writeSledge();
    case "mute": Sound.cycle(); return render();
    case "choose": return act({ type: "choose", bat: v === "bat" });
    case "rematch": if (v === "badla") tease("badla", true); return act({ type: "rematch" });
    case "tease": return tease(v);
    case "install": return installApp();
    case "say": G.teaseOpen = !G.teaseOpen; G.bluffN = null; render(); return $app.querySelector(G.teaseOpen ? ".tease" : ".say")?.focus();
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
  const sum = $app.querySelector(".rules-box .sum");
  if (sum) sum.textContent = rulesText({ wickets: G.wickets, rules: G.rules });
});

$app.addEventListener("toggle", (e) => {
  if (!e.target.classList || !e.target.classList.contains("rules-box")) return;
  G.rulesOpen = e.target.open;
  const c = e.target.querySelector(".chg");
  if (c) c.textContent = G.rulesOpen ? "done" : "change";
}, true);

$app.addEventListener("input", (e) => {
  if (e.target.id !== "code") return;
  const v = parseCode(e.target.value);
  if (v !== e.target.value) e.target.value = v;
});

$app.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "code") joinRoom();
  if (e.key === "Enter" && e.target.id === "name" && urlRoom) joinRoom(urlRoom);
  if (e.key === "Enter" && e.target.id === "sledge") writeSledge();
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
