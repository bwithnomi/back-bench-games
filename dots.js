// Dots and Boxes — the same notebook as Hand Cricket.
// Play a friend online (through the free relays in relay.js), pass the phone, or play the computer.
"use strict";

const PEER_PREFIX = "hand-cricket-school-dots-v1-";
const SIZES = [3, 4, 5];               // boxes along each side
const PEN = ["#16307e", "#c0282d"];    // blue ballpoint, red pen
const PHRASES = { oye: "Chal oye!", aaja: "Aaja, aaja!", bachgaya: "Bach gaya!", kyabaat: "Kya baat hai!", hehe: "Hehe!" };

// ---------------- Rules ----------------
// Lines: h[r*n+c] joins dot (r,c) to (r,c+1); v[r*(n+1)+c] joins dot (r,c) to (r+1,c).
// Each holds -1 (not drawn) or the player who drew it. Boxes hold -1 or their owner.

const rid = () => Math.random().toString(36).slice(2, 10);

function newState(names, n, first, wins = [0, 0]) {
  return {
    n, names, first, turn: first, wins,
    h: Array((n + 1) * n).fill(-1), v: Array(n * (n + 1)).fill(-1), box: Array(n * n).fill(-1),
    score: [0, 0], phase: "play", seq: 0, mid: rid(), last: null,
  };
}

function lineCount(s, k) { return k === "h" ? (s.n + 1) * s.n : s.n * (s.n + 1); }

function sides(s, b) {
  const n = s.n, r = Math.floor(b / n), c = b % n;
  return (s.h[r * n + c] >= 0) + (s.h[(r + 1) * n + c] >= 0) + (s.v[r * (n + 1) + c] >= 0) + (s.v[r * (n + 1) + c + 1] >= 0);
}

function boxesBy(s, k, i) {
  const n = s.n, out = [];
  if (k === "h") { const r = Math.floor(i / n), c = i % n; if (r > 0) out.push((r - 1) * n + c); if (r < n) out.push(r * n + c); }
  else { const r = Math.floor(i / (n + 1)), c = i % (n + 1); if (c > 0) out.push(r * n + c - 1); if (c < n) out.push(r * n + c); }
  return out;
}

function apply(s, p, a) {
  if (!s || !a) return null;
  if (a.type === "line") {
    if (s.phase !== "play" || s.turn !== p) return null;
    const k = a.k === "h" ? "h" : a.k === "v" ? "v" : null, i = Number(a.i);
    if (!k || !Number.isInteger(i) || i < 0 || i >= lineCount(s, k) || s[k][i] >= 0) return null;
    const t = JSON.parse(JSON.stringify(s));
    t[k][i] = p;
    let made = 0;
    for (const b of boxesBy(t, k, i)) if (t.box[b] < 0 && sides(t, b) === 4) { t.box[b] = p; made++; }
    t.score[p] += made;
    t.last = { k, i, p, made };
    if (!made) t.turn = 1 - p;
    if (t.box.every((o) => o >= 0)) {
      t.phase = "over";
      const w = t.score[0] === t.score[1] ? -1 : t.score[0] > t.score[1] ? 0 : 1;
      if (w >= 0) t.wins[w]++;
    }
    t.seq++;
    return t;
  }
  if (a.type === "rematch") {
    if (s.phase !== "over") return null;
    const t = newState(s.names.slice(), s.n, 1 - s.first, s.wins.slice());
    t.seq = s.seq + 1;
    return t;
  }
  return null;
}

