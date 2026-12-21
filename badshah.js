// Badshah Wazir Chor Sipahi (Raja Mantri Chor Sipahi): four folded chits, and the Wazir has to catch the Chor.
// Rooms take up to four friends; the computer sits in any empty seat. Or play three computers.
"use strict";

const PEER_PREFIX = "hand-cricket-school-bwcs-v1-";
const ROLES = [{ n: "Badshah", p: 1000 }, { n: "Wazir", p: 800 }, { n: "Chor", p: 0 }, { n: "Sipahi", p: 500 }];
const BAD = 0, WAZ = 1, CHOR = 2, SIP = 3;
const ROUNDS = [5, 10];
const PEN = ["#16307e", "#c0282d", "#1d6b3c", "#6b3a8f"]; // blue, red, green and purple pens, one per seat
const BOTS = ["Bilal", "Sana", "Hamza", "Ayesha", "Usman"];
const PHRASES = { oye: "Chal oye!", aaja: "Aaja, aaja!", bachgaya: "Bach gaya!", kyabaat: "Kya baat hai!", hehe: "Hehe!" };

// ---------------- Rules ----------------
// chits[seat] is that seat's role: 0 Badshah, 1 Wazir, 2 Chor, 3 Sipahi. The Wazir names the Chor:
// right, and everyone keeps their chit's points; wrong, and the Wazir's 800 goes to the Chor.

const rid = () => Math.random().toString(36).slice(2, 10);
function deal() {
  const c = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
  return c;
}
const seatOf = (s, role) => s.chits.indexOf(role);

function newState(names, bots, rounds, wins = [0, 0, 0, 0]) {
  return { names, bots, rounds, round: 1, chits: deal(), phase: "guess", guess: -1, right: false,
    pts: [0, 0, 0, 0], last: [0, 0, 0, 0], hist: [], wins, seq: 0, mid: rid() };
}

function apply(s, p, a) {
  if (!s || !a) return null;
  if (a.type === "guess") {
    const t = Number(a.t), waz = seatOf(s, WAZ);
    if (s.phase !== "guess" || p !== waz || !Number.isInteger(t) || t < 0 || t > 3) return null;
    if (s.chits[t] === BAD || s.chits[t] === WAZ) return null;
    const n = JSON.parse(JSON.stringify(s));
    n.guess = t; n.right = s.chits[t] === CHOR;
    n.last = n.chits.map((r) => (r === WAZ ? (n.right ? 800 : 0) : r === CHOR ? (n.right ? 0 : 800) : ROLES[r].p));
    n.pts = n.pts.map((x, i) => x + n.last[i]);
    n.hist.push(n.last.slice());
    if (n.round >= n.rounds) {
      n.phase = "over";
      const top = Math.max(...n.pts);
      n.pts.forEach((x, i) => { if (x === top) n.wins[i]++; });
    } else n.phase = "reveal";
    n.seq++;
    return n;
  }
  if (a.type === "next") {
    if (s.phase !== "reveal") return null;
    const n = JSON.parse(JSON.stringify(s));
    n.round++; n.chits = deal(); n.phase = "guess"; n.guess = -1; n.right = false; n.last = [0, 0, 0, 0];
    n.seq++;
    return n;
  }
  if (a.type === "rematch") {
    if (s.phase !== "over") return null;
    const n = newState(s.names.slice(), s.bots.slice(), s.rounds, s.wins.slice());
    n.seq = s.seq + 1;
    return n;
  }
  return null;
}

// What one seat may see: while the Wazir is guessing, the Chor and the Sipahi stay folded (except your own).
function maskFor(s, me) {
  if (!s || s.phase !== "guess") return s;
  const n = JSON.parse(JSON.stringify(s));
  n.chits = n.chits.map((r, i) => (i === me || r === BAD || r === WAZ ? r : -1));
  return n;
}

// Checks a state that came over the network before using it.
function cleanState(s) {
  try {
    if (!s || typeof s !== "object") return null;
    const num = (x) => Number.isInteger(x) && x >= 0 && x < 10000000;
    const four = (a) => Array.isArray(a) && a.length === 4 && a.every(num);
    if (!ROUNDS.includes(s.rounds) || !Number.isInteger(s.round) || s.round < 1 || s.round > s.rounds) return null;
    if (!["guess", "reveal", "over"].includes(s.phase) || ![-1, 0, 1, 2, 3].includes(s.guess)) return null;
    if (!Array.isArray(s.chits) || s.chits.length !== 4 || !s.chits.every((r) => [-1, 0, 1, 2, 3].includes(r))) return null;
    if (!four(s.pts) || !four(s.last) || !four(s.wins) || !Number.isInteger(s.seq)) return null;
    if (!Array.isArray(s.hist) || s.hist.length > s.rounds || !s.hist.every(four)) return null;
    const names = Array.isArray(s.names) && s.names.length === 4 ? s.names.map((x) => String(x || "Player").slice(0, 16)) : null;
    const bots = Array.isArray(s.bots) && s.bots.length === 4 ? s.bots.map(Boolean) : null;
    if (!names || !bots) return null;
    return { names, bots, rounds: s.rounds, round: s.round, chits: s.chits.slice(), phase: s.phase, guess: s.guess, right: !!s.right,
      pts: s.pts.slice(), last: s.last.slice(), hist: s.hist.map((h) => h.slice()), wins: s.wins.slice(), seq: s.seq, mid: String(s.mid || "") };
  } catch { return null; }
}

// ---------------- App state ----------------

