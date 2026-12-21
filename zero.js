// Zero Kaata — noughts and crosses on the back bench, in the same notebook.
// Play a friend online (through the free relays in relay.js), pass the phone, or play the computer.
"use strict";

const PEER_PREFIX = "hand-cricket-school-zero-v1-";
const SIZES = [3];                     // one board size (kept for the shared options code)
const PEN = ["#16307e", "#c0282d"];    // zeros in blue ballpoint, crosses in red pen
const PHRASES = { oye: "Chal oye!", aaja: "Aaja, aaja!", bachgaya: "Bach gaya!", kyabaat: "Kya baat hai!", hehe: "Hehe!" };
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

// ---------------- Rules ----------------
// Squares 0–8, left to right, top to bottom. Each holds -1 (empty), 0 (zero) or 1 (cross).

const rid = () => Math.random().toString(36).slice(2, 10);

function newState(names, first, wins = [0, 0], draws = 0) {
  return { names, first, turn: first, wins, draws, cells: Array(9).fill(-1), phase: "play", seq: 0, mid: rid(), last: null, line: null };
}

function winLine(cells) {
  for (const l of LINES) { const [a, b, c] = l; if (cells[a] >= 0 && cells[a] === cells[b] && cells[b] === cells[c]) return l; }
  return null;
}

function apply(s, p, a) {
  if (!s || !a) return null;
  if (a.type === "mark") {
    const i = Number(a.i);
    if (s.phase !== "play" || s.turn !== p || !Number.isInteger(i) || i < 0 || i > 8 || s.cells[i] >= 0) return null;
    const t = JSON.parse(JSON.stringify(s));
    t.cells[i] = p;
    t.last = { i, p };
    const l = winLine(t.cells);
    if (l) { t.line = l; t.phase = "over"; t.wins[p]++; }
    else if (t.cells.every((c) => c >= 0)) { t.phase = "over"; t.draws++; }
    else t.turn = 1 - p;
    t.seq++;
    return t;
  }
  if (a.type === "rematch") {
    if (s.phase !== "over") return null;
    const t = newState(s.names.slice(), 1 - s.first, s.wins.slice(), s.draws); // the other player starts
    t.seq = s.seq + 1;
    return t;
  }
  return null;
}

// Checks a state that came over the network before using it.
function cleanState(s) {
  try {
    if (!s || typeof s !== "object") return null;
    const own = (x) => x === -1 || x === 0 || x === 1;
    if (!Array.isArray(s.cells) || s.cells.length !== 9 || !s.cells.every(own)) return null;
    if (![0, 1].includes(s.turn) || ![0, 1].includes(s.first) || !["play", "over"].includes(s.phase)) return null;
    const num = (x) => Number.isInteger(x) && x >= 0 && x < 10000;
    if (!Array.isArray(s.wins) || s.wins.length !== 2 || !s.wins.every(num) || !num(s.draws) || !Number.isInteger(s.seq)) return null;
    const names = Array.isArray(s.names) ? s.names.map((x) => String(x || "Player").slice(0, 16)) : null;
    if (!names || names.length !== 2) return null;
    const sq = (x) => Number.isInteger(x) && x >= 0 && x <= 8;
    const last = s.last && sq(s.last.i) ? { i: s.last.i, p: s.last.p === 1 ? 1 : 0 } : null;
    const line = Array.isArray(s.line) && s.line.length === 3 && s.line.every(sq) ? s.line.slice() : null;
    return { names, first: s.first, turn: s.turn, wins: s.wins.slice(), draws: s.draws, cells: s.cells.slice(), phase: s.phase,
      seq: s.seq, mid: String(s.mid || ""), last, line };
  } catch { return null; }
}

// ---------------- Computer ----------------
// Easy: takes a win when it sees one, often misses your threats. Sneaky: plays it properly, but slips now and then.

const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
const freeSquares = (cells) => cells.map((c, i) => (c < 0 ? i : -1)).filter((i) => i >= 0);
const winsWith = (cells, i, p) => { const c = cells.slice(); c[i] = p; return !!winLine(c); };

