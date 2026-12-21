// Naam Jagah Janwar Cheez (Name Place Animal Thing): a letter, four lines to fill, and whoever finishes first shouts Stop!
// Rooms take two to four friends. Or play two computers.
"use strict";

const PEER_PREFIX = "hand-cricket-school-njjc-v1-";
const CATS = ["Naam", "Jagah", "Janwar", "Cheez"];
const CAT_SAY = ["a name", "a place", "an animal", "a thing"];
const LETTERS = "ABCDEFGHIJKLMNOPRSTUWY";
const ROUNDS = [3, 5];
const LIMIT = 90000;    // a round ends by itself after 90 seconds
const GRACE = 4500;     // after Stop, how long friends' answers have to arrive
const PEN = ["#16307e", "#c0282d", "#1d6b3c", "#6b3a8f"];
const BOTS = ["Bilal", "Sana", "Hamza"];
const PHRASES = { oye: "Chal oye!", aaja: "Aaja, aaja!", bachgaya: "Bach gaya!", kyabaat: "Kya baat hai!", hehe: "Hehe!" };

// The computer's own copy: a few answers per letter. (Players are never checked against it.)
const WORDS = {
  naam: "Ahmed Ayesha Ali Asad Amna Bilal Bushra Babar Chandni Chaand Danish Dua Daniyal Ehsan Erum Eman Faisal Fatima Farhan Ghazala Ghulam Gul Hamza Hina Haris Imran Iqra Irfan Javed Jamila Junaid Kamran Kiran Kashif Laila Liaqat Laiba Mariam Mohsin Mehwish Nadia Nabeel Noor Omar Owais Parveen Pervaiz Rabia Rizwan Raheel Sana Saad Shahid Tariq Tahira Talha Usman Uzma Umer Waqas Wajiha Waseem Yasir Yusra Yousuf",
  jagah: "Abbottabad Attock Amritsar Bahawalpur Burewala Bangkok Chitral Chakwal Chennai Dera Delhi Dubai Egypt England Faisalabad Fiji France Gilgit Gujranwala Ghana Hyderabad Hunza Haripur Islamabad Indonesia Iran Jhelum Jacobabad Japan Karachi Kasur Kabul Lahore Larkana London Multan Mardan Mumbai Naran Nowshera Nepal Okara Oman Oslo Peshawar Pindi Paris Quetta Rawalpindi Rahimyarkhan Riyadh Sialkot Sukkur Swat Taxila Thatta Turkey Umerkot Ukraine Uganda Wazirabad Wah Washington Yemen Yazman Yangon",
  janwar: "Ant Alligator Ape Bakri Bear Buffalo Bandar Camel Cat Cheetah Deer Dog Donkey Eagle Elephant Eel Fox Frog Falcon Goat Giraffe Gorilla Horse Hippo Hiran Iguana Ibex Impala Jackal Jaguar Jellyfish Kangaroo Koala Kutta Lion Leopard Lizard Monkey Mouse Markhor Nightingale Newt Nilgai Owl Ostrich Octopus Parrot Panda Peacock Quail Rabbit Rat Rhino Snake Sheep Squirrel Tiger Tortoise Tota Ullu Urial Vulture Wolf Whale Walrus Yak Zebra",
  cheez: "Apple Almirah Anda Ball Bat Bottle Book Car Chair Chappal Cup Door Desk Doll Eraser Envelope Engine Fan Fork Football Glass Glue Guitar Hat Hammer Handkerchief Inkpot Iron Icecream Jug Jacket Jar Kite Key Kursi Lamp Lantern Lota Mirror Mobile Matka Notebook Needle Nail Orange Oven Onion Pen Pencil Plate Quilt Qalam Radio Ruler Rubber Spoon Sharpener Shoe Table Tiffin Torch Umbrella Utensil Vase Watch Wallet Window Yo-yo Yarn Yogurt",
};

// ---------------- Rules ----------------
// answers[seat] is null until that seat hands in its four words. In the review anyone can cut a wrong answer.
// A good answer that nobody else wrote is 10; one somebody else wrote too is 5; cut, blank or the wrong letter is 0.

const rid = () => Math.random().toString(36).slice(2, 10);
const norm = (w) => String(w || "").toLowerCase().replace(/[^a-z]/g, "");
const cleanWords = (a) => (Array.isArray(a) && a.length === 4 ? a.map((w) => String(w == null ? "" : w).replace(/\s+/g, " ").trim().slice(0, 24)) : null);
function pickLetter(used) {
  const left = [...LETTERS].filter((l) => !used.includes(l));
  return left[Math.floor(Math.random() * left.length)];
}