const G = {
  screen: "home", mode: null,  // mode: cpu | host | guest
  me: 0, state: null, name: "", code: "", error: "", lastCode: "", rounds: 5,
  peer: null, token: 0, hostReady: false,
  seats: [null, null, null, null], // host: seat 1–3 → { name, cid, conn, lastSeen, lastAck, away }
  lobby: null,                     // guest: names seen in the lobby
  conn: null, lastSeen: 0, actId: 0, waitId: 0, lastActMsg: null,
  oppLeft: false, reconnecting: false, tries: 0, rcTimer: 0, joinTimer: 0, joinSlow: false,
  confirmLeave: false, teaseOpen: false, bubble: null, lastTease: 0, botTimer: 0, played: "", opened: "",
};

const $app = document.getElementById("app");
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  get(k, area = "sessionStorage") { try { return JSON.parse(window[area].getItem(k)); } catch { return null; } },
  set(k, v, area = "sessionStorage") { try { window[area].setItem(k, JSON.stringify(v)); } catch {} },
  del(k, area = "sessionStorage") { try { window[area].removeItem(k); } catch {} },
};
const savedName = () => { try { return localStorage.getItem("hc-name") || ""; } catch { return ""; } };
const CID = (() => {
  let id = store.get("hc-cid", "localStorage");
  if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set("hc-cid", id, "localStorage"); }
  return String(id);
})();
function parseCode(v) {
  v = String(v || "").trim();
  const m = v.match(/[?&]room=([A-Za-z0-9]{4})/);
  if (m) v = m[1];
  return v.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 4);
}
const urlRoom = parseCode(new URLSearchParams(location.search).get("room") || "");
(() => { const o = store.get("bwcs-opts", "localStorage") || {}; if (ROUNDS.includes(o.rounds)) G.rounds = o.rounds; })();
const saveOpts = () => store.set("bwcs-opts", { rounds: G.rounds }, "localStorage");

function myName() {
  const el = document.getElementById("name");
  const n = ((el && el.value) || savedName()).trim().slice(0, 16) || "Player";
  try { localStorage.setItem("hc-name", n); } catch {}
  return n;
}
const online = () => G.mode === "host" || G.mode === "guest";
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const view = () => (G.mode === "guest" ? G.state : maskFor(G.state, G.me)); // never show the host what it shouldn't see

function save() {
  if (G.mode === "guest") store.set("bwcs-game", { mode: "guest", code: G.code, name: G.name });
  else if (G.mode === "cpu") store.set("bwcs-game", { mode: "cpu", name: G.name, state: G.state });
  else if (G.mode === "host") store.set("bwcs-game", { mode: "host", code: G.code, name: G.name, state: G.state,
    seats: G.seats.map((x) => (x ? { name: x.name, cid: x.cid } : null)) });
}

function newToken() {
  G.token++;
  clearTimeout(G.rcTimer); clearTimeout(G.joinTimer); clearTimeout(G.botTimer);
  G.reconnecting = false; G.tries = 0; G.waitId = 0; G.actId = 0;
  G.hostReady = false; G.confirmLeave = false; G.teaseOpen = false; G.bubble = null;
  return G.token;
}

function cleanupPeer() {
  try { G.conn && G.conn.close(); } catch {}
  G.seats.forEach((x) => { try { x && x.conn && x.conn.close(); } catch {} });
  try { G.peer && G.peer.destroy(); } catch {}
  G.conn = null; G.peer = null; G.state = null; G.waitId = 0; G.seats = [null, null, null, null]; G.lobby = null;
}

function goHome(error = "", code = "") {
  cleanupPeer();
  newToken();
  store.del("bwcs-game");
  G.screen = "home"; G.mode = null; G.error = error; G.oppLeft = false; G.lastCode = code; G.played = "";
  if (urlRoom && !error) history.replaceState(null, "", location.pathname);
  render();
}

// ---------------- Playing ----------------

function act(a) {
  if (G.mode === "guest") {
    if (!G.conn || !G.conn.open || G.waitId) return;
    G.waitId = ++G.actId;
    G.lastActMsg = { type: "action", a, id: G.waitId };
    try { G.conn.send(G.lastActMsg); } catch { G.waitId = 0; }
    render();
  } else localApply(G.me, a);
}

function localApply(p, a) {
  const next = apply(G.state, p, a);
  if (!next) return false;
  G.state = next;
  save();
  broadcast();
  render();
  runBots();
  return true;
}

// The computer's seats, and a friend who has been away a while: the Wazir guesses for them.
function runBots() {
  clearTimeout(G.botTimer);
  const s = G.state;
  if (!s || s.phase !== "guess" || G.mode === "guest") return;
  const waz = seatOf(s, WAZ);
  const seat = G.seats[waz];
  const away = G.mode === "host" && waz > 0 && seat && seat.away;
  if (!s.bots[waz] && !away) return;
  const tok = G.token;
  const wait = s.bots[waz] ? 1800 + Math.random() * 1200 : Math.max(400, 20000 - (Date.now() - seat.awayAt));
  G.botTimer = setTimeout(() => {
    if (tok !== G.token || G.state !== s) return;
    if (!s.bots[waz] && !(seat.away && Date.now() - seat.awayAt >= 19000)) return; // they came back
    const picks = [0, 1, 2, 3].filter((i) => s.chits[i] === CHOR || s.chits[i] === SIP);
    localApply(waz, { type: "guess", t: picks[Math.floor(Math.random() * 2)] });
  }, wait);
}

function sendTo(seat, msg) { const x = G.seats[seat]; if (x && x.conn && x.conn.open) { try { x.conn.send(msg); } catch {} } }
function send(msg) { if (G.conn && G.conn.open) { try { G.conn.send(msg); } catch {} } }
function broadcast() {
  if (G.mode !== "host") return;
  for (let i = 1; i < 4; i++) {
    const x = G.seats[i];
    if (!x) continue;
    if (G.state) sendTo(i, { type: "state", s: maskFor(G.state, i), ack: x.lastAck, seat: i });
    else sendTo(i, { type: "lobby", names: lobbyNames(), seat: i });
  }
}
const lobbyNames = () => [G.name, ...G.seats.slice(1).map((x) => (x ? x.name : ""))];

