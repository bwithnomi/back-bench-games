// Book Cricket — the back-bench classic. Flip a book open at random; the left page's last digit is your score.
// 0 is out, 2, 4 and 6 are runs, 8 is a no-ball: 1 run and flip again.
// Play a friend online (through the free relays in relay.js), pass the phone, or play the computer.
"use strict";

const PEER_PREFIX = "hand-cricket-school-book-v1-";
const SIZES = [1, 2, 3];               // wickets each
const PEN = ["#16307e", "#c0282d"];
const PHRASES = { oye: "Chal oye!", aaja: "Aaja, aaja!", bachgaya: "Bach gaya!", kyabaat: "Kya baat hai!", hehe: "Hehe!" };
const MAX_FLIPS = 120;                 // per innings, a safety cap

// ---------------- Rules ----------------

const rid = () => Math.random().toString(36).slice(2, 10);
const randomPage = () => 2 * (1 + Math.floor(Math.random() * 199)); // even pages 2–398: the left-hand page

function scoreOf(pg) {
  const d = pg % 10;
  if (d === 0) return { r: 0, out: true };
  if (d === 8) return { r: 1, nb: true };
  return { r: d };
}

function newState(names, first, wins = [0, 0], ties = 0, wk = 2) {
  return { names, first, wk, inn: 0, bat: first, score: [0, 0], outs: [0, 0], log: [[], []],
    phase: "play", winner: -1, margin: "", wins, ties, seq: 0, mid: rid(), last: null };
}

function apply(s, p, a, pg) {
  if (!s || !a) return null;
  if (a.type === "flip") {
    if (s.phase !== "play" || s.bat !== p) return null;
    const t = JSON.parse(JSON.stringify(s));
    const page = Number.isInteger(pg) ? pg : randomPage();
    const f = scoreOf(page), b = t.bat, other = 1 - b;
    t.score[b] += f.r;
    if (f.out) t.outs[b]++;
    t.log[b].push(f.out ? { pg: page, r: 0, out: 1 } : f.nb ? { pg: page, r: 1, nb: 1 } : { pg: page, r: f.r });
    t.last = { pg: page, p: b, r: f.r, out: !!f.out, nb: !!f.nb, end: "" };
    const allOut = t.outs[b] >= t.wk || t.log[b].length >= MAX_FLIPS;
    if (t.inn === 1 && t.score[b] > t.score[other]) {
      t.phase = "over"; t.winner = b; t.wins[b]++;
      const left = t.wk - t.outs[b];
      t.margin = `${left} wicket${left === 1 ? "" : "s"}`;
      t.last.end = "match";
    } else if (allOut && t.inn === 0) {
      t.inn = 1; t.bat = other; t.last.end = "innings";
    } else if (allOut) {
      t.phase = "over"; t.last.end = "match";
      if (t.score[b] === t.score[other]) { t.winner = -1; t.ties++; }
      else { t.winner = other; t.wins[other]++; const d = t.score[other] - t.score[b]; t.margin = `${d} run${d === 1 ? "" : "s"}`; }
    }
    t.seq++;
    return t;
  }
  if (a.type === "rematch") {
    if (s.phase !== "over") return null;
    const t = newState(s.names.slice(), 1 - s.first, s.wins.slice(), s.ties, s.wk); // the other side bats first
    t.seq = s.seq + 1;
    return t;
  }
  return null;
}