function newState(names, bots, rounds, wins, now = Date.now()) {
  const n = names.length, letter = pickLetter([]);
  return { names, bots, n, rounds, round: 1, letter, used: [letter], phase: "write", endsAt: now + LIMIT, left: LIMIT,
    stopBy: -1, stopAt: 0, answers: Array(n).fill(null), cuts: names.map(() => [false, false, false, false]),
    hist: [], wins: wins || Array(n).fill(0), seq: 0, mid: rid() };
}

// Points for one round: pts[seat][cat], plus why an answer scored 0.
function scoreRound(letter, answers, cuts) {
  const L = letter.toLowerCase();
  const ok = answers.map((a, i) => (a || ["", "", "", ""]).map((w, c) => { const k = norm(w); return !!k && k[0] === L && !cuts[i][c]; }));
  return answers.map((a, i) => (a || ["", "", "", ""]).map((w, c) => {
    if (!ok[i][c]) return 0;
    const k = norm(w);
    const same = answers.some((b, j) => j !== i && ok[j][c] && norm((b || [])[c]) === k);
    return same ? 5 : 10;
  }));
}
const sum = (a) => a.reduce((x, y) => x + y, 0);
function totals(s) {
  const t = Array(s.n).fill(0);
  const add = (r) => scoreRound(r.letter, r.answers, r.cuts).forEach((row, i) => { t[i] += sum(row); });
  s.hist.forEach(add);
  if (s.phase === "review") add(s);
  return t;
}

function apply(s, p, a, now = Date.now()) {
  if (!s || !a) return null;
  const n = JSON.parse(JSON.stringify(s));
  const mine = p >= 0 && p < s.n;
  switch (a.type) {
    case "stop": { // all four filled: pens down for everyone
      const w = cleanWords(a.a);
      if (!mine || s.phase !== "write" || s.answers[p] || !w || w.some((x) => !x)) return null;
      n.answers[p] = w; n.phase = "stop"; n.stopBy = p; n.stopAt = now;
      break;
    }
    case "timeup":
      if (p !== -1 || s.phase !== "write" || now < s.endsAt - 250) return null;
      n.phase = "stop"; n.stopBy = -1; n.stopAt = now;
      break;
    case "answers": {
      const w = cleanWords(a.a);
      if (!mine || s.phase !== "stop" || s.answers[p] || !w || a.round !== s.round) return null;
      n.answers[p] = w;
      break;
    }
    case "close":
      if (p !== -1 || s.phase !== "stop") return null;
      n.answers = n.answers.map((x) => x || ["", "", "", ""]);
      n.phase = "review";
      break;
    case "cut": {
      const r = Number(a.r), c = Number(a.c);
      if (!mine || s.phase !== "review" || !Number.isInteger(r) || r < 0 || r >= s.n || !Number.isInteger(c) || c < 0 || c > 3 || !norm(s.answers[r][c])) return null;
      n.cuts[r][c] = !n.cuts[r][c];
      break;
    }
    case "next":
      if (!mine || s.phase !== "review") return null;
      n.hist.push({ letter: s.letter, answers: s.answers, cuts: s.cuts });
      if (s.round >= s.rounds) {
        n.phase = "over";
        const t = totals(n), top = Math.max(...t);
        t.forEach((x, i) => { if (x === top) n.wins[i]++; });
      } else {
        n.round++; n.letter = pickLetter(s.used); n.used.push(n.letter); n.phase = "write"; n.endsAt = now + LIMIT;
        n.stopBy = -1; n.stopAt = 0; n.answers = Array(s.n).fill(null); n.cuts = s.names.map(() => [false, false, false, false]);
      }
      break;
    case "rematch":
      if (!mine || s.phase !== "over") return null;
      { const r = newState(s.names.slice(), s.bots.slice(), s.rounds, s.wins.slice(), now); r.seq = s.seq + 1; return r; }
    default: return null;
  }
  n.seq++;
  return n;
}

// What one seat may see: nobody else's words until pens are down and the review starts. Time is sent as "left".
function maskFor(s, me, now = Date.now()) {
  if (!s) return s;
  const n = JSON.parse(JSON.stringify(s));
  n.left = Math.max(0, s.endsAt - now);
  if (s.phase === "write" || s.phase === "stop") n.answers = n.answers.map((a, i) => (i === me ? a : a ? ["", "", "", ""] : null));
  return n;
}