// Sounds for what just happened, once per change (never again after a refresh).
function stateSounds(s) {
  const key = s.mid + ":" + s.seq;
  if (key === G.played) return;
  const first = !G.played;
  const newMatch = G.played && G.played.split(":")[0] !== s.mid;
  G.played = key;
  if (first) return;
  if (newMatch || s.phase === "guess") { Sound.play("toss"); return; }
  if (s.right) Sound.play("out"); else Sound.play("tease", "bachgaya");
  if (s.phase === "over") {
    const top = Math.max(...s.pts), mine = s.pts[G.me] === top, alone = s.pts.filter((x) => x === top).length === 1;
    Sound.play(mine ? (alone ? "win" : "tie") : "lose", 1.2);
  }
}

// ---------------- Teases ----------------

function tease(k) {
  if (!PHRASES[k] || Date.now() - G.lastTease < 1500) return;
  G.lastTease = Date.now(); G.teaseOpen = false;
  showBubble(G.me, PHRASES[k], k);
  if (G.mode === "guest") send({ type: "tease", k });
  else if (G.mode === "host") for (let i = 1; i < 4; i++) sendTo(i, { type: "tease", k, who: 0 });
  else if (G.mode === "cpu" && Math.random() < 0.5) setTimeout(() => G.mode === "cpu" && G.state && showBubble(1 + Math.floor(Math.random() * 3), PHRASES.hehe, "hehe"), 1200);
}
function showBubble(who, text, k) {
  const id = Date.now();
  G.bubble = { who, text, id };
  Sound.play("tease", k);
  render();
  setTimeout(() => { if (G.bubble && G.bubble.id === id) { G.bubble = null; render(); } }, 2600);
}

// ---------------- Online: host ----------------

function genCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = ""; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}
function noPeerLib() {
  if (typeof Peer === "undefined") { G.error = "Couldn't load the online part of the game. Check your internet and refresh."; G.screen = "home"; render(); return true; }
  return false;
}

function startHost({ code, state, seats } = {}) {
  if (noPeerLib()) return;
  cleanupPeer();
  newToken();
  G.mode = "host"; G.me = 0; G.error = "";
  G.code = code || genCode();
  G.name = state ? state.names[0] : myName();
  G.state = state || null;
  G.seats = [null, null, null, null];
  (seats || []).forEach((x, i) => { if (i > 0 && x && x.cid) G.seats[i] = { name: x.name, cid: x.cid, conn: null, lastSeen: 0, lastAck: 0, away: true, awayAt: Date.now() }; });
  G.screen = state ? "game" : "lobby";
  save();
  render();
  runBots();
  openHostPeer(0);
}

function openHostPeer(attempt) {
  const tok = G.token;
  try { G.peer && G.peer.destroy(); } catch {}
  const peer = new Peer(PEER_PREFIX + G.code);
  G.peer = peer; G.hostReady = false;
  const alive = () => tok === G.token && G.peer === peer;
  peer.on("open", () => { if (alive()) { G.hostReady = true; G.error = ""; render(); } });
  peer.on("error", (e) => {
    if (!alive() || (e && e.type) === "peer-unavailable") return;
    if (peer.destroyed || !peer.open) {
      G.error = "Can't reach the game server. Retrying…"; render();
      setTimeout(() => alive() && openHostPeer(attempt + 1), 4000);
    }
  });
  peer.on("connection", (conn) => onHostConnection(conn, tok));
}

function onHostConnection(conn, tok) {
  const seatOfConn = () => G.seats.findIndex((x) => x && x.conn === conn);
  conn.on("data", (d) => {
    if (tok !== G.token || !d || typeof d !== "object") return;
    if (d.type === "hello") {
      const cid = String(d.cid || ""), name = String(d.name || "Friend").slice(0, 16) || "Friend";
      let seat = cid ? G.seats.findIndex((x) => x && x.cid === cid) : -1;
      if (seat < 0) {
        if (G.state) { try { conn.send({ type: "started" }); } catch {} setTimeout(() => { try { conn.close(); } catch {} }, 800); return; }
        seat = G.seats.findIndex((x, i) => i > 0 && !x);
        if (seat < 0) { try { conn.send({ type: "full" }); } catch {} setTimeout(() => { try { conn.close(); } catch {} }, 800); return; }
        G.seats[seat] = { name, cid, conn: null, lastSeen: 0, lastAck: 0, away: false };
      }
      const x = G.seats[seat];
      if (x.conn && x.conn !== conn) { const old = x.conn; try { old.send({ type: "replaced" }); } catch {} setTimeout(() => { try { old.close(); } catch {} }, 800); }
      x.conn = conn; x.lastSeen = Date.now(); x.lastAck = 0; x.away = false; x.name = name;
      if (G.state) G.state.names[seat] = name;
      save(); broadcast(); render();
      return;
    }
    const seat = seatOfConn();
    if (seat < 1) return;
    const x = G.seats[seat];
    x.lastSeen = Date.now();
    if (x.away) { x.away = false; render(); runBots(); }
    if (d.type === "ping") sendTo(seat, { type: "pong" });
    else if (d.type === "tease" && PHRASES[d.k]) {
      showBubble(seat, PHRASES[d.k], d.k);
      for (let i = 1; i < 4; i++) if (i !== seat) sendTo(i, { type: "tease", k: d.k, who: seat });
    } else if (d.type === "action" && d.a && typeof d.a === "object" && G.state) {
      const id = Number(d.id) || 0;
      if (id && id <= x.lastAck) { broadcast(); return; } // a copy we already handled
      x.lastAck = id;
      if (!localApply(seat, d.a)) broadcast(); // refused: still answer, so the friend isn't stuck waiting
    }
  });
  conn.on("close", () => {
    const seat = seatOfConn();
    if (tok !== G.token || seat < 1) return;
    const x = G.seats[seat];
    x.conn = null;
    if (!G.state) G.seats[seat] = null; // left the lobby: free the seat
    else { x.away = true; x.awayAt = Date.now(); runBots(); }
    broadcast(); render();
  });
  conn.on("error", () => {});
}