// Checks a state that came over the network before using it.
function cleanState(s) {
  try {
    if (!s || typeof s !== "object") return null;
    const num = (x) => Number.isInteger(x) && x >= 0 && x < 100000;
    const two = (a) => Array.isArray(a) && a.length === 2 && a.every(num);
    if (![0, 1].includes(s.first) || ![0, 1].includes(s.bat) || ![0, 1].includes(s.inn) || !SIZES.includes(s.wk)) return null;
    if (!["play", "over"].includes(s.phase) || ![-1, 0, 1].includes(s.winner)) return null;
    if (!two(s.score) || !two(s.outs) || !two(s.wins) || !num(s.ties) || !Number.isInteger(s.seq)) return null;
    const names = Array.isArray(s.names) ? s.names.map((x) => String(x || "Player").slice(0, 16)) : null;
    if (!names || names.length !== 2) return null;
    const page = (x) => Number.isInteger(x) && x >= 2 && x <= 398 && x % 2 === 0;
    if (!Array.isArray(s.log) || s.log.length !== 2) return null;
    const log = s.log.map((l) => (Array.isArray(l) ? l.slice(0, MAX_FLIPS).filter((e) => e && page(e.pg)).map((e) => {
      const f = scoreOf(e.pg);
      return f.out ? { pg: e.pg, r: 0, out: 1 } : f.nb ? { pg: e.pg, r: 1, nb: 1 } : { pg: e.pg, r: f.r };
    }) : []));
    const L = s.last && page(s.last.pg) ? (() => { const f = scoreOf(s.last.pg);
      return { pg: s.last.pg, p: s.last.p === 1 ? 1 : 0, r: f.r, out: !!f.out, nb: !!f.nb, end: ["innings", "match"].includes(s.last.end) ? s.last.end : "" }; })() : null;
    return { names, first: s.first, wk: s.wk, inn: s.inn, bat: s.bat, score: s.score.slice(), outs: s.outs.slice(), log,
      phase: s.phase, winner: s.winner, margin: String(s.margin || "").slice(0, 20), wins: s.wins.slice(), ties: s.ties,
      seq: s.seq, mid: String(s.mid || ""), last: L };
  } catch { return null; }
}

// ---------------- Computer ----------------
// Nothing to think about: the computer just flips its own book when it bats.


// ---------------- App state ----------------

const G = {
  screen: "home", mode: null,  // mode: here | cpu | host | guest
  me: 0, state: null, name: "", code: "", error: "", lastCode: "",
  size: 2, cpuLevel: "sneaky", view: null, flipping: false, flipTimer: 0,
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
  const o = store.get("book-opts", "localStorage") || {};
  if (SIZES.includes(o.size)) G.size = o.size;
  if (o.level === "easy") G.cpuLevel = "easy";
  G.friend = typeof o.friend === "string" ? o.friend.slice(0, 16) : "";
})();
const saveOpts = () => store.set("book-opts", { size: G.size, level: G.cpuLevel, friend: G.friend }, "localStorage");

function myName() {
  const el = document.getElementById("name");
  const n = ((el && el.value) || savedName()).trim().slice(0, 16) || "Player";
  try { localStorage.setItem("hc-name", n); } catch {}
  return n;
}
const online = () => G.mode === "host" || G.mode === "guest";
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function save() {
  if (G.mode === "guest") store.set("book-game", { mode: "guest", code: G.code, name: G.name });
  else if (G.mode) store.set("book-game", { mode: G.mode, code: G.code, name: G.name, state: G.state, guestCid: G.guestCid, level: G.cpuLevel });
}

function newToken() {
  G.token++;
  clearTimeout(G.rcTimer); clearTimeout(G.joinTimer); clearTimeout(G.cpuTimer); clearTimeout(G.flipTimer);
  G.flipping = false; G.flipTimer = 0;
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
  store.del("book-game");
  G.screen = "home"; G.mode = null; G.error = error; G.oppLeft = false; G.lastCode = code; G.played = -1; G.view = null;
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
    localApply(G.mode === "here" ? G.state.bat : G.me, a);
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
  if (!s || s.phase !== "play" || s.bat !== 1) return;
  const tok = G.token;
  G.cpuTimer = setTimeout(() => {
    if (tok !== G.token || G.state !== s) return;
    if (G.flipping) return cpuTurn();
    localApply(1, { type: "flip" });
  }, 1300 + Math.random() * 600);
}