// Checks a state that came over the network before using it.
function cleanState(s) {
  try {
    if (!s || typeof s !== "object") return null;
    const n = s.n;
    if (![2, 3, 4].includes(n) || !ROUNDS.includes(s.rounds) || !Number.isInteger(s.round) || s.round < 1 || s.round > s.rounds) return null;
    if (!["write", "stop", "review", "over"].includes(s.phase) || typeof s.letter !== "string" || !LETTERS.includes(s.letter) || s.letter.length !== 1) return null;
    const len = (a) => Array.isArray(a) && a.length === n;
    const cutsOk = (c) => len(c) && c.every((r) => Array.isArray(r) && r.length === 4);
    const ansOk = (a, nullable) => len(a) && a.every((x) => (nullable && x === null) || cleanWords(x));
    if (!len(s.names) || !len(s.bots) || !len(s.wins) || !s.wins.every((x) => Number.isInteger(x) && x >= 0)) return null;
    if (!ansOk(s.answers, true) || !cutsOk(s.cuts) || !Array.isArray(s.hist) || s.hist.length > s.rounds) return null;
    const hist = s.hist.map((h) => {
      if (!h || typeof h.letter !== "string" || !LETTERS.includes(h.letter) || h.letter.length !== 1 || !ansOk(h.answers, false) || !cutsOk(h.cuts)) throw 0;
      return { letter: h.letter, answers: h.answers.map(cleanWords), cuts: h.cuts.map((r) => r.map(Boolean)) };
    });
    return { names: s.names.map((x) => String(x || "Player").slice(0, 16)), bots: s.bots.map(Boolean), n, rounds: s.rounds, round: s.round,
      letter: s.letter, used: Array.isArray(s.used) ? s.used.filter((l) => typeof l === "string" && LETTERS.includes(l)).slice(0, 10) : [s.letter],
      phase: s.phase, endsAt: 0, left: Math.max(0, Math.min(LIMIT, Number(s.left) || 0)), stopBy: [-1, 0, 1, 2, 3].includes(s.stopBy) && s.stopBy < n ? s.stopBy : -1,
      stopAt: 0, answers: s.answers.map((a) => (a === null ? null : cleanWords(a))), cuts: s.cuts.map((r) => r.map(Boolean)),
      hist, wins: s.wins.slice(), seq: Number(s.seq) || 0, mid: String(s.mid || "") };
  } catch { return null; }
}

// ---------------- Computer ----------------
// Each computer has its words ready at a random moment; if someone stops first it hands in what it has so far.

const botWord = (cat, letter) => {
  const list = WORDS[["naam", "jagah", "janwar", "cheez"][cat]].split(" ").filter((w) => w[0] === letter);
  return list.length && Math.random() > 0.12 ? list[Math.floor(Math.random() * list.length)] : "";
};
function botPlan(s, seat, now = Date.now()) {
  const words = [0, 1, 2, 3].map((c) => botWord(c, s.letter));
  return { words, start: now, ready: now + 22000 + Math.random() * 30000 };
}
function botHandIn(plan, now = Date.now()) {
  const done = Math.min(1, (now - plan.start) / (plan.ready - plan.start) + 0.15);
  return plan.words.map((w) => (Math.random() < done ? w : ""));
}

// ---------------- App state ----------------

const G = {
  screen: "home", mode: null,  // mode: cpu | host | guest
  me: 0, state: null, name: "", code: "", error: "", lastCode: "", rounds: 3, draft: ["", "", "", ""], draftKey: "", plans: {}, endAt: 0, sentKey: "",
  peer: null, token: 0, hostReady: false,
  seats: [null, null, null, null], // host: seat 1–3 → { name, cid, conn, lastSeen, lastAck, away }
  lobby: null,                     // guest: names seen in the lobby
  conn: null, lastSeen: 0, actId: 0, waitId: 0, lastActMsg: null,
  oppLeft: false, reconnecting: false, tries: 0, rcTimer: 0, joinTimer: 0, joinSlow: false,
  confirmLeave: false, teaseOpen: false, bubble: null, lastTease: 0, played: "",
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
(() => { const o = store.get("njjc-opts", "localStorage") || {}; if (ROUNDS.includes(o.rounds)) G.rounds = o.rounds; })();
const saveOpts = () => store.set("njjc-opts", { rounds: G.rounds }, "localStorage");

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
  if (G.mode === "guest") store.set("njjc-game", { mode: "guest", code: G.code, name: G.name });
  else if (G.mode === "cpu") store.set("njjc-game", { mode: "cpu", name: G.name, state: G.state });
  else if (G.mode === "host") store.set("njjc-game", { mode: "host", code: G.code, name: G.name, state: G.state,
    seats: G.seats.map((x) => (x ? { name: x.name, cid: x.cid } : null)) });
}