function bestValue(cells, me, turn, depth) {
  const l = winLine(cells);
  if (l) return cells[l[0]] === me ? 10 - depth : depth - 10;
  const free = freeSquares(cells);
  if (!free.length) return 0;
  let best = turn === me ? -99 : 99;
  for (const i of free) {
    cells[i] = turn;
    const v = bestValue(cells, me, 1 - turn, depth + 1);
    cells[i] = -1;
    best = turn === me ? Math.max(best, v) : Math.min(best, v);
  }
  return best;
}

function cpuMove(s, level) {
  const p = s.turn, free = freeSquares(s.cells);
  if (!free.length) return null;
  const wins = free.filter((i) => winsWith(s.cells, i, p));
  if (wins.length) return pickOne(wins);
  const blocks = free.filter((i) => winsWith(s.cells, i, 1 - p));
  if (level === "easy") return blocks.length && Math.random() < 0.5 ? pickOne(blocks) : pickOne(free);
  if (blocks.length) return pickOne(blocks);
  if (free.length === 9) return pickOne([0, 2, 4, 6, 8]);
  if (Math.random() < 0.15) return pickOne(free); // a slip: sneaky is beatable
  let best = -Infinity, pool = [];
  for (const i of free) {
    const c = s.cells.slice(); c[i] = p;
    const v = bestValue(c, p, 1 - p, 1);
    if (v > best) { best = v; pool = [i]; } else if (v === best) pool.push(i);
  }
  return pickOne(pool);
}

// ---------------- App state ----------------