function send(msg) { if (G.conn && G.conn.open) { try { G.conn.send(msg); } catch {} } }
function broadcast() { if (G.mode === "host" && G.state) send({ type: "state", s: G.state, ack: G.lastAck }); }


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
      if (!G.state) G.state = newState([G.name, guest], Math.random() < 0.5 ? 0 : 1, [0, 0], 0, G.size);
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
// A school textbook lying open: two pages of pencil scribble, page numbers in the bottom corners,
// the left one circled in red pen. While flipping, pages riffle over the spine.

const BW = 300, BH = 190;
const LEFT = "M150 24 C112 15 52 17 18 24 L18 172 C52 166 112 166 150 175 Z";
const RIGHT = "M150 24 C188 15 248 17 282 24 L282 172 C248 166 188 166 150 175 Z";

function scribble(x0, x1, seed) {
  let d = "";
  for (let k = 0; k < 7; k++) {
    const y = 44 + k * 15, len = (x1 - x0) * (0.55 + ((seed * 7 + k * 13) % 9) / 20);
    d += `M${x0} ${y} q${len / 4} -3 ${len / 2} 0 t${len / 2} 0 `;
  }
  return d;
}

function bookSVG(pg, opts = {}) {
  const riffle = opts.flipping
    ? `<g class="riffle">${[0, 1, 2, 3, 4].map((i) => `<path d="${RIGHT}" style="animation-delay:${i * 0.11}s"/>`).join("")}</g>` : "";
  const seed = pg ? pg % 17 : 3;
  const nums = pg && !opts.flipping
    ? `<text class="pgno" x="36" y="162">${pg}</text><text class="pgno" x="264" y="162" text-anchor="end">${pg + 1}</text>` +
      `<ellipse class="circ${opts.fresh ? " fresh" : ""}" cx="${36 + String(pg).length * 5.6}" cy="156" rx="${String(pg).length * 7.5 + 9}" ry="13" pathLength="1"/>`
    : "";
  const label = pg && !opts.flipping ? `Open at page ${pg}` : opts.flipping ? "The book is flipping" : "A closed book";
  return `<svg class="book${opts.live ? " live" : ""}${opts.flipping ? " flipping" : ""}" viewBox="0 0 ${BW} ${BH}" role="img" aria-label="${label}">
    <rect class="cover" x="8" y="14" width="284" height="170" rx="7"/>
    <path class="page" d="${LEFT}"/><path class="page" d="${RIGHT}"/>
    <path class="words" d="${scribble(32, 132, seed)}"/><path class="words" d="${scribble(168, 268, seed + 5)}"/>
    <path class="spine" d="M150 24 L150 175"/>
    ${nums}${riffle}</svg>`;
}