function startGame() {
  if (G.mode !== "host" || G.state) return;
  readHomeInputs();
  const used = new Set(lobbyNames().map((n) => n.toLowerCase()));
  const pool = BOTS.filter((b) => !used.has(b.toLowerCase()));
  const names = [G.name], bots = [false];
  for (let i = 1; i < 4; i++) {
    if (G.seats[i]) { names.push(G.seats[i].name); bots.push(false); }
    else { names.push(pool.shift() || "Computer " + i); bots.push(true); }
  }
  G.state = newState(names, bots, G.rounds);
  G.screen = "game";
  save(); broadcast(); render(); runBots();
}

// ---------------- Online: guest ----------------

function joinRoom(codeArg) {
  if (noPeerLib()) return;
  const el = document.getElementById("code");
  const code = parseCode(codeArg || (el ? el.value : ""));
  if (code.length !== 4) { G.error = "Enter the 4-letter room code."; render(); return; }
  const name = G.resumeName || myName();
  G.resumeName = "";
  cleanupPeer();
  newToken();
  G.mode = "guest"; G.me = 1; G.code = code; G.name = name; G.error = "";
  G.screen = "joining"; G.oppLeft = false;
  save();
  render();
  connectGuest();
}

function connectGuest() {
  const tok = G.token, code = G.code;
  try { G.peer && G.peer.destroy(); } catch {}
  G.conn = null;
  const peer = new Peer(PEER_PREFIX + "g-" + Math.random().toString(36).slice(2, 12));
  G.peer = peer;
  const alive = () => tok === G.token && G.peer === peer;
  clearTimeout(G.joinTimer);
  G.joinTimer = setTimeout(() => { if (alive() && !(G.conn && G.conn.open)) guestFail("timeout"); }, 50000);
  if (G.screen === "joining") { G.joinSlow = false; setTimeout(() => { if (alive() && G.screen === "joining") { G.joinSlow = true; render(); } }, 6000); }
  peer.on("error", (e) => { if (alive() && !(G.conn && G.conn.open)) guestFail((e && e.type) || "error"); });
  peer.on("open", () => {
    if (!alive()) return;
    const conn = peer.connect(PEER_PREFIX + code, { wait: 45000 }); // the friend who sent the link may still be in WhatsApp
    G.conn = conn;
    conn.on("open", () => {
      if (!alive() || G.conn !== conn) return;
      clearTimeout(G.joinTimer);
      G.actId = 0; G.waitId = 0; G.tries = 0; G.reconnecting = false;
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
  if (d.type === "started") { guestFail("started"); return; }
  if (d.type === "replaced") { goHome("This game is now open in another tab or window."); return; }
  if (d.type === "tease" && PHRASES[d.k] && [0, 1, 2, 3].includes(d.who)) { showBubble(d.who, PHRASES[d.k], d.k); return; }
  const seat = Number(d.seat);
  if (![1, 2, 3].includes(seat)) return;
  if (d.type === "lobby" && Array.isArray(d.names)) {
    G.me = seat; G.lobby = d.names.slice(0, 4).map((n) => String(n || "").slice(0, 16));
    G.screen = "wait"; G.oppLeft = false; G.error = "";
    render(); return;
  }
  if (d.type !== "state") return;
  const s = cleanState(d.s);
  if (!s) return;
  if (G.state && s.mid === G.state.mid && s.seq < G.state.seq) return; // an older copy arriving late
  const same = G.screen === "game" && !G.oppLeft && G.state && s.mid === G.state.mid && s.seq === G.state.seq;
  G.state = s; G.me = seat;
  const acked = G.waitId && Number(d.ack) >= G.waitId;
  if (acked) G.waitId = 0;
  if (same && !acked) return;
  G.screen = "game"; G.oppLeft = false; G.error = "";
  render();
}

function guestLost() {
  if (G.mode !== "guest") return;
  try { G.conn && G.conn.close(); } catch {}
  G.conn = null; G.oppLeft = true; G.waitId = 0;
  if (!G.state && !G.lobby) { guestFail("closed"); return; }
  scheduleReconnect();
}

function scheduleReconnect() {
  G.tries++;
  if (G.tries > 4) { G.reconnecting = false; render(); return; } // each try knocks for up to 45s
  G.reconnecting = true;
  clearTimeout(G.rcTimer);
  const tok = G.token;
  G.rcTimer = setTimeout(() => { if (tok === G.token) connectGuest(); }, 2500);
  render();
}

function guestFail(type) {
  clearTimeout(G.joinTimer);
  if (type === "full") { goHome(`Room ${G.code} is full: it already has four players.`); return; }
  if (type === "started") { goHome(`The game in room ${G.code} has already started.`); return; }
  if (G.state || G.lobby) { G.oppLeft = true; scheduleReconnect(); return; }
  if (type !== "peer-unavailable" && type !== "closed" && G.tries < 3) {
    G.tries++;
    const tok = G.token;
    clearTimeout(G.rcTimer);
    G.rcTimer = setTimeout(() => { if (tok === G.token) connectGuest(); }, 1500 * G.tries);
    return;
  }
  const code = G.code;
  goHome(type === "peer-unavailable" || type === "timeout"
    ? `Room ${code} not found. Check the code. Your friend must keep their page open.`
    : `Couldn't join room ${code}. Try again.`, code);
}

// Heartbeat: notice friends who vanished, and repeat the table so one lost message can't leave anyone stuck.
setInterval(() => {
  if (G.mode === "host") {
    let changed = false;
    for (let i = 1; i < 4; i++) {
      const x = G.seats[i];
      if (!x || !x.conn || !x.conn.open) continue;
      sendTo(i, { type: "ping" });
      if (Date.now() - x.lastSeen > 15000 && !x.away) { x.away = true; x.awayAt = Date.now(); changed = true; }
    }
    broadcast();
    if (changed) { render(); runBots(); }
    return;
  }
  if (G.mode !== "guest" || !G.conn || !G.conn.open) return;
  send({ type: "ping" });
  if (G.waitId && G.lastActMsg && G.lastActMsg.id === G.waitId) send(G.lastActMsg);
  if (Date.now() - G.lastSeen > 15000) guestLost();
}, 4000);

// ----- keep the screen on, and pick up where we left off after switching apps -----
const Wake = { lock: null, asking: false };
const busy = () => ["lobby", "joining", "wait", "game"].includes(G.screen);
function syncWake() {
  const want = busy() && document.visibilityState === "visible";
  if (!("wakeLock" in navigator)) return;
  if (want && !Wake.lock && !Wake.asking) {
    Wake.asking = true;
    navigator.wakeLock.request("screen").then((l) => {
      Wake.asking = false; Wake.lock = l;
      l.addEventListener("release", () => { if (Wake.lock === l) Wake.lock = null; });
      if (!busy()) { Wake.lock = null; l.release().catch(() => {}); }
    }).catch(() => { Wake.asking = false; });
  } else if (!want && Wake.lock) {
    const l = Wake.lock; Wake.lock = null; l.release().catch(() => {});
  }
}
function backInFront() {
  if (document.visibilityState !== "visible") return;
  syncWake();
  if (!online()) return;
  if (window.relayWake) relayWake();
  if (G.mode === "host") { for (let i = 1; i < 4; i++) sendTo(i, { type: "ping" }); broadcast(); return; }
  const quiet = !G.conn || !G.conn.open || Date.now() - G.lastSeen > 6000;
  if (G.screen === "joining") { G.tries = 0; connectGuest(); }
  else if ((G.state || G.lobby) && quiet) { G.tries = 0; G.oppLeft = true; clearTimeout(G.rcTimer); G.reconnecting = true; render(); connectGuest(); }
  else if (G.conn && G.conn.open) send({ type: "ping" });
}
document.addEventListener("visibilitychange", backInFront);
addEventListener("pageshow", backInFront);
addEventListener("online", () => { backInFront(); if (G.screen === "home") render(); });
addEventListener("offline", () => { if (G.screen === "home") render(); });
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}

// ---------------- Drawing ----------------

const fmt = (n) => n.toLocaleString("en-IN");
function circlePick(name, legend, options, current, label = (o) => o) {
  return `<fieldset class="circle-pick"><legend>${legend}</legend>
    <div class="opts">${options.map((o) => `<label><input type="radio" name="${name}" value="${o}" ${current === o ? "checked" : ""}><span>${label(o)}</span></label>`).join("")}</div>
  </fieldset>`;
}
function muteHtml() {
  const on = Sound.mode !== "off";
  return `<button class="text mute" data-a="mute" aria-pressed="${on}" title="Turn sound ${on ? "off" : "on"}">Sound: ${on ? "on" : "off"}</button>`;
}
function todayLine() {
  const d = new Date(), p = (n) => String(n).padStart(2, "0");
  return `Date: ${p(d.getDate())}/${p(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`;
}
// A chit: a scrap of paper, folded shut or opened with the role written on it.
function chitHtml(r, extra = "") {
  if (r < 0) return `<span class="chit folded ${extra}" aria-label="Folded chit"><span class="fold" aria-hidden="true"></span></span>`;
  return `<span class="chit open r${r} ${extra}"><b>${ROLES[r].n}</b><small>${fmt(ROLES[r].p)}</small></span>`;
}
const youName = (s, i) => (i === G.me ? "You" : s.names[i]);

function render() {
  syncWake();
  if (G.screen === "home") return renderHome();
  if (G.screen === "lobby") return renderLobby();
  if (G.screen === "wait") return renderWait();
  if (G.screen === "joining") {
    $app.innerHTML = `
      <h1 class="small">Badshah Wazir Chor Sipahi</h1>
      <h2>Joining room ${esc(G.code)}</h2>
      <p class="pencil" role="status">${G.joinSlow
        ? "Waiting for your friend to open the game. If they just sent you the link, they may still be in WhatsApp. Wrong code? Cancel and check it."
        : "Connecting to your friend…"}</p>
      <button class="text" data-a="home">Cancel</button>`;
    return;
  }
  renderGame();
}

function renderHome() {
  const invite = urlRoom && !G.error ? urlRoom : "";
  const code = G.lastCode || urlRoom;
  $app.innerHTML = `
    <p class="dateline runline pencil"><a class="runhead" href="./">Back Bench, page 6</a><span>${todayLine()}</span></p>
    <h1 class="bwcs-title">Badshah Wazir Chor Sipahi</h1>
    <div class="bwcs-demo" aria-hidden="true">${chitHtml(BAD)}${chitHtml(WAZ)}${chitHtml(-1)}${chitHtml(-1)}</div>
    <p class="lede">Four chits, four friends, and the Wazir has to catch the Chor. In India it's Raja Mantri Chor Sipahi.</p>
    ${G.error ? `<p class="err" role="alert">${esc(G.error)}</p>` : ""}
    ${invite ? `<p class="invited">You're invited to room <strong>${esc(invite)}</strong>. Write your name, then join.</p>` : ""}

    <div class="line name-line"><label for="name">Name:</label><input type="text" id="name" maxlength="16" value="${esc(savedName())}" placeholder="write your name" autocomplete="nickname"></div>
    ${invite ? `<button class="ink" data-a="join">Join room ${esc(invite)}</button>` : ""}

    ${circlePick("rounds", "Rounds:", ROUNDS, G.rounds)}

    <h2>Play with friends</h2>
    <p>Start a room for up to four. The computer sits in any empty seat.</p>
    ${navigator.onLine === false ? `<p class="pencil" role="status">You're offline. Play the computer until you're back online.</p>` : ""}
    <button class="${invite ? "pen" : "ink"}" data-a="create">Start a room</button>
    <div class="join">
      <label for="code">Got a code?</label>
      <input type="text" id="code" placeholder="ABCD" value="${esc(code)}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go">
      <button class="pen" data-a="join">Join</button>
    </div>

    <h2>Practice</h2>
    <p>You and three computers: ${BOTS.slice(0, 3).join(", ")}.</p>
    <button class="pen" data-a="cpu">Play the computer</button>

    <details class="how-box">
    <summary>How to play</summary>
    <ol class="how">
      <li>Four chits: Badshah 1000, Wazir 800, Sipahi 500, Chor 0. Everyone gets one.</li>
      <li>The Badshah and the Wazir open theirs. The Wazir has to guess which of the other two is the Chor.</li>
      <li>Right, and everyone keeps their points. Wrong, and the Wazir's 800 goes to the Chor.</li>
      <li>Most points after the last round wins.</li>
    </ol>
    </details>
    <p class="pencil sound-line">${muteHtml()}</p>
    <p class="other-game">Also on the back bench: <a href="cricket.html">Hand Cricket</a>, <a href="dots.html">Dots and Boxes</a>, <a href="zero.html">Zero Kaata</a>, <a href="book.html">Book Cricket</a>, <a href="njjc.html">Naam Jagah Janwar Cheez</a>, <a href="phansi.html">Phansi</a>. <a class="contents" href="./">Contents</a></p>`;
}

function seatList(names, me, waiting) {
  return `<ol class="seat-list">${[0, 1, 2, 3].map((i) => {
    const n = names[i];
    return `<li style="color:${PEN[i]}">${n ? esc(n) + (i === me ? " (you)" : i === 0 ? " (started the room)" : "") : `<span class="pencil">${waiting}</span>`}</li>`;
  }).join("")}</ol>`;
}

function renderLobby() {
  const link = `${location.origin}${location.pathname}?room=${G.code}`;
  const friends = G.seats.filter(Boolean).length;
  $app.innerHTML = `
    <h1 class="small">Badshah Wazir Chor Sipahi</h1>
    <h2>Your room code</h2>
    <div class="bigcode" aria-label="Room code ${esc(G.code.split("").join(" "))}">${esc(G.code)}</div>
    <p class="invite">${esc(link)}</p>
    <div class="row">
      <a class="ink wa" href="https://wa.me/?text=${encodeURIComponent(`Badshah Wazir Chor Sipahi khelega? Room ${G.code}: ${link}`)}" target="_blank" rel="noopener">Send on WhatsApp</a>
      ${navigator.share ? `<button class="pen" data-a="share" data-link="${esc(link)}">Share another way</button>` : ""}
      <button class="pen" data-a="copy" data-link="${esc(link)}">Copy link</button>
    </div>
    <h2>Players</h2>
    ${seatList(lobbyNames(), 0, "waiting… (or the computer)")}
    <p class="${G.error ? "err" : "pencil"}" role="status">${G.error ? esc(G.error) : !G.hostReady ? "Opening the room…"
      : friends === 3 ? "Everyone's here." : `Waiting for friends. Start when you're ready: the computer takes the empty seat${friends === 2 ? "" : "s"}.`}</p>
    ${circlePick("rounds", "Rounds:", ROUNDS, G.rounds)}
    <div class="choices"><button class="ink" data-a="start" ${G.hostReady ? "" : "disabled"}>Start the game</button>
    <button class="text" data-a="home">Cancel</button></div>`;
}

function renderWait() {
  const names = G.lobby || [];
  $app.innerHTML = `
    <h1 class="small">Badshah Wazir Chor Sipahi</h1>
    <h2>Room ${esc(G.code)}</h2>
    ${seatList(names, G.me, "waiting…")}
    <p class="pencil" role="status">${G.oppLeft ? (G.reconnecting ? "Connection lost. Reconnecting…" : `Couldn't reconnect. <button class="text" data-a="retry">Try again</button>`)
      : `Waiting for ${esc(names[0] || "your friend")} to start the game.`}</p>
    <button class="text" data-a="home">Leave</button>`;
}

function renderGame() {
  const s = view();
  if (!s) return;
  stateSounds(s);
  const me = G.me;
  const offline = G.mode === "guest" && (!G.conn || !G.conn.open);
  const waz = seatOf(s, WAZ), bad = seatOf(s, BAD), myRole = s.chits[me];
  const roundKey = s.mid + ":" + s.round;
  const opened = G.opened === roundKey || s.phase !== "guess";
  const iGuess = s.phase === "guess" && waz === me && !offline && !G.waitId;
  const suspects = [0, 1, 2, 3].filter((i) => i !== bad && i !== waz);
  const animKey = s.mid + ":" + s.seq + ":" + opened, fresh = animKey !== G.animKey; // unfold only what just opened
  G.animKey = animKey;

  const order = [me, ...[0, 1, 2, 3].filter((i) => i !== me)];
  const seats = order.map((i) => {
    const away = G.mode === "host" && i > 0 && G.seats[i] && G.seats[i].away;
    const tag = i === me ? " (you)" : s.bots[i] ? " (computer)" : away ? " (away)" : "";
    let chit;
    if (i === me && !opened) chit = `<button class="chit folded mine" data-a="open" aria-label="Open your chit"><span class="fold" aria-hidden="true"></span><span class="tap">Tap to open</span></button>`;
    else chit = chitHtml(s.chits[i], (fresh ? "fresh " : "") + (s.phase !== "guess" && s.guess === i ? (s.right ? "caught" : "wrong") : "") + (s.phase === "guess" && iGuess && suspects.includes(i) ? " suspect" : ""));
    const gain = s.phase !== "guess" ? `<span class="gain">+${fmt(s.last[i])}</span>` : "";
    return `<div class="seat" style="--pen:${PEN[i]}">
      <p class="who">${esc(s.names[i])}<small>${tag}</small></p>
      ${chit}
      <p class="tot"><span aria-label="${s.pts[i]} points">${fmt(s.pts[i])}</span> ${gain}</p></div>`;
  }).join("");

  let call = "", sub = "", choices = "";
  if (offline) call = "";
  else if (s.phase === "guess") {
    call = `Badshah: ${esc(youName(s, bad))}. Wazir: ${esc(youName(s, waz))}.`;
    if (iGuess) {
      sub = "You're the Wazir. Who is the Chor?";
      choices = `<div class="choices guess">${suspects.map((i) => `<button class="ink" data-a="guess" data-t="${i}" style="--pen:${PEN[i]}">${esc(s.names[i])} is the Chor</button>`).join("")}</div>`;
    } else if (waz === me) sub = "Sending…";
    else {
      const thinking = s.bots[waz] ? `${esc(s.names[waz])} is thinking…` : `${esc(s.names[waz])}, find the Chor!`;
      sub = myRole === CHOR && opened ? `You're the Chor. Keep a straight face! ${thinking}`
        : myRole === SIP && opened ? `You're the Sipahi. ${thinking}` : thinking;
    }
  } else {
    const chor = seatOf(s, CHOR);
    call = s.right ? `Chor pakda gaya! ${esc(youName(s, waz))} caught ${chor === me ? "you" : esc(s.names[chor])}.`
      : `Galat! ${esc(youName(s, chor))} ${chor === me ? "were" : "was"} the Chor.`;
    sub = s.right ? "" : `${esc(youName(s, waz))} ${waz === me ? "lose" : "loses"} the 800. It goes to the Chor.`;
    if (s.phase === "reveal") choices = `<div class="choices"><button class="ink" data-a="next" ${offline || G.waitId ? "disabled" : ""}>Next round (${s.round + 1} of ${s.rounds})</button></div>`;
  }

  let notice = "";
  if (G.mode === "guest" && offline) notice = `<p class="notice" role="status">${G.reconnecting ? "Connection lost. Reconnecting…" : `Couldn't reconnect. <button class="text" data-a="retry">Try again</button>`}</p>`;
  if (G.mode === "host" && s.phase === "guess" && waz > 0 && G.seats[waz] && G.seats[waz].away)
    notice = `<p class="notice" role="status">${esc(s.names[waz])} is away. If they don't come back soon, the computer will guess for them.</p>`;

  // The tally, the way it was kept in the back of the copy.
  const tally = s.hist.length ? `<table class="tally"><thead><tr><th></th>${[0, 1, 2, 3].map((i) => `<th style="color:${PEN[i]}">${esc(s.names[i])}</th>`).join("")}</tr></thead>
    <tbody>${s.hist.map((h, r) => `<tr><th>${r + 1}</th>${h.map((x) => `<td>${fmt(x)}</td>`).join("")}</tr>`).join("")}</tbody>
    <tfoot><tr><th>Total</th>${s.pts.map((x) => `<td>${fmt(x)}</td>`).join("")}</tr></tfoot></table>` : "";

  let result = "";
  if (s.phase === "over") {
    const top = Math.max(...s.pts), winners = [0, 1, 2, 3].filter((i) => s.pts[i] === top);
    const iWon = winners.includes(me);
    const head = winners.length > 1 ? `${winners.map((i) => esc(youName(s, i))).join(" and ")} tie on ${fmt(top)}!`
      : iWon ? `You win with ${fmt(top)}!` : `${esc(s.names[winners[0]])} wins with ${fmt(top)}`;
    const canRematch = G.mode !== "guest" || (G.conn && G.conn.open);
    result = `<div class="result">
      <h2 class="${iWon ? "win" : "lose"}">${head}</h2>
      ${s.wins.some((w, i) => w !== (winners.includes(i) ? 1 : 0)) ? `<p class="pencil">Games won: ${[0, 1, 2, 3].map((i) => `${esc(youName(s, i))} ${s.wins[i]}`).join(", ")}.</p>` : ""}
      <div class="choices"><button class="ink" data-a="rematch" ${canRematch && !G.waitId ? "" : "disabled"}>${iWon ? "Play again" : "Badla lena hai?"}</button>
      <button class="pen" data-a="home">Home</button></div></div>`;
  }

  const confirm = G.confirmLeave ? `<div class="confirm" role="alertdialog" aria-label="Leave the game?"><p>Leave the game?${G.mode === "host" ? " It ends for everyone." : ""}</p>
    <div class="choices"><button class="ink" data-a="home">Leave</button><button class="pen" data-a="stay">Keep playing</button></div></div>` : "";

  const canTease = G.mode === "cpu" || (online() && !offline);
  const teases = !canTease ? "" : G.teaseOpen
    ? `<p class="teases open">${Object.entries(PHRASES).map(([k, t]) => `<button class="tease" data-a="tease" data-v="${k}">${t}</button>`).join(" ")} <button class="text say" data-a="say">close</button></p>`
    : `<p class="teases"><button class="text say" data-a="say">Say something</button></p>`;
  const bubble = G.bubble ? `<p class="dots-bubble" style="color:${PEN[G.bubble.who]}" role="status">${esc(G.bubble.who === me ? "You" : s.names[G.bubble.who])}: “${esc(G.bubble.text)}”</p>` : "";

  const where = G.mode === "cpu" ? "vs computer" : `room ${esc(G.code)}`;
  $app.innerHTML = `
    <div class="gamehead"><h1 class="small">Badshah Wazir Chor Sipahi</h1><span class="pencil">${where}, round ${s.round} of ${s.rounds}</span>
      <div class="tools">${muteHtml()}<button class="leave" data-a="leave">Leave</button></div></div>
    ${confirm}
    ${notice}
    <p class="call" aria-live="polite">${call}</p>
    <p class="sub pencil" aria-live="polite">${sub}</p>
    <div class="desk">${seats}</div>
    ${choices}
    ${bubble}
    ${result}
    ${tally}
    ${teases}`;
  if (s.phase === "over" && G.shownOver !== s.mid) {
    G.shownOver = s.mid;
    setTimeout(() => $app.querySelector(".result")?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "nearest" }), 600);
  }
}