// Checks a state that came over the network before using it.
function cleanState(s) {
  try {
    if (!s || typeof s !== "object" || !SIZES.includes(s.n)) return null;
    const n = s.n, own = (a, len) => Array.isArray(a) && a.length === len && a.every((x) => x === -1 || x === 0 || x === 1);
    if (!own(s.h, (n + 1) * n) || !own(s.v, n * (n + 1)) || !own(s.box, n * n)) return null;
    if (![0, 1].includes(s.turn) || ![0, 1].includes(s.first) || !["play", "over"].includes(s.phase)) return null;
    const num = (a) => Array.isArray(a) && a.length === 2 && a.every((x) => Number.isInteger(x) && x >= 0 && x < 1000);
    if (!num(s.score) || !num(s.wins) || !Number.isInteger(s.seq)) return null;
    const names = Array.isArray(s.names) ? s.names.map((x) => String(x || "Player").slice(0, 16)) : null;
    if (!names || names.length !== 2) return null;
    let last = null;
    if (s.last && typeof s.last === "object" && (s.last.k === "h" || s.last.k === "v")) {
      last = { k: s.last.k, i: Number(s.last.i) | 0, p: s.last.p === 1 ? 1 : 0, made: Math.min(2, Number(s.last.made) | 0) };
    }
    return { n, names, first: s.first, turn: s.turn, wins: s.wins.slice(), h: s.h.slice(), v: s.v.slice(), box: s.box.slice(),
      score: s.score.slice(), phase: s.phase, seq: s.seq, mid: String(s.mid || ""), last };
  } catch { return null; }
}

// ---------------- Computer ----------------
// Easy: grabs most boxes it sees, otherwise draws anywhere.
// Sneaky: always takes boxes, never gives one away while it has a choice, and when it must, gives the fewest.

function allLines(s) {
  const out = [];
  for (const k of ["h", "v"]) for (let i = 0; i < lineCount(s, k); i++) if (s[k][i] < 0) out.push({ k, i });
  return out;
}
const closes = (s, m) => boxesBy(s, m.k, m.i).some((b) => s.box[b] < 0 && sides(s, b) === 3);
const gives = (s, m) => boxesBy(s, m.k, m.i).some((b) => s.box[b] < 0 && sides(s, b) === 2);
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];

function handedOver(s, m, p) {
  // Boxes the other player could then take in a row.
  let t = apply(s, p, { type: "line", ...m });
  if (!t) return 99;
  let got = 0;
  for (let guard = 0; guard < 80 && t.phase === "play" && t.turn === 1 - p; guard++) {
    const grab = allLines(t).find((x) => closes(t, x));
    if (!grab) break;
    const before = t.score[1 - p];
    t = apply(t, 1 - p, { type: "line", ...grab });
    got += t.score[1 - p] - before;
  }
  return got;
}

function cpuMove(s, level) {
  const moves = allLines(s);
  if (!moves.length) return null;
  const grabs = moves.filter((m) => closes(s, m));
  if (level === "easy") {
    if (grabs.length && Math.random() < 0.75) return pickOne(grabs);
    const safe = moves.filter((m) => !gives(s, m));
    return pickOne(safe.length && Math.random() < 0.6 ? safe : moves);
  }
  if (grabs.length) return pickOne(grabs);
  const safe = moves.filter((m) => !gives(s, m));
  if (safe.length) return pickOne(safe);
  let best = Infinity, pool = [];
  for (const m of moves) {
    const g = handedOver(s, m, s.turn);
    if (g < best) { best = g; pool = [m]; } else if (g === best) pool.push(m);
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
  const o = store.get("dots-opts", "localStorage") || {};
  if (SIZES.includes(o.size)) G.size = o.size;
  if (o.level === "easy") G.cpuLevel = "easy";
  G.friend = typeof o.friend === "string" ? o.friend.slice(0, 16) : "";
})();
const saveOpts = () => store.set("dots-opts", { size: G.size, level: G.cpuLevel, friend: G.friend }, "localStorage");

function myName() {
  const el = document.getElementById("name");
  const n = ((el && el.value) || savedName()).trim().slice(0, 16) || "Player";
  try { localStorage.setItem("hc-name", n); } catch {}
  return n;
}
const online = () => G.mode === "host" || G.mode === "guest";
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function save() {
  if (G.mode === "guest") store.set("dots-game", { mode: "guest", code: G.code, name: G.name });
  else if (G.mode) store.set("dots-game", { mode: G.mode, code: G.code, name: G.name, state: G.state, guestCid: G.guestCid, level: G.cpuLevel });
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
  store.del("dots-game");
  G.screen = "home"; G.mode = null; G.error = error; G.oppLeft = false; G.lastCode = code; G.played = -1;
  if (urlRoom && !error) history.replaceState(null, "", location.pathname);
  render();
}