const G = {
  screen: "home", mode: null,  // mode: here | cpu | host | guest
  me: 0, state: null, name: "", code: "", error: "", lastCode: "",
  size: 4, cpuLevel: "sneaky",
  peer: null, conn: null, token: 0, hostReady: false, guestCid: "",
  lastSeen: 0, lastAck: 0, actId: 0, waitId: 0, pending: null, lastActMsg: null,
  oppLeft: false, reconnecting: false, tries: 0, rcTimer: 0, joinTimer: 0, joinSlow: false,
  confirmLeave: false, teaseOpen: false, bubble: null, lastTease: 0, cpuTimer: 0, played: -1,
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
(() => {
  const o = store.get("zero-opts", "localStorage") || {};
  if (SIZES.includes(o.size)) G.size = o.size;
  if (o.level === "easy") G.cpuLevel = "easy";
  G.friend = typeof o.friend === "string" ? o.friend.slice(0, 16) : "";
})();
const saveOpts = () => store.set("zero-opts", { size: G.size, level: G.cpuLevel, friend: G.friend }, "localStorage");

function myName() {
  const el = document.getElementById("name");
  const n = ((el && el.value) || savedName()).trim().slice(0, 16) || "Player";
  try { localStorage.setItem("hc-name", n); } catch {}
  return n;
}
const online = () => G.mode === "host" || G.mode === "guest";
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function save() {
  if (G.mode === "guest") store.set("zero-game", { mode: "guest", code: G.code, name: G.name });
  else if (G.mode) store.set("zero-game", { mode: G.mode, code: G.code, name: G.name, state: G.state, guestCid: G.guestCid, level: G.cpuLevel });
}

function newToken() {
  G.token++;
  clearTimeout(G.rcTimer); clearTimeout(G.joinTimer); clearTimeout(G.cpuTimer);
  G.reconnecting = false; G.tries = 0; G.waitId = 0; G.pending = null; G.actId = 0; G.lastAck = 0;
  G.hostReady = false; G.confirmLeave = false; G.teaseOpen = false; G.bubble = null;
  return G.token;
}

function cleanupPeer() {
  try { G.conn && G.conn.close(); } catch {}
  try { G.peer && G.peer.destroy(); } catch {}
  G.conn = null; G.peer = null; G.state = null; G.pending = null; G.waitId = 0;
}

function goHome(error = "", code = "") {
  cleanupPeer();
  newToken();
  store.del("zero-game");
  G.screen = "home"; G.mode = null; G.error = error; G.oppLeft = false; G.lastCode = code; G.played = -1;
  if (urlRoom && !error) history.replaceState(null, "", location.pathname);
  render();
}

// ---------------- Playing ----------------

function act(a) {
  if (G.mode === "guest") {
    if (!G.conn || !G.conn.open || G.waitId) return;
    G.waitId = ++G.actId;
    if (a.type === "mark") G.pending = a;
    G.lastActMsg = { type: "action", a, id: G.waitId };
    try { G.conn.send(G.lastActMsg); } catch { G.waitId = 0; G.pending = null; }
    render();
  } else {
    localApply(G.mode === "here" ? G.state.turn : G.me, a);
  }
}

function localApply(p, a) {
  const next = apply(G.state, p, a);
  if (!next) return false;
  G.state = next;
  save();
  broadcast();
  render();
  if (G.mode === "cpu") cpuTurn();
  return true;
}

function cpuTurn() {
  const s = G.state;
  clearTimeout(G.cpuTimer);
  if (!s || s.phase !== "play" || s.turn !== 1) return;
  const tok = G.token;
  G.cpuTimer = setTimeout(() => {
    if (tok !== G.token || G.state !== s) return;
    const i = cpuMove(s, G.cpuLevel);
    if (i != null) localApply(1, { type: "mark", i });
  }, 550 + Math.random() * 450);
}

function send(msg) { if (G.conn && G.conn.open) { try { G.conn.send(msg); } catch {} } }
function broadcast() { if (G.mode === "host" && G.state) send({ type: "state", s: G.state, ack: G.lastAck }); }

// Sounds for what just happened, once per move (never again after a refresh).
function moveSounds(s) {
  if (!s || s.seq === G.played) return;
  const first = G.played === -1;
  G.played = s.seq;
  if (first) return;
  if (s.seq === 0) { Sound.play("toss"); return; }
  if (s.phase === "over") {
    const w = s.line ? s.cells[s.line[0]] : -1;
    Sound.play(w >= 0 ? "box" : "line", 1);
    Sound.play(w < 0 ? "tie" : G.mode === "here" || w === G.me ? "win" : "lose", 0.5);
    return;
  }
  if (s.last) Sound.play("line");
}

// ---------------- Teases ----------------

function tease(k) {
  if (!PHRASES[k] || Date.now() - G.lastTease < 1500) return;
  G.lastTease = Date.now(); G.teaseOpen = false;
  showBubble(G.me, PHRASES[k], k);
  if (online()) send({ type: "tease", k });
  else if (G.mode === "cpu" && Math.random() < 0.5) setTimeout(() => G.mode === "cpu" && showBubble(1, PHRASES.hehe, "hehe"), 1200);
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

function startHost({ code, state, guestCid } = {}) {
  if (noPeerLib()) return;
  cleanupPeer();
  newToken();
  G.mode = "host"; G.me = 0; G.error = ""; G.guestCid = guestCid || "";
  G.code = code || genCode();
  G.name = state ? state.names[0] : myName();
  G.state = state || null;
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
  conn.on("data", (d) => {
    if (tok !== G.token || !d || typeof d !== "object") return;
    if (d.type === "hello") {
      const cur = G.conn, cid = String(d.cid || "");
      const same = cid && cid === G.guestCid;
      const curAlive = !same && cur && cur !== conn && cur.open && Date.now() - G.lastSeen < 12000;
      if (curAlive || (!same && G.guestCid && G.state && G.state.seq > 0 && Date.now() - G.lastSeen < 12000)) {
        try { conn.send({ type: "full" }); } catch {}
        setTimeout(() => { try { conn.close(); } catch {} }, 800);
        return;
      }
      if (cur && cur !== conn) { try { cur.send({ type: "replaced" }); } catch {} setTimeout(() => { try { cur.close(); } catch {} }, 800); }
      G.conn = conn; G.lastSeen = Date.now(); G.lastAck = 0; G.guestCid = cid;
      const guest = String(d.name || "Friend").slice(0, 16) || "Friend";
      if (!G.state) G.state = newState([G.name, guest], Math.random() < 0.5 ? 0 : 1);
      else G.state.names[1] = guest;
      G.screen = "game"; G.oppLeft = false;
      save(); broadcast(); render();
      return;
    }
    if (conn !== G.conn) return;
    G.lastSeen = Date.now();
    if (G.oppLeft) { G.oppLeft = false; render(); }
    if (d.type === "ping") send({ type: "pong" });
    else if (d.type === "tease" && PHRASES[d.k]) showBubble(1, PHRASES[d.k], d.k);
    else if (d.type === "action" && d.a && typeof d.a === "object") {
      const id = Number(d.id) || 0;
      if (id && id <= G.lastAck) { broadcast(); return; } // a copy we already handled
      G.lastAck = id;
      if (!localApply(1, d.a)) broadcast(); // refused: still answer, so the friend isn't stuck waiting
    }
  });
  conn.on("close", () => {
    if (tok !== G.token || conn !== G.conn) return;
    G.conn = null; G.oppLeft = true; render();
  });
  conn.on("error", () => {});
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
    // Keep knocking for a while: the friend who sent the link may still be in WhatsApp.
    const conn = peer.connect(PEER_PREFIX + code, { wait: 45000 });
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
  if (d.type === "tease" && PHRASES[d.k]) { showBubble(0, PHRASES[d.k], d.k); return; }
  if (d.type !== "state") return;
  const s = cleanState(d.s);
  if (!s) return;
  if (G.state && s.mid === G.state.mid && s.seq < G.state.seq) return; // an older copy arriving late
  const same = G.screen === "game" && !G.oppLeft && G.state && s.mid === G.state.mid && s.seq === G.state.seq;
  G.state = s;
  const acked = G.waitId && Number(d.ack) >= G.waitId;
  if (acked) { G.waitId = 0; G.pending = null; }
  if (same && !acked) return;
  G.screen = "game"; G.oppLeft = false; G.error = "";
  render();
}

function guestLost() {
  if (G.mode !== "guest") return;
  try { G.conn && G.conn.close(); } catch {}
  G.conn = null; G.oppLeft = true; G.waitId = 0; G.pending = null;
  if (!G.state) { guestFail("closed"); return; }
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
  if (type === "full") { goHome(`Room ${G.code} already has two players.`); return; }
  if (G.state) { G.oppLeft = true; scheduleReconnect(); return; }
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

// Heartbeat: notice a friend who vanished, and repeat the board so one lost message can't leave anyone stuck.
setInterval(() => {
  if (!online() || !G.conn || !G.conn.open) return;
  send({ type: "ping" });
  if (G.mode === "host" && G.state && !G.oppLeft) broadcast();
  if (G.mode === "guest" && G.waitId && G.lastActMsg && G.lastActMsg.id === G.waitId) send(G.lastActMsg);
  if (Date.now() - G.lastSeen > 15000) {
    if (G.mode === "host") { if (!G.oppLeft) { G.oppLeft = true; render(); } }
    else guestLost();
  }
}, 4000);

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
  if (G.mode === "host") { if (G.conn && G.conn.open) { send({ type: "ping" }); broadcast(); } return; }
  const quiet = !G.conn || !G.conn.open || Date.now() - G.lastSeen > 6000;
  if (G.screen === "joining") { G.tries = 0; connectGuest(); }
  else if (G.state && quiet) { G.tries = 0; G.oppLeft = true; clearTimeout(G.rcTimer); G.reconnecting = true; render(); connectGuest(); }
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

const CELL = 100, PAD = 14, W = CELL * 3 + PAD * 2;
const centre = (i) => [PAD + (i % 3) * CELL + CELL / 2, PAD + Math.floor(i / 3) * CELL + CELL / 2];

// A zero is one loop of the pen that overlaps where it started; a cross is two strokes.
function markSVG(p, i, cls) {
  const [x, y] = centre(i), r = 29;
  if (p === 0) return `<path class="${cls}" d="M${x + 3} ${y - r} C${x + r * 1.36} ${y - r} ${x + r * 1.3} ${y + r} ${x} ${y + r} C${x - r * 1.34} ${y + r} ${x - r * 1.3} ${y - r * 1.04} ${x + 8} ${y - r - 3}" stroke="${PEN[0]}" pathLength="1"/>`;
  return `<path class="${cls}" d="M${x - r} ${y - r + 2} L${x + r - 2} ${y + r} M${x + r} ${y - r} L${x - r + 3} ${y + r - 2}" stroke="${PEN[1]}" pathLength="1"/>`;
}

function boardSVG(s, opts = {}) {
  const a = PAD + CELL, b = PAD + CELL * 2, lo = PAD + 4, hi = W - PAD - 4;
  const grid = `<path class="grid" d="M${a} ${lo} L${a + 2} ${hi} M${b} ${lo + 3} L${b - 1} ${hi} M${lo} ${a} L${hi} ${a - 2} M${lo + 2} ${b} L${hi} ${b + 1}"/>`;
  let marks = "", cells = "";
  s.cells.forEach((p, i) => {
    const [x, y] = centre(i), r = Math.floor(i / 3) + 1, c = (i % 3) + 1;
    if (p >= 0) marks += markSVG(p, i, "mark" + (s.last && s.last.i === i ? " fresh" : ""));
    else if (opts.pending && Number(opts.pending.i) === i) marks += markSVG(opts.mine, i, "pendingmark");
    else if (opts.live) {
      cells += `<g class="cell" data-a="cell" data-i="${i}" role="button" tabindex="0" aria-label="Row ${r}, column ${c}, empty">` +
        `<rect class="hit" x="${x - CELL / 2 + 3}" y="${y - CELL / 2 + 3}" width="${CELL - 6}" height="${CELL - 6}"/>${markSVG(opts.mine, i, "ghost")}</g>`;
    }
  });
  let strike = "";
  if (s.line) {
    const [x1, y1] = centre(s.line[0]), [x2, y2] = centre(s.line[2]);
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), ex = (dx / len) * 34, ey = (dy / len) * 34;
    strike = `<line class="strike" x1="${x1 - ex}" y1="${y1 - ey}" x2="${x2 + ex}" y2="${y2 + ey}" stroke="${PEN[s.cells[s.line[0]]]}" pathLength="1"/>`;
  }
  const said = s.cells.map((p, i) => (p >= 0 ? `Row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}: ${p ? "cross" : "zero"}` : "")).filter(Boolean).join(". ");
  return `<svg class="zero-board${opts.live ? " live" : ""}" viewBox="0 0 ${W} ${W}" role="group" aria-label="Board. ${said || "Empty."}">` +
    `${grid}<g class="marks">${marks}</g><g class="cells">${cells}</g>${strike}</svg>`;
}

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

// The home page's little board: a finished game, cut through once.
function demoSVG() {
  const s = newState(["A", "B"], 0);
  s.cells = [0, 1, 1, -1, 0, -1, 1, -1, 0];
  s.line = [0, 4, 8]; s.phase = "over";
  return boardSVG(s);
}

function render() {
  syncWake();
  if (G.screen === "home") return renderHome();
  if (G.screen === "lobby") return renderLobby();
  if (G.screen === "joining") {
    $app.innerHTML = `
      <h1 class="small">Zero Kaata</h1>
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
    <p class="dateline runline pencil"><a class="runhead" href="./">Back Bench, page 3</a><span>${todayLine()}</span></p>
    <h1>Zero Kaata</h1>
    <div class="zero-demo" aria-hidden="true">${demoSVG()}</div>
    <p class="lede">Noughts and crosses, back-bench style. Get three in a row and cut it with a line.</p>
    ${G.error ? `<p class="err" role="alert">${esc(G.error)}</p>` : ""}
    ${invite ? `<p class="invited">You're invited to room <strong>${esc(invite)}</strong>. Write your name, then join.</p>` : ""}

    <div class="line name-line"><label for="name">Name:</label><input type="text" id="name" maxlength="16" value="${esc(savedName())}" placeholder="write your name" autocomplete="nickname"></div>
    ${invite ? `<button class="ink" data-a="join">Join room ${esc(invite)}</button>` : ""}

    <h2>Play a friend</h2>
    <p>Start a room and send your friend the link.</p>
    ${navigator.onLine === false ? `<p class="pencil" role="status">You're offline. Pass the phone or play the computer until you're back online.</p>` : ""}
    <button class="${invite ? "pen" : "ink"}" data-a="create">Start a room</button>
    <div class="join">
      <label for="code">Got a code?</label>
      <input type="text" id="code" placeholder="ABCD" value="${esc(code)}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go">
      <button class="pen" data-a="join">Join</button>
    </div>

    <h2>Pass the phone</h2>
    <p>Two of you, one phone, taking turns.</p>
    <div class="line name-line friend-line"><label for="friend">Friend:</label><input type="text" id="friend" maxlength="16" value="${esc(G.friend)}" placeholder="their name" autocomplete="off"></div>
    <button class="pen" data-a="here">Play here</button>

    <h2>Practice</h2>
    ${circlePick("lvl", "Computer:", ["easy", "sneaky"], G.cpuLevel)}
    <p class="pencil">Sneaky hardly ever slips. Can you beat it?</p>
    <button class="pen" data-a="cpu">Play the computer</button>

    <details class="how-box">
    <summary>How to play</summary>
    <ol class="how">
      <li>One of you writes zeros in blue, the other crosses in red.</li>
      <li>Take turns writing one in an empty square.</li>
      <li>Three in a row, across, down or corner to corner, wins. Full board and no line? Barabar.</li>
    </ol>
    <p class="pencil">Whoever didn't start goes first next game.</p>
    </details>
    <p class="pencil sound-line">${muteHtml()}</p>
    <p class="other-game">Also on the back bench: <a href="cricket.html">Hand Cricket</a>, <a href="dots.html">Dots and Boxes</a>, <a href="book.html">Book Cricket</a>, <a href="badshah.html">Badshah Wazir Chor Sipahi</a>, <a href="njjc.html">Naam Jagah Janwar Cheez</a>, <a href="phansi.html">Phansi</a>. <a class="contents" href="./">Contents</a></p>`;
}

function renderLobby() {
  const link = `${location.origin}${location.pathname}?room=${G.code}`;
  $app.innerHTML = `
    <h1 class="small">Zero Kaata</h1>
    <h2>Your room code</h2>
    <div class="bigcode" aria-label="Room code ${esc(G.code.split("").join(" "))}">${esc(G.code)}</div>
    <p class="invite">${esc(link)}</p>
    <div class="row">
      <a class="ink wa" href="https://wa.me/?text=${encodeURIComponent(`Zero kaata khelega? Room ${G.code}: ${link}`)}" target="_blank" rel="noopener">Send on WhatsApp</a>
      ${navigator.share ? `<button class="pen" data-a="share" data-link="${esc(link)}">Share another way</button>` : ""}
      <button class="pen" data-a="copy" data-link="${esc(link)}">Copy link</button>
    </div>
    <p class="${G.error ? "err" : "pencil"}" role="status">${G.error ? esc(G.error) : G.hostReady ? "Waiting for your friend to join. Keep this page open." : "Opening the room…"}</p>
    <button class="text" data-a="home">Cancel</button>`;
}

function who(s, i) {
  if (G.mode === "here") return s.names[i];
  return i === G.me ? "You" : s.names[i];
}

function renderGame() {
  const s = G.state;
  if (!s) return;
  moveSounds(s);
  const me = G.me, opp = 1 - me;
  const offline = G.mode === "guest" && (!G.conn || !G.conn.open);
  const myTurn = s.phase === "play" && (G.mode === "here" || s.turn === me);
  const live = myTurn && !offline && !G.waitId && !(G.mode === "host" && G.oppLeft);
  const mine = G.mode === "here" ? s.turn : me;

  // Score row: games won in this sitting, with each player's mark.
  const scoreRow = [0, 1].map((i) => {
    const name = esc(s.names[i]) + (G.mode !== "here" && i === me ? " (you)" : "");
    const turn = s.phase === "play" && s.turn === i;
    return `<div class="dots-team p${i}" style="color:${PEN[i]}"><span class="name">${turn ? `<mark>${name}</mark>` : name} <svg class="sym" viewBox="${PAD + CELL + 14} ${PAD + CELL + 14} ${CELL - 28} ${CELL - 28}" role="img" aria-label="plays ${i ? "crosses" : "zeros"}">${markSVG(i, 4, "")}</svg></span>
      <span class="score" aria-label="${s.wins[i]} won">${s.wins[i]}</span></div>`;
  }).join("");
  const draws = s.draws ? `<p class="pencil draws">Barabar: ${s.draws}</p>` : "";

  let call = "";
  if (s.phase === "play" && !offline) {
    const name = esc(s.names[s.turn]);
    const yours = G.mode === "here" || s.turn === me;
    if (G.mode === "here") call = `${name}'s turn: write ${s.turn ? "a cross" : "a zero"}.`;
    else if (yours) call = G.waitId ? "Sending…" : !s.last ? `You start. Write ${me ? "a cross" : "a zero"}.` : "Your turn.";
    else call = !s.last ? `${name} starts.` : G.mode === "cpu" ? "Computer is thinking…" : `${name}'s turn.`;
  }

  let notice = "";
  if (G.mode === "host" && G.oppLeft) notice = `<p class="notice" role="status">${esc(s.names[1])} left the game. Waiting for them to come back…</p>`;
  if (G.mode === "guest" && offline) notice = `<p class="notice" role="status">${G.reconnecting ? "Connection lost. Reconnecting…" : `Couldn't reconnect. <button class="text" data-a="retry">Try again</button>`}</p>`;

  let result = "";
  if (s.phase === "over") {
    const w = s.line ? s.cells[s.line[0]] : -1;
    const won = G.mode !== "here" && w === me;
    const lost = w >= 0 && G.mode !== "here" && !won;
    const head = w < 0 ? "Barabar! A draw." : G.mode === "here" ? `${esc(s.names[w])} wins!` : won ? "You win!" : `${esc(s.names[w])} wins`;
    const canRematch = G.mode !== "guest" || (G.conn && G.conn.open);
    result = `<div class="result">
      <h2 class="${lost ? "lose" : "win"}">${head}</h2>
      <p class="pencil">Games: ${esc(who(s, 0))} ${s.wins[0]}, ${esc(who(s, 1))} ${s.wins[1]}${s.draws ? `, barabar ${s.draws}` : ""}.</p>
      <div class="choices"><button class="ink" data-a="rematch" ${canRematch && !G.waitId ? "" : "disabled"}>${lost ? "Badla lena hai?" : "Play again"}</button>
      <button class="pen" data-a="home">Home</button></div></div>`;
  }

  const confirm = G.confirmLeave ? `<div class="confirm" role="alertdialog" aria-label="Leave the match?"><p>Leave the match?</p>
    <div class="choices"><button class="ink" data-a="home">Leave</button><button class="pen" data-a="stay">Keep playing</button></div></div>` : "";

  const canTease = G.mode === "cpu" || (online() && !offline && !G.oppLeft && G.conn && G.conn.open);
  const teases = G.mode === "here" || !canTease ? "" : G.teaseOpen
    ? `<p class="teases open">${Object.entries(PHRASES).map(([k, t]) => `<button class="tease" data-a="tease" data-v="${k}">${t}</button>`).join(" ")} <button class="text say" data-a="say">close</button></p>`
    : `<p class="teases"><button class="text say" data-a="say">Say something to ${esc(s.names[opp])}</button></p>`;
  const bubble = G.bubble ? `<p class="dots-bubble" style="color:${PEN[G.bubble.who]}" role="status">${esc(G.bubble.who === me && G.mode !== "here" ? "You" : s.names[G.bubble.who])}: “${esc(G.bubble.text)}”</p>` : "";

  const where = G.mode === "cpu" ? "vs computer" : G.mode === "here" ? "pass the phone" : `room ${esc(G.code)}`;
  $app.innerHTML = `
    <div class="gamehead"><h1 class="small">Zero Kaata</h1><span class="pencil">${where}</span>
      <div class="tools">${muteHtml()}<button class="leave" data-a="leave">Leave</button></div></div>
    ${confirm}
    <div class="board dots-score">${scoreRow}</div>
    ${draws}
    ${notice}
    <p class="call" aria-live="polite">${call}</p>
    <div class="board-wrap">${boardSVG(s, { live, mine, pending: G.pending })}</div>
    ${bubble}
    ${result}
    ${teases}`;
  if (s.phase === "over" && G.shownOver !== s.mid) {
    G.shownOver = s.mid;
    setTimeout(() => $app.querySelector(".result")?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "nearest" }), 600);
  }
}