// ---------------- Events ----------------

function readHomeInputs() {
  const r = $app.querySelector("input[name=rounds]:checked");
  if (r) G.rounds = Number(r.value);
  saveOpts();
}

function startCpu() {
  readHomeInputs();
  cleanupPeer();
  newToken();
  G.mode = "cpu"; G.me = 0; G.code = ""; G.error = ""; G.played = "";
  G.name = myName();
  const pool = BOTS.filter((b) => b.toLowerCase() !== G.name.toLowerCase()).slice(0, 3);
  G.state = newState([G.name, ...pool], [false, true, true, true], G.rounds);
  G.screen = "game";
  save(); render(); runBots();
}

function handle(a, el) {
  Sound.play("click");
  switch (a) {
    case "create": readHomeInputs(); return startHost({});
    case "join": readHomeInputs(); return joinRoom(urlRoom && el.classList.contains("ink") ? urlRoom : "");
    case "cpu": return startCpu();
    case "start": return startGame();
    case "open": { const s = view(); if (s) { G.opened = s.mid + ":" + s.round; Sound.play("line"); render(); $app.querySelector(".seat .chit")?.focus?.(); } return; }
    case "guess": return act({ type: "guess", t: Number(el.dataset.t) });
    case "next": return act({ type: "next" });
    case "rematch": return act({ type: "rematch" });
    case "leave":
      if (G.state && G.state.phase !== "over" && (G.state.seq > 0 || online())) { G.confirmLeave = true; render(); $app.querySelector(".confirm .pen")?.focus(); return; }
      return goHome();
    case "stay": G.confirmLeave = false; return render();
    case "home": return goHome();
    case "retry": G.tries = 0; G.reconnecting = true; render(); return connectGuest();
    case "mute": Sound.cycle(); return render();
    case "say": G.teaseOpen = !G.teaseOpen; render(); return $app.querySelector(G.teaseOpen ? ".tease" : ".say")?.focus();
    case "tease": return tease(el.dataset.v);
    case "share": return shareInvite(el);
    case "copy": return copyText(el.dataset.link, el);
  }
}