// ---------------- Playing ----------------

function act(a) {
  if (G.mode === "guest") {
    if (!G.conn || !G.conn.open || G.waitId) return;
    G.waitId = ++G.actId;
    if (a.type === "line") G.pending = a;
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
  const quick = s.last && s.last.p === 1 && s.last.made; // keeps going after a box
  G.cpuTimer = setTimeout(() => {
    if (tok !== G.token || G.state !== s) return;
    const m = cpuMove(s, G.cpuLevel);
    if (m) localApply(1, { type: "line", ...m });
  }, quick ? 420 : 650 + Math.random() * 450);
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
    const w = s.score[0] === s.score[1] ? -1 : s.score[0] > s.score[1] ? 0 : 1;
    Sound.play(s.last && s.last.made ? "box" : "line", s.last ? s.last.made : 0);
    Sound.play(w < 0 ? "tie" : G.mode === "here" || w === G.me ? "win" : "lose", 0.45);
    return;
  }
  if (s.last) Sound.play(s.last.made ? "box" : "line", s.last.made);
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
      if (!G.state) G.state = newState([G.name, guest], G.size, Math.random() < 0.5 ? 0 : 1);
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

const CELL = 64, PAD = 20;

// What each player writes in their boxes: first letter, or two letters if both names start the same.
function initials(names) {
  const t = names.map((n) => String(n || "?").trim() || "?");
  const one = t.map((n) => n.charAt(0).toUpperCase());
  if (one[0] !== one[1]) return one;
  const two = t.map((n) => n.charAt(0).toUpperCase() + (n.charAt(1) || "").toLowerCase());
  return two[0] !== two[1] ? two : [one[0] + "1", one[1] + "2"];
}

// The board: ink dots, pen lines, boxes hatched and initialled by their owner.
function boardSVG(s, opts = {}) {
  const n = s.n, W = n * CELL + PAD * 2;
  const X = (c) => PAD + c * CELL, Y = (r) => PAD + r * CELL;
  const ends = (k, i) => {
    if (k === "h") { const r = Math.floor(i / n), c = i % n; return [X(c), Y(r), X(c + 1), Y(r)]; }
    const r = Math.floor(i / (n + 1)), c = i % (n + 1); return [X(c), Y(r), X(c), Y(r + 1)];
  };
  const label = (k, i) => {
    if (k === "h") { const r = Math.floor(i / n), c = i % n; return `Line along row ${r + 1}, from dot ${c + 1} to dot ${c + 2}`; }
    const r = Math.floor(i / (n + 1)), c = i % (n + 1); return `Line down column ${c + 1}, from dot ${r + 1} to dot ${r + 2}`;
  };
  let boxes = "", lines = "", slots = "", dots = "";
  s.box.forEach((o, b) => {
    if (o < 0) return;
    const r = Math.floor(b / n), c = b % n;
    const fresh = s.last && boxesBy(s, s.last.k, s.last.i).includes(b) && s.last.made;
    const initial = initials(s.names)[o];
    boxes += `<g class="claimed${fresh ? " fresh" : ""}"><rect x="${X(c) + 5}" y="${Y(r) + 5}" width="${CELL - 10}" height="${CELL - 10}" fill="url(#hatch${o})" opacity=".22"/>` +
      `<text x="${X(c) + CELL / 2}" y="${Y(r) + CELL / 2 + 12}" fill="${PEN[o]}">${esc(initial)}</text></g>`;
  });
  for (const k of ["h", "v"]) {
    for (let i = 0; i < lineCount(s, k); i++) {
      const [x1, y1, x2, y2] = ends(k, i), o = s[k][i];
      const pending = opts.pending && opts.pending.k === k && opts.pending.i === i;
      if (o >= 0) {
        const isLast = s.last && s.last.k === k && s.last.i === i;
        if (isLast) lines += `<line class="lastline" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
        lines += `<line class="drawn${isLast ? " fresh" : ""}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${PEN[o]}" pathLength="1"/>`;
      } else if (pending) {
        lines += `<line class="pendingline" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${PEN[opts.mine]}"/>`;
      } else if (opts.live) {
        slots += `<g class="slot" data-a="line" data-k="${k}" data-i="${i}" role="button" tabindex="0" aria-label="${label(k, i)}">` +
          `<line class="ghost" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${PEN[opts.mine]}"/>` +
          `<line class="hit" x1="${x1 + (x2 > x1 ? 9 : 0)}" y1="${y1 + (y2 > y1 ? 9 : 0)}" x2="${x2 - (x2 > x1 ? 9 : 0)}" y2="${y2 - (y2 > y1 ? 9 : 0)}"/></g>`;
      }
    }
  }
  for (let r = 0; r <= n; r++) for (let c = 0; c <= n; c++) dots += `<circle cx="${X(c)}" cy="${Y(r)}" r="4.6"/>`;
  return `<svg class="dots-board${opts.live ? " live" : ""}" viewBox="0 0 ${W} ${W}" role="group" aria-label="Board, ${n} by ${n} boxes">` +
    `<g class="boxes">${boxes}</g><g class="lines">${lines}</g><g class="slots">${slots}</g><g class="dots">${dots}</g></svg>`;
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
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "es"}`;

// The home page's little board: one box gets closed, once.
function demoSVG() {
  const s = newState(["A", "B"], 2, 0);
  s.h = [0, 1, -1, 0, -1, 1]; s.v = [1, 0, -1, 0, 1, 1];
  s.box = [-1, 1, -1, -1]; s.score = [0, 1];
  s.last = { k: "v", i: 2, p: 1, made: 1 };
  return boardSVG(s);
}

function render() {
  syncWake();
  if (G.screen === "home") return renderHome();
  if (G.screen === "lobby") return renderLobby();
  if (G.screen === "joining") {
    $app.innerHTML = `
      <h1 class="small">Dots and Boxes</h1>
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
    <p class="dateline runline pencil"><a class="runhead" href="./">Back Bench, page 2</a><span>${todayLine()}</span></p>
    <h1 class="dots-title">Dots and Boxes</h1>
    <div class="dots-demo" aria-hidden="true">${demoSVG()}<span class="demo-pen"></span></div>
    <p class="lede">Take turns joining two dots. Close a box, write your initial in it, and go again. Most boxes wins.</p>
    ${G.error ? `<p class="err" role="alert">${esc(G.error)}</p>` : ""}
    ${invite ? `<p class="invited">You're invited to room <strong>${esc(invite)}</strong>. Write your name, then join.</p>` : ""}

    <div class="line name-line"><label for="name">Name:</label><input type="text" id="name" maxlength="16" value="${esc(savedName())}" placeholder="write your name" autocomplete="nickname"></div>
    ${invite ? `<button class="ink" data-a="join">Join room ${esc(invite)}</button><p class="pencil">Your friend picks the board size.</p>` : ""}
    ${circlePick("size", "Board:", SIZES, G.size, (n) => `${n}×${n}`)}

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
    <p>Two of you, one phone, like one notebook between two desks.</p>
    <div class="line name-line friend-line"><label for="friend">Friend:</label><input type="text" id="friend" maxlength="16" value="${esc(G.friend)}" placeholder="their name" autocomplete="off"></div>
    <button class="pen" data-a="here">Play here</button>

    <h2>Practice</h2>
    ${circlePick("lvl", "Computer:", ["easy", "sneaky"], G.cpuLevel)}
    <p class="pencil">Sneaky never hands you a box if it can help it.</p>
    <button class="pen" data-a="cpu">Play the computer</button>

    <details class="how-box">
    <summary>How to play</summary>
    <ol class="how">
      <li>Take turns drawing one line between two dots next to each other.</li>
      <li>Draw the fourth side of a box and it's yours: your initial goes in it, and you draw again.</li>
      <li>When every box is taken, whoever has more boxes wins.</li>
    </ol>
    <p class="pencil">Tip: don't draw the third side of a box. Your friend will close it.</p>
    </details>
    <p class="pencil sound-line">${muteHtml()}</p>
    <p class="other-game">Also on the back bench: <a href="cricket.html">Hand Cricket</a>, <a href="zero.html">Zero Kaata</a>, <a href="book.html">Book Cricket</a>, <a href="badshah.html">Badshah Wazir Chor Sipahi</a>, <a href="njjc.html">Naam Jagah Janwar Cheez</a>, <a href="phansi.html">Phansi</a>. <a class="contents" href="./">Contents</a></p>`;
}

function renderLobby() {
  const link = `${location.origin}${location.pathname}?room=${G.code}`;
  $app.innerHTML = `
    <h1 class="small">Dots and Boxes</h1>
    <h2>Your room code</h2>
    <div class="bigcode" aria-label="Room code ${esc(G.code.split("").join(" "))}">${esc(G.code)}</div>
    <p class="invite">${esc(link)}</p>
    <div class="row">
      <a class="ink wa" href="https://wa.me/?text=${encodeURIComponent(`Dots and boxes khelega? Room ${G.code}: ${link}`)}" target="_blank" rel="noopener">Send on WhatsApp</a>
      ${navigator.share ? `<button class="pen" data-a="share" data-link="${esc(link)}">Share another way</button>` : ""}
      <button class="pen" data-a="copy" data-link="${esc(link)}">Copy link</button>
    </div>
    <p class="pencil">Board: ${G.size}×${G.size}.</p>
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

  const scoreRow = [0, 1].map((i) => {
    const name = esc(s.names[i]) + (G.mode !== "here" && i === me ? " (you)" : "");
    const turn = s.phase === "play" && s.turn === i;
    return `<div class="dots-team p${i}" style="color:${PEN[i]}"><span class="name">${turn ? `<mark>${name}</mark>` : name}</span>
      <span class="score" aria-label="${s.score[i]} ${s.score[i] === 1 ? "box" : "boxes"}">${s.score[i]}</span></div>`;
  }).join("");

  // One line above the board says what just happened and whose turn it is.
  let call = "";
  const L = s.last;
  if (s.phase === "play" && !offline) {
    const yours = G.mode === "here" || s.turn === me;
    const name = esc(s.names[s.turn]);
    const box = L && L.made ? `<span class="hi">${L.made === 2 ? "Two boxes!" : "Box!"}</span> ` : "";
    if (box) call = box + (G.mode === "here" ? `${name} goes again.` : yours ? "Go again." : `${name} goes again.`);
    else if (G.mode === "here") call = `${name}'s turn.`;
    else if (yours) call = G.waitId ? "Sending…" : !L ? "You start. Draw a line." : "Your turn.";
    else call = !L ? `${name} starts.` : G.mode === "cpu" ? "Computer is thinking…" : `${name}'s turn.`;
  }

  let notice = "";
  if (G.mode === "host" && G.oppLeft) notice = `<p class="notice" role="status">${esc(s.names[1])} left the game. Waiting for them to come back…</p>`;
  if (G.mode === "guest" && offline) notice = `<p class="notice" role="status">${G.reconnecting ? "Connection lost. Reconnecting…" : `Couldn't reconnect. <button class="text" data-a="retry">Try again</button>`}</p>`;

  let result = "";
  if (s.phase === "over") {
    const w = s.score[0] === s.score[1] ? -1 : s.score[0] > s.score[1] ? 0 : 1;
    const won = G.mode !== "here" && w === me;
    const head = w < 0 ? "Barabar! A draw." : G.mode === "here" ? `${esc(s.names[w])} wins!` : won ? "You win!" : `${esc(s.names[w])} wins`;
    const series = s.wins[0] + s.wins[1] > 0 ? `<p class="pencil">Matches: ${esc(who(s, 0))} ${s.wins[0]}, ${esc(who(s, 1))} ${s.wins[1]}.</p>` : "";
    const canRematch = G.mode !== "guest" || (G.conn && G.conn.open);
    result = `<div class="result">
      <h2 class="${w >= 0 && G.mode !== "here" && !won ? "lose" : "win"}">${head}</h2>
      <p>${w < 0 ? `${s.score[0]} boxes each.` : `${plural(s.score[w], "box")} to ${s.score[1 - w]}.`}</p>
      ${series}
      <div class="choices"><button class="ink" data-a="rematch" ${canRematch && !G.waitId ? "" : "disabled"}>${w >= 0 && G.mode !== "here" && !won ? "Badla lena hai?" : "Play again"}</button>
      <button class="pen" data-a="home">Home</button></div></div>`;
  }

  const confirm = G.confirmLeave ? `<div class="confirm" role="alertdialog" aria-label="Leave the match?"><p>Leave the match?</p>
    <div class="choices"><button class="ink" data-a="home">Leave</button><button class="pen" data-a="stay">Keep playing</button></div></div>` : "";

  const canTease = G.mode === "cpu" || (online() && !offline && !G.oppLeft && G.conn && G.conn.open);
  const teases = G.mode === "here" || !canTease ? "" : G.teaseOpen
    ? `<p class="teases open">${Object.entries(PHRASES).map(([k, t]) => `<button class="tease" data-a="tease" data-v="${k}">${t}</button>`).join(" ")} <button class="text say" data-a="say">close</button></p>`
    : `<p class="teases"><button class="text say" data-a="say">Say something to ${esc(s.names[opp])}</button></p>`;
  const bubble = G.bubble ? `<p class="dots-bubble ${G.bubble.who === me ? "mine" : "them"}" style="color:${PEN[G.bubble.who]}" role="status">${esc(G.bubble.who === me && G.mode !== "here" ? "You" : s.names[G.bubble.who])}: “${esc(G.bubble.text)}”</p>` : "";

  const where = G.mode === "cpu" ? `vs computer (${G.cpuLevel})` : G.mode === "here" ? "pass the phone" : `room ${esc(G.code)}`;
  $app.innerHTML = `
    <div class="gamehead"><h1 class="small">Dots and Boxes</h1><span class="pencil">${where}, ${s.n}×${s.n}</span>
      <div class="tools">${muteHtml()}<button class="leave" data-a="leave">Leave</button></div></div>
    ${confirm}
    <div class="board dots-score">${scoreRow}</div>
    ${notice}
    <p class="call" aria-live="polite">${call}</p>
    <div class="board-wrap ${live ? "turn-" + mine : ""}">${boardSVG(s, { live, mine, pending: G.pending })}</div>
    ${bubble}
    ${result}
    ${teases}`;
  if (s.phase === "over" && G.shownOver !== s.mid) {
    G.shownOver = s.mid;
    setTimeout(() => $app.querySelector(".result")?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "nearest" }), 450);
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
  G.state = newState([G.name, other === G.name ? other + " 2" : other], G.size, mode === "cpu" ? (Math.random() < 0.5 ? 0 : 1) : 0);
  G.screen = "game";
  save();
  render();
  if (mode === "cpu") cpuTurn();
}

function handle(a, el) {
  if (a !== "line") Sound.play("click");
  switch (a) {
    case "create": readHomeInputs(); return startHost({});
    case "join": readHomeInputs(); return joinRoom(urlRoom && el.classList.contains("ink") ? urlRoom : "");
    case "here": return startLocal("here");
    case "cpu": return startLocal("cpu");
    case "line": {
      const k = el.dataset.k, i = Number(el.dataset.i);
      if (G.state && G.state.phase === "play") act({ type: "line", k, i });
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
  const el = e.target.closest && e.target.closest(".slot");
  if (el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); handle("line", el); return; }
  if (e.key === "Enter" && e.target.id === "code") handle("join", e.target);
  if (e.key === "Escape" && G.confirmLeave) { G.confirmLeave = false; render(); }
});
$app.addEventListener("change", (e) => { if (G.screen === "home" && e.target.name) readHomeInputs(); });

async function shareInvite(btn) {
  const link = btn.dataset.link;
  if (navigator.share) {
    try { await navigator.share({ title: "Dots and Boxes", text: `Dots and boxes khelega? Room ${G.code}`, url: link }); return; } catch (e) { if (e && e.name === "AbortError") return; }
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
  const g = store.get("dots-game");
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