// ---------------- Events ----------------

function readHomeInputs() {
  const sz = $app.querySelector("input[name=size]:checked");
  if (sz) G.size = Number(sz.value);
  const lv = $app.querySelector("input[name=lvl]:checked");
  if (lv) G.cpuLevel = lv.value === "easy" ? "easy" : "sneaky";
  const f = document.getElementById("friend");
  if (f) G.friend = f.value.trim().slice(0, 16);
  saveOpts();
}

function startLocal(mode) {
  readHomeInputs();
  cleanupPeer();
  newToken();
  G.mode = mode; G.me = 0; G.code = ""; G.error = ""; G.played = -1;
  G.name = myName();
  const other = mode === "cpu" ? "Computer" : G.friend || "Friend";
  G.state = newState([G.name, other === G.name ? other + " 2" : other], mode === "cpu" ? (Math.random() < 0.5 ? 0 : 1) : 0);
  G.screen = "game";
  save();
  render();
  if (mode === "cpu") cpuTurn();
}

function handle(a, el) {
  if (a !== "cell") Sound.play("click");
  switch (a) {
    case "create": readHomeInputs(); return startHost({});
    case "join": readHomeInputs(); return joinRoom(urlRoom && el.classList.contains("ink") ? urlRoom : "");
    case "here": return startLocal("here");
    case "cpu": return startLocal("cpu");
    case "cell": {
      const i = Number(el.dataset.i);
      if (G.state && G.state.phase === "play") act({ type: "mark", i });
      return;
    }
    case "rematch": G.played = G.state ? G.state.seq : -1; act({ type: "rematch" }); return;
    case "leave":
      if (G.state && G.state.phase === "play" && G.state.seq > 0) { G.confirmLeave = true; render(); $app.querySelector(".confirm .pen")?.focus(); return; }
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
  const el = e.target.closest && e.target.closest(".cell");
  if (el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); handle("cell", el); return; }
  if (e.key === "Enter" && e.target.id === "code") handle("join", e.target);
  if (e.key === "Escape" && G.confirmLeave) { G.confirmLeave = false; render(); }
});
$app.addEventListener("change", (e) => { if (G.screen === "home" && e.target.name) readHomeInputs(); });

async function shareInvite(btn) {
  const link = btn.dataset.link;
  if (navigator.share) {
    try { await navigator.share({ title: "Zero Kaata", text: `Zero kaata khelega? Room ${G.code}`, url: link }); return; } catch (e) { if (e && e.name === "AbortError") return; }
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
  const g = store.get("zero-game");
  if (g && g.mode === "guest" && g.code) { G.resumeName = g.name; joinRoom(g.code); return; }
  if (g && g.mode === "host" && g.code && g.state) { const s = cleanState(g.state); if (s) { G.played = s.seq; startHost({ code: g.code, state: s, guestCid: g.guestCid }); return; } }
  if (g && (g.mode === "cpu" || g.mode === "here") && g.state) {
    const s = cleanState(g.state);
    if (s) {
      G.mode = g.mode; G.me = 0; G.name = g.name; G.state = s; G.screen = "game"; G.played = s.seq;
      if (g.level === "easy") G.cpuLevel = "easy";
      render(); if (G.mode === "cpu") cpuTurn(); return;
    }
  }
  render();
})();