function newToken() {
  G.token++;
  clearTimeout(G.rcTimer); clearTimeout(G.joinTimer); G.plans = {};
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
  store.del("njjc-game");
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
  return true;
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
  const key = s.mid + ":" + s.round + ":" + s.phase;
  if (key === G.played) return;
  const first = !G.played;
  G.played = key;
  if (first) return;
  if (s.phase === "write") Sound.play("toss");
  else if (s.phase === "stop") Sound.play("innings");
  else if (s.phase === "over") {
    const t = totals(s), top = Math.max(...t), alone = t.filter((x) => x === top).length === 1;
    Sound.play(t[G.me] === top ? (alone ? "win" : "tie") : "lose", 0.3);
  }
}

// ---------------- Teases ----------------

function tease(k) {
  if (!PHRASES[k] || Date.now() - G.lastTease < 1500) return;
  G.lastTease = Date.now(); G.teaseOpen = false;
  showBubble(G.me, PHRASES[k], k);
  if (G.mode === "guest") send({ type: "tease", k });
  else if (G.mode === "host") for (let i = 1; i < 4; i++) sendTo(i, { type: "tease", k, who: 0 });
  else if (G.mode === "cpu" && Math.random() < 0.5) setTimeout(() => G.mode === "cpu" && G.state && showBubble(1 + Math.floor(Math.random() * (G.state.n - 1)), PHRASES.hehe, "hehe"), 1200);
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
    if (x.away) { x.away = false; render(); }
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
    else { x.away = true; x.awayAt = Date.now(); }
    broadcast(); render();
  });
  conn.on("error", () => {});
}