function flipText(L) {
  if (!L) return "";
  if (L.out) return "Out!";
  if (L.nb) return "No-ball! 1 run, flip again.";
  return `${L.r} runs!`;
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

function render() {
  syncWake();
  if (G.screen === "home") return renderHome();
  if (G.screen === "lobby") return renderLobby();
  if (G.screen === "joining") {
    $app.innerHTML = `
      <h1 class="small">Book Cricket</h1>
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
    <p class="dateline runline pencil"><a class="runhead" href="./">Back Bench, page 4</a><span>${todayLine()}</span></p>
    <h1>Book Cricket</h1>
    <div class="book-demo" aria-hidden="true">${bookSVG(146, { fresh: true })}<span class="book-said">6 runs!</span></div>
    <p class="lede">No bat, no ball, just a textbook. Flip it open: the page number is your score.</p>
    ${G.error ? `<p class="err" role="alert">${esc(G.error)}</p>` : ""}
    ${invite ? `<p class="invited">You're invited to room <strong>${esc(invite)}</strong>. Write your name, then join.</p>` : ""}

    <div class="line name-line"><label for="name">Name:</label><input type="text" id="name" maxlength="16" value="${esc(savedName())}" placeholder="write your name" autocomplete="nickname"></div>
    ${invite ? `<button class="ink" data-a="join">Join room ${esc(invite)}</button>` : ""}

    ${circlePick("size", "Wickets each:", SIZES, G.size)}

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
    <p class="pencil">The computer flips its own book. Pure luck, same as on the back bench.</p>
    <button class="pen" data-a="cpu">Play the computer</button>

    <details class="how-box">
    <summary>How to play</summary>
    <ol class="how">
      <li>Flip the book open anywhere and look at the left page number.</li>
      <li>Its last digit is your score: 2, 4 or 6 runs. 0 is out. 8 is a no-ball: 1 run, flip again.</li>
      <li>Bat until you're all out, then your friend chases your score.</li>
    </ol>
    <p class="pencil">Whoever bowled first bats first next game.</p>
    </details>
    <p class="pencil sound-line">${muteHtml()}</p>
    <p class="other-game">Also on the back bench: <a href="cricket.html">Hand Cricket</a>, <a href="dots.html">Dots and Boxes</a>, <a href="zero.html">Zero Kaata</a>, <a href="badshah.html">Badshah Wazir Chor Sipahi</a>, <a href="njjc.html">Naam Jagah Janwar Cheez</a>, <a href="phansi.html">Phansi</a>. <a class="contents" href="./">Contents</a></p>`;
}

function renderLobby() {
  const link = `${location.origin}${location.pathname}?room=${G.code}`;
  $app.innerHTML = `
    <h1 class="small">Book Cricket</h1>
    <h2>Your room code</h2>
    <div class="bigcode" aria-label="Room code ${esc(G.code.split("").join(" "))}">${esc(G.code)}</div>
    <p class="invite">${esc(link)}</p>
    <div class="row">
      <a class="ink wa" href="https://wa.me/?text=${encodeURIComponent(`Book cricket khelega? Room ${G.code}: ${link}`)}" target="_blank" rel="noopener">Send on WhatsApp</a>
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

// The flip reveal: the score shown lags the real state while the pages riffle, so nothing gives the result away.
function startReveal() {
  const s = G.state;
  G.flipping = true;
  Sound.play("flip");
  const tok = G.token;
  clearTimeout(G.flipTimer);
  G.flipTimer = setTimeout(() => {
    if (tok !== G.token) return;
    G.flipping = false; G.flipTimer = 0;
    G.view = G.state;
    revealSounds(G.view);
    render();
  }, reduceMotion() ? 250 : 850);
  return s;
}

function revealSounds(s) {
  const L = s.last;
  if (!L) return;
  if (L.out) Sound.play("out");
  else if (L.r >= 4) Sound.play("boundary", L.r === 6);
  else Sound.play("runs", L.r);
  if (L.end === "innings") Sound.play("innings");
  if (L.end === "match") Sound.play(s.winner < 0 ? "tie" : G.mode === "here" || s.winner === G.me ? "win" : "lose", 0.9);
}

function renderGame() {
  const real = G.state;
  if (!real) return;
  // Decide what to show: the new flip riffles first unless this is a fresh page load or a new match.
  if (!G.view || G.view.mid !== real.mid || real.seq < G.view.seq || G.played === -1) {
    if (G.view && G.view.mid !== real.mid && G.played !== -1) Sound.play("toss");
    G.view = real; G.played = real.seq;
  } else if (real.seq > G.view.seq && !G.flipping) {
    G.played = real.seq;
    if (real.last) startReveal(); else G.view = real;
  }
  const s = G.view;
  const me = G.me, opp = 1 - me;
  const offline = G.mode === "guest" && (!G.conn || !G.conn.open);
  const myTurn = real.phase === "play" && (G.mode === "here" || real.bat === me);
  const live = myTurn && !offline && !G.waitId && !G.flipping && !(G.mode === "host" && G.oppLeft);

  const scoreRow = [0, 1].map((i) => {
    const name = esc(s.names[i]) + (G.mode !== "here" && i === me ? " (you)" : "");
    const batting = s.phase === "play" && s.bat === i;
    const started = s.log[i].length || (s.inn === 1 && i === s.bat) || i === s.first;
    return `<div class="dots-team p${i}" style="color:${PEN[i]}"><span class="name">${batting ? `<mark>${name}</mark>` : name}</span>
      <span class="score" aria-label="${s.score[i]} for ${s.outs[i]}">${started ? `${s.score[i]}/${s.outs[i]}` : "–"}</span></div>`;
  }).join("");

  const target = s.phase === "play" && s.inn === 1
    ? `<p class="target">${esc(who(s, s.bat))} ${G.mode !== "here" && s.bat === me ? "need" : "needs"} ${s.score[1 - s.bat] - s.score[s.bat] + 1} to win.</p>` : "";

  let call = "";
  if (G.flipping) call = "Flipping…";
  else if (s.phase === "play" && !offline) {
    const name = esc(s.names[s.bat]);
    const yours = G.mode === "here" || s.bat === me;
    const fresh = !s.log[0].length && !s.log[1].length;
    if (G.mode === "here") call = fresh ? `${name} bats first. Flip the book.` : `${name}'s turn to flip.`;
    else if (yours) call = G.waitId ? "Flipping…" : fresh ? "You bat first. Flip the book." : s.last && s.last.end === "innings" ? "Your turn to chase. Flip the book." : "Your turn to flip.";
    else call = fresh ? `${name} bats first.` : G.mode === "cpu" ? "Computer is flipping…" : `${name} is batting.`;
  }

  const L = s.last;
  const said = !G.flipping && L
    ? `<p class="book-said ${L.out ? "out" : L.r >= 4 ? "big" : ""}" role="status">${esc(who(s, L.p))}: ${flipText(L)}${L.end === "innings" ? ` Innings over. Target ${s.score[L.p] + 1}.` : ""}</p>` : `<p class="book-said" aria-hidden="true">&nbsp;</p>`;

  let notice = "";
  if (G.mode === "host" && G.oppLeft) notice = `<p class="notice" role="status">${esc(s.names[1])} left the game. Waiting for them to come back…</p>`;
  if (G.mode === "guest" && offline) notice = `<p class="notice" role="status">${G.reconnecting ? "Connection lost. Reconnecting…" : `Couldn't reconnect. <button class="text" data-a="retry">Try again</button>`}</p>`;

  // The scoresheet: every flip, innings by innings.
  const order = [s.first, 1 - s.first];
  const sheet = order.filter((i) => s.log[i].length).map((i) => `<div class="flips-row" style="color:${PEN[i]}"><span class="who">${esc(who(s, i))} ${s.score[i]}/${s.outs[i]}</span>
    <ol class="flips">${s.log[i].map((e) => `<li class="${e.out ? "w" : e.nb ? "nb" : e.r >= 4 ? "b" : ""}" title="page ${e.pg}">${e.out ? "W" : e.nb ? "Nb" : e.r}</li>`).join("")}</ol></div>`).join("");

  let result = "";
  if (s.phase === "over") {
    const won = G.mode !== "here" && s.winner === me;
    const lost = s.winner >= 0 && G.mode !== "here" && !won;
    const by = s.margin ? ` by ${esc(s.margin)}` : "";
    const head = s.winner < 0 ? "Barabar! Scores level." : G.mode === "here" ? `${esc(s.names[s.winner])} wins${by}!` : won ? `You win${by}!` : `${esc(s.names[s.winner])} wins${by}`;
    const canRematch = G.mode !== "guest" || (G.conn && G.conn.open);
    result = `<div class="result">
      <h2 class="${lost ? "lose" : "win"}">${head}</h2>
      <p class="pencil">Games: ${esc(who(s, 0))} ${s.wins[0]}, ${esc(who(s, 1))} ${s.wins[1]}${s.ties ? `, barabar ${s.ties}` : ""}.</p>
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
  const flipBtn = s.phase === "play" ? `<button class="ink flip" data-a="flip" ${live ? "" : "disabled"}>Flip the book</button>` : "";
  $app.innerHTML = `
    <div class="gamehead"><h1 class="small">Book Cricket</h1><span class="pencil">${where}, ${s.wk} wicket${s.wk === 1 ? "" : "s"}</span>
      <div class="tools">${muteHtml()}<button class="leave" data-a="leave">Leave</button></div></div>
    ${confirm}
    <div class="board dots-score">${scoreRow}</div>
    ${target}
    ${notice}
    <p class="call" aria-live="polite">${call}</p>
    <div class="book-wrap"${live ? ` data-a="flip" role="button" tabindex="-1" aria-label="Flip the book"` : ""}>${bookSVG(L && !G.flipping ? L.pg : 0, { flipping: G.flipping, live, fresh: !!L })}</div>
    ${said}
    <div class="flip-row">${flipBtn}</div>
    ${bubble}
    ${result}
    ${sheet ? `<div class="sheet">${sheet}</div>` : ""}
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
  const f = document.getElementById("friend");
  if (f) G.friend = f.value.trim().slice(0, 16);
  saveOpts();
}

function startLocal(mode) {
  readHomeInputs();
  cleanupPeer();
  newToken();
  G.mode = mode; G.me = 0; G.code = ""; G.error = ""; G.played = -1; G.view = null;
  G.name = myName();
  const other = mode === "cpu" ? "Computer" : G.friend || "Friend";
  G.state = newState([G.name, other === G.name ? other + " 2" : other], mode === "cpu" ? (Math.random() < 0.5 ? 0 : 1) : 0, [0, 0], 0, G.size);
  G.screen = "game";
  save();
  render();
  if (mode === "cpu") cpuTurn();
}

function handle(a, el) {
  if (a !== "flip") Sound.play("click");
  switch (a) {
    case "create": readHomeInputs(); return startHost({});
    case "join": readHomeInputs(); return joinRoom(urlRoom && el.classList.contains("ink") ? urlRoom : "");
    case "here": return startLocal("here");
    case "cpu": return startLocal("cpu");
    case "flip": if (G.state && G.state.phase === "play" && !G.flipping) act({ type: "flip" }); return;
    case "rematch": act({ type: "rematch" }); return;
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
  if (e.key === "Enter" && e.target.id === "code") handle("join", e.target);
  if (e.key === "Escape" && G.confirmLeave) { G.confirmLeave = false; render(); }
});
$app.addEventListener("change", (e) => { if (G.screen === "home" && e.target.name) readHomeInputs(); });

async function shareInvite(btn) {
  const link = btn.dataset.link;
  if (navigator.share) {
    try { await navigator.share({ title: "Book Cricket", text: `Book cricket khelega? Room ${G.code}`, url: link }); return; } catch (e) { if (e && e.name === "AbortError") return; }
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
  const g = store.get("book-game");
  if (g && g.mode === "guest" && g.code) { G.resumeName = g.name; joinRoom(g.code); return; }
  if (g && g.mode === "host" && g.code && g.state) { const s = cleanState(g.state); if (s) { G.played = s.seq; startHost({ code: g.code, state: s, guestCid: g.guestCid }); return; } }
  if (g && (g.mode === "cpu" || g.mode === "here") && g.state) {
    const s = cleanState(g.state);
    if (s) {
      G.mode = g.mode; G.me = 0; G.name = g.name; G.state = s; G.screen = "game"; G.played = s.seq;
      render(); if (G.mode === "cpu") cpuTurn(); return;
    }
  }
  render();
})();