$app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-a]");
  if (!el || el.disabled) return;
  if (el.tagName === "A") return; // WhatsApp link opens by itself
  handle(el.dataset.a, el);
});
$app.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "code") handle("join", e.target);
  if (e.key === "Escape" && G.confirmLeave) { G.confirmLeave = false; render(); }
});
$app.addEventListener("change", (e) => { if ((G.screen === "home" || G.screen === "lobby") && e.target.name) readHomeInputs(); });

async function shareInvite(btn) {
  const link = btn.dataset.link;
  if (navigator.share) {
    try { await navigator.share({ title: "Badshah Wazir Chor Sipahi", text: `Badshah Wazir Chor Sipahi khelega? Room ${G.code}`, url: link }); return; } catch (e) { if (e && e.name === "AbortError") return; }
  }
  copyText(link, btn);
}
function copyText(text, btn) {
  const done = () => { btn.textContent = "Copied!"; };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback);
  else fallback();
  function fallback() {
    const t = document.createElement("textarea");
    t.value = text; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch {}
    t.remove();
    btn.textContent = ok ? "Copied!" : "Copy the link above";
  }
}

// ---------------- Start ----------------

(() => {
  const g = store.get("bwcs-game");
  if (g && g.mode === "guest" && g.code) { G.resumeName = g.name; joinRoom(g.code); return; }
  if (g && g.mode === "host" && g.code) {
    const s = g.state ? cleanState(g.state) : null;
    if (s) G.played = s.mid + ":" + s.seq;
    G.resumeName = g.name;
    startHost({ code: g.code, state: s, seats: g.seats });
    if (!s && g.name) { G.name = g.name; render(); }
    return;
  }
  if (g && g.mode === "cpu" && g.state) {
    const s = cleanState(g.state);
    if (s) { G.mode = "cpu"; G.me = 0; G.name = g.name; G.state = s; G.screen = "game"; G.played = s.mid + ":" + s.seq; render(); runBots(); return; }
  }
  render();
})();