function startGame() {
  if (G.mode !== "host" || G.state) return;
  readHomeInputs();
  const friends = G.seats.filter(Boolean);
  if (!friends.length) return;
  G.seats = [null, ...friends, ...Array(3 - friends.length).fill(null)]; // close up any gaps
  G.state = newState([G.name, ...friends.map((x) => x.name)], Array(friends.length + 1).fill(false), G.rounds);
  G.screen = "game";
  save(); broadcast(); render();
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
  G.endAt = Date.now() + s.left;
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
    if (changed) render();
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

// ---------------- The clock: Stop, time up, and the computer's pens ----------------

const roundKey = (s) => s.mid + ":" + s.round;
function draftFor(s) {
  if (G.draftKey !== roundKey(s)) {
    const d = store.get("njjc-draft");
    G.draft = d && d.key === roundKey(s) && cleanWords(d.a) ? cleanWords(d.a) : ["", "", "", ""];
    G.draftKey = roundKey(s);
  }
  return G.draft;
}
const saveDraft = () => store.set("njjc-draft", { key: G.draftKey, a: G.draft });
const planFor = (s, i) => (G.plans[roundKey(s) + ":" + i] ||= botPlan(s, i));

function tick() {
  const s = G.state;
  if (s && (G.mode === "host" || G.mode === "cpu")) {
    const now = Date.now();
    if (s.phase === "write") {
      if (now >= s.endsAt) return localApply(-1, { type: "timeup" });
      for (let i = 0; i < s.n; i++) {
        if (!s.bots[i]) continue;
        const plan = planFor(s, i);
        if (now >= plan.ready && plan.words.every(Boolean)) return localApply(i, { type: "stop", a: plan.words });
      }
    } else if (s.phase === "stop") {
      if (!s.answers[G.me]) return localApply(G.me, { type: "answers", a: draftFor(s), round: s.round });
      for (let i = 0; i < s.n; i++) if (s.bots[i] && !s.answers[i]) return localApply(i, { type: "answers", a: botHandIn(planFor(s, i)), round: s.round });
      if (s.answers.every(Boolean) || now - s.stopAt > GRACE) return localApply(-1, { type: "close" });
    }
  }
  if (s && G.mode === "guest" && s.phase === "stop" && !s.answers[G.me] && !G.waitId && G.conn && G.conn.open && G.sentKey !== roundKey(s)) {
    G.sentKey = roundKey(s); // pens down: hand in what we have
    act({ type: "answers", a: draftFor(s), round: s.round });
  }
  updateClock();
}
setInterval(tick, 300);

function updateClock() {
  const el = document.getElementById("clock"), s = G.state;
  if (!el || !s) return;
  const left = s.phase !== "write" ? 0 : Math.max(0, G.mode === "guest" ? G.endAt - Date.now() : s.endsAt - Date.now());
  const sec = Math.ceil(left / 1000);
  el.textContent = s.phase === "write" ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : "";
  el.classList.toggle("late", s.phase === "write" && sec <= 10);
}

// ---------------- Drawing ----------------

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
const youName = (s, i) => (i === G.me ? "You" : s.names[i]);
const TITLE = "Naam Jagah Janwar Cheez";

function render() {
  // keep the cursor where it was: a redraw must never throw away what someone is writing
  const a = document.activeElement, id = a && a.id, sel = a && typeof a.selectionStart === "number" ? [a.selectionStart, a.selectionEnd] : null;
  syncWake();
  if (G.screen === "home") renderHome();
  else if (G.screen === "lobby") renderLobby();
  else if (G.screen === "wait") renderWait();
  else if (G.screen === "joining") {
    $app.innerHTML = `
      <h1 class="small">${TITLE}</h1>
      <h2>Joining room ${esc(G.code)}</h2>
      <p class="pencil" role="status">${G.joinSlow
        ? "Waiting for your friend to open the game. If they just sent you the link, they may still be in WhatsApp. Wrong code? Cancel and check it."
        : "Connecting to your friend…"}</p>
      <button class="text" data-a="home">Cancel</button>`;
  } else renderGame();
  if (id) { const el = document.getElementById(id); if (el && !el.disabled) { el.focus(); if (sel && el.setSelectionRange) try { el.setSelectionRange(...sel); } catch {} } }
  updateClock();
}

function renderHome() {
  const invite = urlRoom && !G.error ? urlRoom : "";
  const code = G.lastCode || urlRoom;
  const demo = ["Bilal", "Bahawalpur", "Bakri", "Bottle"];
  $app.innerHTML = `
    <p class="dateline runline pencil"><a class="runhead" href="./">Back Bench, page 7</a><span>${todayLine()}</span></p>
    <h1 class="njjc-title">${TITLE}</h1>
    <div class="njjc-demo" aria-hidden="true"><span class="letter">B</span><ol>${demo.map((w, c) => `<li><span class="cat">${CATS[c]}:</span> ${w} <span class="pts">10</span></li>`).join("")}</ol></div>
    <p class="lede">One letter, four lines: a name, a place, an animal and a thing. Finish first and shout Stop!</p>
    ${G.error ? `<p class="err" role="alert">${esc(G.error)}</p>` : ""}
    ${invite ? `<p class="invited">You're invited to room <strong>${esc(invite)}</strong>. Write your name, then join.</p>` : ""}

    <div class="line name-line"><label for="name">Name:</label><input type="text" id="name" maxlength="16" value="${esc(savedName())}" placeholder="write your name" autocomplete="nickname"></div>
    ${invite ? `<button class="ink" data-a="join">Join room ${esc(invite)}</button>` : ""}

    ${circlePick("rounds", "Rounds:", ROUNDS, G.rounds)}

    <h2>Play with friends</h2>
    <p>Start a room for two to four, each on their own phone.</p>
    ${navigator.onLine === false ? `<p class="pencil" role="status">You're offline. Play the computer until you're back online.</p>` : ""}
    <button class="${invite ? "pen" : "ink"}" data-a="create">Start a room</button>
    <div class="join">
      <label for="code">Got a code?</label>
      <input type="text" id="code" placeholder="ABCD" value="${esc(code)}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go">
      <button class="pen" data-a="join">Join</button>
    </div>

    <h2>Practice</h2>
    <p>You against two computers, ${BOTS[0]} and ${BOTS[1]}.</p>
    <button class="pen" data-a="cpu">Play the computer</button>

    <details class="how-box">
    <summary>How to play</summary>
    <ol class="how">
      <li>Everyone gets the same letter.</li>
      <li>Write a name, a place, an animal and a thing that start with it.</li>
      <li>Done with all four? Shout Stop! and it's pens down for everyone. Otherwise the round ends after 90 seconds.</li>
      <li>10 for an answer nobody else wrote, 5 if someone wrote the same, 0 for a blank. Anyone can cut a wrong answer with the red pen.</li>
    </ol>
    </details>
    <p class="pencil sound-line">${muteHtml()}</p>
    <p class="other-game">Also on the back bench: <a href="cricket.html">Hand Cricket</a>, <a href="dots.html">Dots and Boxes</a>, <a href="zero.html">Zero Kaata</a>, <a href="book.html">Book Cricket</a>, <a href="badshah.html">Badshah Wazir Chor Sipahi</a>, <a href="phansi.html">Phansi</a>. <a class="contents" href="./">Contents</a></p>`;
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
    <h1 class="small">${TITLE}</h1>
    <h2>Your room code</h2>
    <div class="bigcode" aria-label="Room code ${esc(G.code.split("").join(" "))}">${esc(G.code)}</div>
    <p class="invite">${esc(link)}</p>
    <div class="row">
      <a class="ink wa" href="https://wa.me/?text=${encodeURIComponent(`Naam Jagah Janwar Cheez khelega? Room ${G.code}: ${link}`)}" target="_blank" rel="noopener">Send on WhatsApp</a>
      ${navigator.share ? `<button class="pen" data-a="share" data-link="${esc(link)}">Share another way</button>` : ""}
      <button class="pen" data-a="copy" data-link="${esc(link)}">Copy link</button>
    </div>
    <h2>Players</h2>
    ${seatList(lobbyNames(), 0, "waiting…")}
    <p class="${G.error ? "err" : "pencil"}" role="status">${G.error ? esc(G.error) : !G.hostReady ? "Opening the room…"
      : friends === 0 ? "Waiting for a friend to join. You need at least one." : friends === 3 ? "Everyone's here." : "Start when you're ready, or wait for more friends."}</p>
    ${circlePick("rounds", "Rounds:", ROUNDS, G.rounds)}
    <div class="choices"><button class="ink" data-a="start" ${G.hostReady && friends ? "" : "disabled"}>Start the game</button>
    <button class="text" data-a="home">Cancel</button></div>`;
}

function renderWait() {
  const names = G.lobby || [];
  $app.innerHTML = `
    <h1 class="small">${TITLE}</h1>
    <h2>Room ${esc(G.code)}</h2>
    ${seatList(names, G.me, "waiting…")}
    <p class="pencil" role="status">${G.oppLeft ? (G.reconnecting ? "Connection lost. Reconnecting…" : `Couldn't reconnect. <button class="text" data-a="retry">Try again</button>`)
      : `Waiting for ${esc(names[0] || "your friend")} to start the game.`}</p>
    <button class="text" data-a="home">Leave</button>`;
}

function why(w, letter) {
  const k = norm(w);
  if (!k) return "blank";
  if (k[0] !== letter.toLowerCase()) return `not ${letter}`;
  return "";
}

function renderGame() {
  const s = G.mode === "guest" ? G.state : maskFor(G.state, G.me);
  if (!s) return;
  stateSounds(s);
  const me = G.me, offline = G.mode === "guest" && (!G.conn || !G.conn.open);
  const tot = totals(s);
  const scoreRow = `<p class="njjc-score">${s.names.map((n, i) => `<span style="color:${PEN[i]}">${esc(i === me ? n + " (you)" : n)} <b>${tot[i]}</b></span>`).join("")}</p>`;

  let body = "", call = "", sub = "";
  if (s.phase === "write" || s.phase === "stop") {
    const d = draftFor(s), locked = s.phase !== "write" || !!s.answers[me] || offline;
    const full = d.every((w) => w.trim());
    if (s.phase === "write") { call = `Letter ${s.letter}`; sub = offline ? "" : "Write one of each, then shout Stop!"; }
    else { call = s.stopBy >= 0 ? `${esc(youName(s, s.stopBy))} said Stop! Pens down.` : "Time's up! Pens down."; sub = "Collecting everyone's answers…"; }
    body = `<div class="njjc-head"><span class="letter big" aria-label="Letter ${s.letter}">${s.letter}</span><span class="clock pencil" id="clock" aria-live="off"></span></div>
      <div class="njjc-form">${CATS.map((c, i) => `<div class="line name-line"><label for="w${i}">${c}:</label><input type="text" id="w${i}" data-i="${i}" maxlength="24" value="${esc(d[i])}" placeholder="${CAT_SAY[i]}" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="${i < 3 ? "next" : "done"}" ${locked ? "disabled" : ""}></div>`).join("")}</div>
      ${s.phase === "write" ? `<div class="choices"><button class="ink stop" data-a="stop" ${full && !locked && !G.waitId ? "" : "disabled"}>Stop!</button></div>` : ""}`;
  } else {
    const r = s.phase === "over" ? s.hist[s.hist.length - 1] : s;
    const pts = scoreRound(r.letter, r.answers, r.cuts);
    const live = s.phase === "review" && !offline;
    call = s.phase === "review" ? `Letter ${r.letter}: answers` : `Last round: letter ${r.letter}`;
    sub = live ? "Wrong answer? Tap it to cut it with the red pen." : "";
    body = `<div class="njjc-cards">${r.answers.map((a, i) => `<div class="card" style="--pen:${PEN[i]}">
      <p class="who">${esc(youName(s, i))} <span class="rpts">+${sum(pts[i])}</span></p>
      <ol>${a.map((w, c) => { const z = why(w, r.letter), cut = r.cuts[i][c];
        const label = `${CATS[c]}: ${w || "blank"}, ${pts[i][c]} points${cut ? ", cut" : ""}`;
        const word = w ? esc(w) : "—";
        return `<li><span class="cat">${CATS[c]}:</span> ${live && w ? `<button class="ans${cut ? " cut" : ""}" data-a="cut" data-r="${i}" data-c="${c}" aria-pressed="${cut}" aria-label="${esc(label)}">${word}</button>` : `<span class="ans${cut ? " cut" : ""}">${word}</span>`}
          <span class="pts p${pts[i][c]}">${pts[i][c]}</span>${z && w ? ` <small class="pencil">${z}</small>` : ""}</li>`; }).join("")}</ol></div>`).join("")}</div>
      ${s.phase === "review" ? `<div class="choices"><button class="ink" data-a="next" ${offline || G.waitId ? "disabled" : ""}>${s.round >= s.rounds ? "See who won" : `Next round (${s.round + 1} of ${s.rounds})`}</button></div>` : ""}`;
  }

  let notice = "";
  if (offline) notice = `<p class="notice" role="status">${G.reconnecting ? "Connection lost. Reconnecting…" : `Couldn't reconnect. <button class="text" data-a="retry">Try again</button>`}</p>`;
  const away = G.mode === "host" ? G.seats.map((x, i) => (x && x.away && i < s.n ? s.names[i] : "")).filter(Boolean) : [];
  if (away.length) notice = `<p class="notice" role="status">${away.map(esc).join(" and ")} ${away.length > 1 ? "are" : "is"} away. Their lines stay blank until they're back.</p>`;

  let result = "", tally = "";
  if (s.phase === "over") {
    const top = Math.max(...tot), winners = s.names.map((_, i) => i).filter((i) => tot[i] === top), iWon = winners.includes(me);
    const head = winners.length > 1 ? `${winners.map((i) => esc(youName(s, i))).join(" and ")} tie on ${top}!` : iWon ? `You win with ${top}!` : `${esc(s.names[winners[0]])} wins with ${top}`;
    const canRematch = G.mode !== "guest" || (G.conn && G.conn.open);
    result = `<div class="result"><h2 class="${iWon ? "win" : "lose"}">${head}</h2>
      ${s.wins.some((w, i) => w !== (winners.includes(i) ? 1 : 0)) ? `<p class="pencil">Games won: ${s.names.map((_, i) => `${esc(youName(s, i))} ${s.wins[i]}`).join(", ")}.</p>` : ""}
      <div class="choices"><button class="ink" data-a="rematch" ${canRematch && !G.waitId ? "" : "disabled"}>${iWon ? "Play again" : "Badla lena hai?"}</button>
      <button class="pen" data-a="home">Home</button></div></div>`;
  }
  if (s.hist.length) {
    tally = `<table class="tally"><thead><tr><th></th>${s.names.map((n, i) => `<th style="color:${PEN[i]}">${esc(n)}</th>`).join("")}</tr></thead>
      <tbody>${s.hist.map((h) => `<tr><th>${h.letter}</th>${scoreRound(h.letter, h.answers, h.cuts).map((row) => `<td>${sum(row)}</td>`).join("")}</tr>`).join("")}</tbody>
      ${s.phase === "over" ? `<tfoot><tr><th>Total</th>${tot.map((x) => `<td>${x}</td>`).join("")}</tr></tfoot>` : ""}</table>`;
  }

  const confirm = G.confirmLeave ? `<div class="confirm" role="alertdialog" aria-label="Leave the game?"><p>Leave the game?${G.mode === "host" ? " It ends for everyone." : ""}</p>
    <div class="choices"><button class="ink" data-a="home">Leave</button><button class="pen" data-a="stay">Keep playing</button></div></div>` : "";
  const canTease = (G.mode === "cpu" || (online() && !offline)) && s.phase !== "write";
  const teases = !canTease ? "" : G.teaseOpen
    ? `<p class="teases open">${Object.entries(PHRASES).map(([k, t]) => `<button class="tease" data-a="tease" data-v="${k}">${t}</button>`).join(" ")} <button class="text say" data-a="say">close</button></p>`
    : `<p class="teases"><button class="text say" data-a="say">Say something</button></p>`;
  const bubble = G.bubble ? `<p class="dots-bubble" style="color:${PEN[G.bubble.who]}" role="status">${esc(G.bubble.who === me ? "You" : s.names[G.bubble.who])}: “${esc(G.bubble.text)}”</p>` : "";
  const where = G.mode === "cpu" ? "vs computer" : `room ${esc(G.code)}`;

  $app.innerHTML = `
    <div class="gamehead"><h1 class="small">${TITLE}</h1><span class="pencil">${where}, round ${s.round} of ${s.rounds}</span>
      <div class="tools">${muteHtml()}<button class="leave" data-a="leave">Leave</button></div></div>
    ${confirm}
    ${scoreRow}
    ${notice}
    <p class="call" aria-live="polite">${call}</p>
    <p class="sub pencil" aria-live="polite">${sub}</p>
    ${body}
    ${bubble}
    ${result}
    ${tally}
    ${teases}`;
  if (s.phase === "over" && G.shownOver !== s.mid) {
    G.shownOver = s.mid;
    setTimeout(() => $app.querySelector(".result")?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "nearest" }), 400);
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
  const pool = BOTS.filter((b) => b.toLowerCase() !== G.name.toLowerCase()).slice(0, 2);
  G.state = newState([G.name, ...pool], [false, true, true], G.rounds);
  G.screen = "game";
  save(); render();
  document.getElementById("w0")?.focus();
}

function handle(a, el) {
  if (a !== "cut") Sound.play("click");
  switch (a) {
    case "create": readHomeInputs(); return startHost({});
    case "join": readHomeInputs(); return joinRoom(urlRoom && el.classList.contains("ink") ? urlRoom : "");
    case "cpu": return startCpu();
    case "start": return startGame();
    case "stop": { const s = G.state; if (s) act({ type: "stop", a: draftFor(s) }); return; }
    case "cut": Sound.play("line"); return act({ type: "cut", r: Number(el.dataset.r), c: Number(el.dataset.c) });
    case "next": return act({ type: "next" });
    case "rematch": return act({ type: "rematch" });
    case "leave":
      if (G.state && G.state.phase !== "over") { G.confirmLeave = true; render(); $app.querySelector(".confirm .pen")?.focus(); return; }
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
// Writing: keep the draft as you type (no redraw), and light up Stop! once all four are filled.
$app.addEventListener("input", (e) => {
  const i = Number(e.target.dataset && e.target.dataset.i);
  if (!G.state || !/^w[0-3]$/.test(e.target.id)) return;
  draftFor(G.state)[i] = e.target.value.slice(0, 24);
  saveDraft();
  const btn = $app.querySelector("[data-a=stop]");
  if (btn) btn.disabled = !G.draft.every((w) => w.trim()) || !!G.waitId;
});
$app.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "code") handle("join", e.target);
  if (e.key === "Enter" && /^w[0-3]$/.test(e.target.id)) {
    e.preventDefault();
    const k = Number(e.target.id[1]);
    if (k < 3) document.getElementById("w" + (k + 1))?.focus();
    else { const b = $app.querySelector("[data-a=stop]"); if (b && !b.disabled) handle("stop", b); }
  }
  if (e.key === "Escape" && G.confirmLeave) { G.confirmLeave = false; render(); }
});
$app.addEventListener("change", (e) => { if ((G.screen === "home" || G.screen === "lobby") && e.target.name) readHomeInputs(); });

async function shareInvite(btn) {
  const link = btn.dataset.link;
  if (navigator.share) {
    try { await navigator.share({ title: TITLE, text: `Naam Jagah Janwar Cheez khelega? Room ${G.code}`, url: link }); return; } catch (e) { if (e && e.name === "AbortError") return; }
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
  const g = store.get("njjc-game");
  if (g && g.mode === "guest" && g.code) { G.resumeName = g.name; joinRoom(g.code); return; }
  if (g && g.mode === "host" && g.code) {
    const s = g.state && typeof g.state.endsAt === "number" && cleanState(g.state) ? g.state : null; // the host's own copy keeps its clock
    if (s) G.played = s.mid + ":" + s.round + ":" + s.phase;
    startHost({ code: g.code, state: s, seats: g.seats });
    if (!s && g.name) { G.name = g.name; render(); }
    return;
  }
  if (g && g.mode === "cpu" && g.state && cleanState(g.state) && typeof g.state.endsAt === "number") {
    G.mode = "cpu"; G.me = 0; G.name = g.name; G.state = g.state; G.screen = "game"; G.played = g.state.mid + ":" + g.state.round + ":" + g.state.phase;
    render(); return;
  }
  render();
})();
