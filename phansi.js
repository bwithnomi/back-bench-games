// Phansi: one of you writes a secret word with a hint, the other guesses letters. Six wrong and the man is hanged.
"use strict";

const PEER_PREFIX = "hand-cricket-school-phansi-v1-";
const SIZES = [2, 4];                   // words in a match (each of you writes half)
const PEN = ["#16307e", "#c0282d"];
const PHRASES = { oye: "Chal oye!", aaja: "Aaja, aaja!", bachgaya: "Bach gaya!", kyabaat: "Kya baat hai!", hehe: "Hehe!" };
const LIVES = 6;                        // head, body, two arms, two legs
const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const HINTS = ["Film", "Cricketer", "City", "Food", "Anything"];

// The computer's words: what every back bench argued about.
const BANK = {
  Film: "SHOLAY DILWALE LAGAAN DANGAL BAAZIGAR DEVDAS MAULA_JATT PATHAAN JAWAN DHOOM TERE_NAAM BOL WAAR KUCH_KUCH_HOTA_HAI MUGHAL_E_AZAM ANDAZ_APNA_APNA HERA_PHERI",
  Cricketer: "AFRIDI WASIM_AKRAM IMRAN_KHAN BABAR_AZAM SACHIN DHONI KOHLI SHOAIB_AKHTAR INZAMAM WAQAR_YOUNIS SHAHEEN ROHIT SEHWAG MIANDAD MISBAH YOUNIS_KHAN SAQLAIN KAPIL_DEV",
  City: "LAHORE KARACHI PESHAWAR QUETTA MULTAN ISLAMABAD DELHI MUMBAI JAIPUR KOLKATA SIALKOT HYDERABAD AMRITSAR FAISALABAD MURREE SWAT CHENNAI",
  Food: "BIRYANI NIHARI SAMOSA PAKORA JALEBI GOL_GAPPA HALEEM KARAHI PARATHA CHAAT LASSI KHEER GULAB_JAMUN BUN_KABAB HALWA_PURI CHANA_CHAAT SAAG",
};
const bankWords = (h) => BANK[h].split(" ").map((w) => w.replace(/_/g, " "));

// ---------------- Rules ----------------
// setter writes; the other (1 - setter) guesses. Phases: set, guess, end (the word is shown), over (match done).

const rid = () => Math.random().toString(36).slice(2, 10);
const cleanWord = (w) => String(w || "").toUpperCase().replace(/[^A-Z ]/g, "").replace(/\s+/g, " ").trim();
const letterCount = (w) => w.replace(/ /g, "").length;
const okWord = (w) => letterCount(w) >= 3 && w.length <= 24 && new Set(w.replace(/ /g, "")).size >= 2;
const misses = (s) => s.guessed.filter((l) => !(s.hits || []).includes(l));
const solved = (word, guessed) => word.replace(/ /g, "").split("").every((c) => guessed.includes(c));

function newState(names, first, wins = [0, 0], draws = 0, rounds = 4) {
  return { names, first, setter: first, rounds, round: 1, points: [0, 0], wins, draws, phase: "set",
    word: "", hint: "", guessed: [], hits: [], result: "", seq: 0, mid: rid(), last: null };
}

function apply(s, p, a) {
  if (!s || !a) return null;
  const t = JSON.parse(JSON.stringify(s));
  const guesser = 1 - s.setter;
  switch (a.type) {
    case "set": {
      const w = cleanWord(a.word), h = HINTS.includes(a.hint) ? a.hint : "Anything";
      if (s.phase !== "set" || p !== s.setter || !okWord(w)) return null;
      t.word = w; t.hint = h; t.guessed = []; t.hits = []; t.phase = "guess"; t.last = null;
      break;
    }
    case "guess": {
      const l = String(a.l || "").toUpperCase();
      if (s.phase !== "guess" || p !== guesser || l.length !== 1 || !ABC.includes(l) || s.guessed.includes(l)) return null;
      t.guessed.push(l);
      const hit = s.word.includes(l);
      if (hit) t.hits.push(l);
      t.last = { l, hit };
      if (solved(s.word, t.guessed)) { t.phase = "end"; t.result = "saved"; t.points[guesser]++; }
      else if (t.guessed.length - t.hits.length >= LIVES) { t.phase = "end"; t.result = "hanged"; t.points[s.setter]++; }
      break;
    }
    case "next": {
      if (s.phase !== "end" || (p !== 0 && p !== 1)) return null;
      if (s.round >= s.rounds) {
        t.phase = "over";
        if (t.points[0] === t.points[1]) t.draws++; else t.wins[t.points[0] > t.points[1] ? 0 : 1]++;
      } else {
        t.round++; t.setter = 1 - s.setter; t.phase = "set"; t.word = ""; t.hint = ""; t.guessed = []; t.hits = []; t.result = ""; t.last = null;
      }
      break;
    }
    case "rematch": {
      if (s.phase !== "over") return null;
      const r = newState(s.names.slice(), 1 - s.first, s.wins.slice(), s.draws, s.rounds);
      r.seq = s.seq + 1;
      return r;
    }
    default: return null;
  }
  t.seq++;
  return t;
}

// Who acts next: the writer while writing, the guesser while guessing, anyone otherwise.
const turnOf = (s) => (s.phase === "set" ? s.setter : s.phase === "guess" ? 1 - s.setter : 0);

// What one player may see: while they're guessing, letters they haven't found are blanks.
function maskFor(s, me) {
  if (!s || s.phase !== "guess" || me === s.setter) return s;
  const t = JSON.parse(JSON.stringify(s));
  t.word = s.word.split("").map((c) => (c === " " || s.hits.includes(c) ? c : "_")).join("");
  return t;
}

// Checks a state that came over the network before using it.
function cleanState(s) {
  try {
    if (!s || typeof s !== "object") return null;
    const num = (x) => Number.isInteger(x) && x >= 0 && x < 10000;
    if (![0, 1].includes(s.first) || ![0, 1].includes(s.setter) || !SIZES.includes(s.rounds) || !num(s.round) || s.round < 1 || s.round > s.rounds) return null;
    if (!["set", "guess", "end", "over"].includes(s.phase) || !Number.isInteger(s.seq)) return null;
    const pair = (x) => Array.isArray(x) && x.length === 2 && x.every(num);
    if (!pair(s.points) || !pair(s.wins) || !num(s.draws)) return null;
    const names = Array.isArray(s.names) ? s.names.map((x) => String(x || "Player").slice(0, 16)) : null;
    if (!names || names.length !== 2) return null;
    const word = String(s.word || "");
    if (word.length > 24 || !/^[A-Z _]*$/.test(word) || (s.phase !== "set" && !word.replace(/[ _]/g, "").length && !word.includes("_"))) return null;
    const letters = (x) => Array.isArray(x) && x.length <= 26 && x.every((l) => typeof l === "string" && l.length === 1 && ABC.includes(l));
    if (!letters(s.guessed) || !letters(s.hits) || !s.hits.every((l) => s.guessed.includes(l))) return null;
    return { names, first: s.first, setter: s.setter, rounds: s.rounds, round: s.round, points: s.points.slice(), wins: s.wins.slice(), draws: s.draws,
      phase: s.phase, word, hint: HINTS.includes(s.hint) ? s.hint : s.phase === "set" ? "" : "Anything", guessed: s.guessed.slice(), hits: s.hits.slice(),
      result: s.result === "saved" || s.result === "hanged" ? s.result : "", seq: s.seq, mid: String(s.mid || ""),
      last: s.last && typeof s.last.l === "string" && ABC.includes(s.last.l) && s.last.l.length === 1 ? { l: s.last.l, hit: !!s.last.hit } : null };
  } catch { return null; }
}

// ---------------- Computer ----------------

const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
const FREQ = "AEIRNHLOSTUMKDBGPYCJFWVZXQ";

function cpuWord() {
  const hint = pickOne(["Film", "Cricketer", "City", "Food"]);
  return { word: pickOne(bankWords(hint)), hint };
}

// Everyday words the computer knows, on top of its own list: it learns from how the blanks fill in.
const LEXICON = (Object.keys(BANK).flatMap(bankWords).join(" ") + " " +
  "AMMI ABBU BHAI BAJI CHACHA KHALA NANI DADI MASTER TEACHER SCHOOL BASTA KITAAB COPY PENCIL RUBBER SHARPENER TIFFIN BENCH DESK " +
  "CRICKET BALL WICKET SIXER CHAKKA CHAUKA KABADDI PATANG DOR GULLI DANDA LUDO CARROM KANCHE " +
  "MANGO AAM KELA SEB ANGOOR TARBOOZ CHAI DOODH LASSI ROTI CHAWAL DAAL SABZI ANDA MURGHI GOSHT KABAB TIKKA PIZZA BURGER " +
  "RICKSHAW BUS TRAIN CYCLE MOTOR GAARI JAHAZ CHAPPAL JOOTA SHALWAR KAMEEZ DUPATTA TOPI CHASHMA GHARI MOBILE " +
  "BASANT EID SHAADI MEHNDI MELA BAZAAR MASJID MANDIR DARYA PAHAR BAARISH BADAL SOORAJ CHAAND TAARE PHOOL BAGH " +
  "TOTA MAINA BILLI KUTTA GHORA GADHA HAATHI SHER BANDAR MACHLI MORR BAKRI BHAINS CAMEL TIGER LION ELEPHANT MONKEY " +
  "PUNJAB SINDH KASHMIR GHAZAL QAWWALI TANDOOR SARSON BIRYANI PAKISTAN INDIA LONDON DUBAI MAKKAH MADINAH " +
  "APPLE ORANGE BANANA GRAPES SCHOOL FRIEND MOTHER FATHER SISTER BROTHER WATER HOUSE GARDEN WINDOW TABLE CHAIR " +
  /* the names, places, animals and things from Naam Jagah Janwar Cheez */
  "AHMED AYESHA ALI ASAD AMNA BILAL BUSHRA BABAR CHANDNI CHAAND DANISH DUA DANIYAL EHSAN ERUM EMAN FAISAL FATIMA FARHAN GHAZALA GHULAM GUL HAMZA HINA HARIS IMRAN IQRA IRFAN JAVED JAMILA JUNAID KAMRAN KIRAN KASHIF LAILA LIAQAT LAIBA MARIAM MOHSIN MEHWISH NADIA NABEEL NOOR OMAR OWAIS PARVEEN PERVAIZ RABIA RIZWAN RAHEEL SANA SAAD SHAHID TARIQ TAHIRA TALHA USMAN UZMA UMER WAQAS WAJIHA WASEEM YASIR YUSRA YOUSUF ABBOTTABAD ATTOCK AMRITSAR BAHAWALPUR BUREWALA BANGKOK CHITRAL CHAKWAL CHENNAI DERA DELHI DUBAI EGYPT ENGLAND FAISALABAD FIJI FRANCE GILGIT GUJRANWALA GHANA HYDERABAD HUNZA HARIPUR ISLAMABAD INDONESIA IRAN JHELUM JACOBABAD JAPAN KARACHI KASUR KABUL LAHORE LARKANA LONDON MULTAN MARDAN MUMBAI NARAN NOWSHERA NEPAL OKARA OMAN OSLO PESHAWAR PINDI PARIS QUETTA RAWALPINDI RAHIMYARKHAN RIYADH SIALKOT SUKKUR SWAT TAXILA THATTA TURKEY UMERKOT UKRAINE UGANDA WAZIRABAD WAH WASHINGTON YEMEN YAZMAN YANGON ANT ALLIGATOR APE BAKRI BEAR BUFFALO BANDAR CAMEL CAT CHEETAH DEER DOG DONKEY EAGLE ELEPHANT EEL FOX FROG FALCON GOAT GIRAFFE GORILLA HORSE HIPPO HIRAN IGUANA IBEX IMPALA JACKAL JAGUAR JELLYFISH KANGAROO KOALA KUTTA LION LEOPARD LIZARD MONKEY MOUSE MARKHOR NIGHTINGALE NEWT NILGAI OWL OSTRICH OCTOPUS PARROT PANDA PEACOCK QUAIL RABBIT RAT RHINO SNAKE SHEEP SQUIRREL TIGER TORTOISE TOTA ULLU URIAL VULTURE WOLF WHALE WALRUS YAK ZEBRA APPLE ALMIRAH ANDA BALL BAT BOTTLE BOOK CAR CHAIR CHAPPAL CUP DOOR DESK DOLL ERASER ENVELOPE ENGINE FAN FORK FOOTBALL GLASS GLUE GUITAR HAT HAMMER HANDKERCHIEF INKPOT IRON ICECREAM JUG JACKET JAR KITE KEY KURSI LAMP LANTERN LOTA MIRROR MOBILE MATKA NOTEBOOK NEEDLE NAIL ORANGE OVEN ONION PEN PENCIL PLATE QUILT QALAM RADIO RULER RUBBER SPOON SHARPENER SHOE TABLE TIFFIN TORCH UMBRELLA UTENSIL VASE WATCH WALLET WINDOW YOYO YARN YOGURT").split(/\s+/).filter((w) => /^[A-Z_]+$/.test(w))
  .map((w) => w.replace(/_/g, " "));

// Counts letters over the words that could still be the answer; the most common one is the best guess.
function letterScores(s, strict) {
  const pattern = maskFor(s, 1 - s.setter).word, miss = misses(s), n = pattern.replace(/ /g, "").length;
  const fits = (w) => strict
    ? w.length === pattern.length && [...w].every((c, i) => (pattern[i] === "_" ? c !== " " && !s.hits.includes(c) : pattern[i] === c))
    : w.replace(/ /g, "").length === n;
  const pool = LEXICON.filter((w) => fits(w) && !miss.some((m) => w.includes(m)));
  const count = {};
  for (const w of pool) for (const c of new Set(w.replace(/ /g, ""))) if (!s.guessed.includes(c)) count[c] = (count[c] || 0) + 1;
  return Object.entries(count).sort((a, b) => b[1] - a[1]);
}

// Letter pairs from the vocabulary (^ and $ mark the edges of a word): what tends to sit next to what.
const PAIRS = {}, SINGLE = {};
for (const w of LEXICON) for (const part of w.split(" ")) {
  const x = "^" + part + "$";
  for (let i = 0; i < x.length - 1; i++) PAIRS[x[i] + x[i + 1]] = (PAIRS[x[i] + x[i + 1]] || 0) + 1;
  for (const c of part) SINGLE[c] = (SINGLE[c] || 0) + 1;
}
// For a word it doesn't know: score each letter by how well it fits beside the letters already found.
function pairGuess(s) {
  const pat = maskFor(s, 1 - s.setter).word, score = {}, miss = misses(s);
  for (const part of pat.split(" ")) {
    const x = "^" + part + "$";
    for (let i = 1; i < x.length - 1; i++) {
      if (x[i] !== "_") continue;
      const L = x[i - 1], R = x[i + 1];
      for (const c of ABC) {
        if (s.guessed.includes(c) || miss.includes(c)) continue;
        const pl = L === "_" ? 1 : (PAIRS[L + c] || 0) + 0.2, pr = R === "_" ? 1 : (PAIRS[c + R] || 0) + 0.2;
        score[c] = (score[c] || 0) + pl * pr * (L === "_" && R === "_" ? (SINGLE[c] || 0) / 40 : 1);
      }
    }
  }
  const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : [...FREQ].find((l) => !s.guessed.includes(l));
}

// Easy slips often. Sneaky first checks every word it knows that fits the blanks, then reads letter pairs.
function cpuGuess(s, level) {
  const left = [...FREQ].filter((l) => !s.guessed.includes(l));
  if (level === "easy" && Math.random() < 0.4) return left[Math.floor(Math.random() * Math.min(7, left.length))];
  const known = level === "sneaky" && letterScores(s, true)[0];
  return known ? known[0] : pairGuess(s);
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
  const o = store.get("phansi-opts", "localStorage") || {};
  if (SIZES.includes(o.size)) G.size = o.size;
  if (o.level === "easy") G.cpuLevel = "easy";
  G.friend = typeof o.friend === "string" ? o.friend.slice(0, 16) : "";
})();
const saveOpts = () => store.set("phansi-opts", { size: G.size, level: G.cpuLevel, friend: G.friend }, "localStorage");

function myName() {
  const el = document.getElementById("name");
  const n = ((el && el.value) || savedName()).trim().slice(0, 16) || "Player";
  try { localStorage.setItem("hc-name", n); } catch {}
  return n;
}
const online = () => G.mode === "host" || G.mode === "guest";
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function save() {
  if (G.mode === "guest") store.set("phansi-game", { mode: "guest", code: G.code, name: G.name });
  else if (G.mode) store.set("phansi-game", { mode: G.mode, code: G.code, name: G.name, state: G.state, guestCid: G.guestCid, level: G.cpuLevel });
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
  store.del("phansi-game");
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
    localApply(G.mode === "here" ? turnOf(G.state) : G.me, a);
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
  if (!s || turnOf(s) !== 1 || (s.phase !== "set" && s.phase !== "guess")) return;
  const tok = G.token;
  G.cpuTimer = setTimeout(() => {
    if (tok !== G.token || G.state !== s) return;
    if (s.phase === "set") localApply(1, { type: "set", ...cpuWord() });
    else localApply(1, { type: "guess", l: cpuGuess(s, G.cpuLevel) });
  }, s.phase === "set" ? 900 : 700 + Math.random() * 600);
}

function send(msg) { if (G.conn && G.conn.open) { try { G.conn.send(msg); } catch {} } }
function broadcast() { if (G.mode === "host" && G.state) send({ type: "state", s: maskFor(G.state, 1), ack: G.lastAck }); } // the friend never gets a word they are guessing

// Sounds for what just happened, once per move (never again after a refresh).
function moveSounds(s) {
  if (!s || s.seq === G.played) return;
  const first = G.played === -1;
  G.played = s.seq;
  if (first) return;
  if (s.phase === "set") { Sound.play(s.round === 1 ? "toss" : "click"); return; }
  if (s.phase === "guess" && !s.last) { Sound.play("line"); return; }
  if (s.last) Sound.play(s.last.hit ? "box" : "line");
  if (s.phase === "end") {
    if (s.result === "hanged") Sound.play("out", 0.3);
    else Sound.play("tease", "bachgaya");
  }
  if (s.phase === "over") {
    const d = s.points[0] - s.points[1], w = d === 0 ? -1 : d > 0 ? 0 : 1;
    Sound.play(w < 0 ? "tie" : G.mode === "here" || w === G.me ? "win" : "lose", 0.3);
  }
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

// The gallows in ballpoint; the man in pencil, one stroke per wrong letter. Hanged: he goes red with crossed eyes.
const MAN = [
  `<circle cx="112" cy="58" r="13"/>`,
  `<path d="M112 71 L112 112"/>`,
  `<path d="M112 82 L96 100"/>`,
  `<path d="M112 82 L128 100"/>`,
  `<path d="M112 112 L99 138"/>`,
  `<path d="M112 112 L125 138"/>`,
];
function gallowsSVG(wrong, result, fresh) {
  const n = Math.min(LIVES, wrong);
  const face = result === "hanged"
    ? `<path class="face" d="M106 53 l5 5 M111 53 l-5 5 M113 53 l5 5 M118 53 l-5 5"/>`
    : result === "saved" ? `<path class="face" d="M106 61 q6 6 12 0"/><circle class="eye" cx="107" cy="54" r="1.4"/><circle class="eye" cx="117" cy="54" r="1.4"/>` : "";
  return `<svg class="gallows${result === "hanged" ? " hanged" : ""}" viewBox="0 0 160 170" role="img" aria-label="${n} of ${LIVES} wrong${result === "hanged" ? ", hanged" : ""}">
    <g filter="url(#wob)" class="frame"><path d="M14 160 L92 160 M34 160 L34 18 L112 18 L112 45 M34 44 L58 18"/></g>
    <g filter="url(#wob)" class="man">${MAN.slice(0, n).map((d, i) => (fresh && i === n - 1 ? d.replace("/>", ' class="new"/>') : d)).join("")}${n >= 1 ? face : ""}</g>
  </svg>`;
}

function wordHtml(word, opts = {}) {
  // opts.show: letters the viewer hasn't found are drawn faintly (the writer's view)
  const words = word.split(" ");
  return `<p class="ph-word" aria-label="${opts.label || "The word"}">${words.map((w) => `<span class="w">${[...w].map((c) => {
    const known = c !== "_" && (!opts.hits || opts.hits.includes(c));
    return `<span class="ch${known ? "" : " blank"}">${c === "_" ? "" : known || opts.show ? c : ""}</span>`;
  }).join("")}</span>`).join("")}</p>`;
}

function padHtml(s, live) {
  return `<div class="ph-pad" role="group" aria-label="Letters">${[...ABC].map((l) => {
    const used = s.guessed.includes(l), hit = s.hits.includes(l);
    return `<button class="ph-key${used ? (hit ? " hit" : " miss") : ""}" data-a="guess" data-l="${l}" ${!used && live ? "" : "disabled"} aria-label="${l}${used ? (hit ? ", in the word" : ", not in the word") : ""}">${l}</button>`;
  }).join("")}</div>`;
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
      <h1 class="small">Phansi</h1>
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
    <p class="dateline runline pencil"><a class="runhead" href="./">Back Bench, page 5</a><span>${todayLine()}</span></p>
    <h1>Phansi</h1>
    <div class="ph-demo" aria-hidden="true">${gallowsSVG(4, "", false)}${wordHtml("L_H_RE")}</div>
    <p class="lede">One of you writes a secret word, the other guesses letters. Six wrong and he's hanged.</p>
    ${G.error ? `<p class="err" role="alert">${esc(G.error)}</p>` : ""}
    ${invite ? `<p class="invited">You're invited to room <strong>${esc(invite)}</strong>. Write your name, then join.</p>` : ""}

    <div class="line name-line"><label for="name">Name:</label><input type="text" id="name" maxlength="16" value="${esc(savedName())}" placeholder="write your name" autocomplete="nickname"></div>
    ${invite ? `<button class="ink" data-a="join">Join room ${esc(invite)}</button>` : ""}

    ${circlePick("size", "Words:", SIZES, G.size, (n) => n)}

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
    <p>Two of you, one phone. Look away while the other writes!</p>
    <div class="line name-line friend-line"><label for="friend">Friend:</label><input type="text" id="friend" maxlength="16" value="${esc(G.friend)}" placeholder="their name" autocomplete="off"></div>
    <button class="pen" data-a="here">Play here</button>

    <h2>Practice</h2>
    ${circlePick("lvl", "Computer:", ["easy", "sneaky"], G.cpuLevel)}
    <p class="pencil">The computer picks films, cricketers, cities and food. Sneaky guesses like it knows them too.</p>
    <button class="pen" data-a="cpu">Play the computer</button>

    <details class="how-box">
    <summary>How to play</summary>
    <ol class="how">
      <li>One of you writes a secret word and picks a hint: film, cricketer, city, food or anything.</li>
      <li>The other guesses one letter at a time. Right letters fill in the blanks.</li>
      <li>Every wrong letter draws one more part of the man. Six wrong and it's phansi.</li>
      <li>Find the word and you get the point; hang and the writer gets it. Then swap.</li>
    </ol>
    </details>
    <p class="pencil sound-line">${muteHtml()}</p>
    <p class="other-game">Also on the back bench: <a href="cricket.html">Hand Cricket</a>, <a href="dots.html">Dots and Boxes</a>, <a href="zero.html">Zero Kaata</a>, <a href="book.html">Book Cricket</a>, <a href="badshah.html">Badshah Wazir Chor Sipahi</a>, <a href="njjc.html">Naam Jagah Janwar Cheez</a>. <a class="contents" href="./">Contents</a></p>`;
}

function renderLobby() {
  const link = `${location.origin}${location.pathname}?room=${G.code}`;
  $app.innerHTML = `
    <h1 class="small">Phansi</h1>
    <h2>Your room code</h2>
    <div class="bigcode" aria-label="Room code ${esc(G.code.split("").join(" "))}">${esc(G.code)}</div>
    <p class="invite">${esc(link)}</p>
    <div class="row">
      <a class="ink wa" href="https://wa.me/?text=${encodeURIComponent(`Phansi khelega? Room ${G.code}: ${link}`)}" target="_blank" rel="noopener">Send on WhatsApp</a>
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
  const full = G.state;
  if (!full) return;
  moveSounds(full);
  const me = G.me, offline = G.mode === "guest" && (!G.conn || !G.conn.open);
  const setter = full.setter, guesser = 1 - setter;
  const viewer = G.mode === "here" ? turnOf(full) : me;
  const s = G.mode === "guest" ? full : maskFor(full, viewer); // a guest's copy is already blanked
  const mine = G.mode === "here" || turnOf(s) === me;
  const live = mine && !offline && !G.waitId && !(G.mode === "host" && G.oppLeft);
  const wrong = s.guessed.length - s.hits.length;

  const scoreRow = [0, 1].map((i) => {
    const name = esc(s.names[i]) + (G.mode !== "here" && i === me ? " (you)" : "");
    const doing = (s.phase === "set" && i === setter) || (s.phase === "guess" && i === guesser);
    return `<div class="dots-team p${i}" style="color:${PEN[i]}"><span class="name">${doing ? `<mark>${name}</mark>` : name}</span>
      <span class="score" aria-label="${s.points[i]} points">${s.points[i]}</span></div>`;
  }).join("");
  const games = s.wins[0] + s.wins[1] + s.draws ? `<p class="pencil draws">Matches: ${esc(who(s, 0))} ${s.wins[0]}, ${esc(who(s, 1))} ${s.wins[1]}${s.draws ? `, barabar ${s.draws}` : ""}</p>` : "";

  let call = "", sub = "", body = "";
  const nameOf = (i) => esc(G.mode === "here" ? s.names[i] : i === me ? "You" : s.names[i]);
  if (s.phase === "set") {
    if (mine && !offline) {
      call = G.mode === "here" ? `${esc(s.names[setter])}, write a word for ${esc(s.names[guesser])}` : `Write a word for ${esc(s.names[guesser])}`;
      sub = G.mode === "here" ? `${esc(s.names[guesser])}, look away!` : "They won't see it.";
      body = `<div class="ph-set">
        <div class="line name-line"><label for="secret">Word:</label><input type="text" id="secret" maxlength="24" value="${esc(G.draft || "")}" placeholder="e.g. Lahore" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done"></div>
        ${circlePick("hint", "Hint:", HINTS, G.hint || "Anything")}
        ${G.setErr ? `<p class="err" role="alert">${esc(G.setErr)}</p>` : ""}
        <div class="choices"><button class="ink" data-a="setword" ${G.waitId ? "disabled" : ""}>Hide it and start</button></div></div>`;
    } else {
      call = G.mode === "cpu" ? "The computer is picking a word…" : `${esc(s.names[setter])} is writing a word…`;
      sub = "No peeking over their shoulder.";
      body = `<div class="board-wrap ph-board">${gallowsSVG(0, "", false)}</div>`;
    }
  } else if (s.phase === "guess") {
    const writer = G.mode !== "here" && me === setter;
    call = `Hint: ${esc(s.hint)}`;
    sub = writer ? (G.mode === "cpu" ? "The computer is guessing…" : `${esc(s.names[guesser])} is guessing.`) + " Faint letters are still hidden from them."
      : `${nameOf(guesser)} ${G.mode !== "here" && guesser === me ? "have" : "has"} ${LIVES - wrong} wrong ${LIVES - wrong === 1 ? "guess" : "guesses"} left.`;
    body = `<div class="board-wrap ph-board">${gallowsSVG(wrong, "", s.last && !s.last.hit)}</div>
      ${wordHtml(s.word, writer ? { show: true, hits: s.hits, label: "Your word" } : {})}
      ${writer ? `<p class="ph-misses pencil">${s.guessed.length ? `Guessed: ${s.guessed.map((l) => (s.hits.includes(l) ? l : `<s>${l}</s>`)).join(" ")}` : "No guesses yet."}</p>` : padHtml(s, live)}`;
  } else {
    const r = s.result, gw = r === "saved" ? guesser : setter;
    call = r === "saved" ? `Bach gaya! ${nameOf(guesser)} found it.` : `Phansi! ${nameOf(guesser)} ${G.mode !== "here" && guesser === me ? "were" : "was"} hanged.`;
    sub = `${nameOf(gw)} ${G.mode !== "here" && gw === me ? "get" : "gets"} the point.`;
    body = `<div class="board-wrap ph-board">${gallowsSVG(wrong, r, false)}</div>
      ${wordHtml(s.word, { show: true, hits: s.hits, label: "The word was" })}
      <p class="ph-misses pencil">Hint: ${esc(s.hint)}. ${wrong} wrong.</p>
      ${s.phase === "end" ? `<div class="choices"><button class="ink" data-a="next" ${offline || G.waitId ? "disabled" : ""}>${s.round >= s.rounds ? "See who won" : `Next word (${s.round + 1} of ${s.rounds})`}</button></div>` : ""}`;
  }

  let notice = "";
  if (G.mode === "host" && G.oppLeft) notice = `<p class="notice" role="status">${esc(s.names[1])} left the game. Waiting for them to come back…</p>`;
  if (G.mode === "guest" && offline) notice = `<p class="notice" role="status">${G.reconnecting ? "Connection lost. Reconnecting…" : `Couldn't reconnect. <button class="text" data-a="retry">Try again</button>`}</p>`;

  let result = "";
  if (s.phase === "over") {
    const d = s.points[0] - s.points[1], w = d === 0 ? -1 : d > 0 ? 0 : 1;
    const won = G.mode !== "here" && w === me, lost = w >= 0 && G.mode !== "here" && !won;
    const head = w < 0 ? "Barabar! A draw." : G.mode === "here" ? `${esc(s.names[w])} wins!` : won ? "You win!" : `${esc(s.names[w])} wins`;
    const canRematch = G.mode !== "guest" || (G.conn && G.conn.open);
    result = `<div class="result"><h2 class="${lost ? "lose" : "win"}">${head}</h2>
      <p class="pencil">Words: ${esc(who(s, 0))} ${s.points[0]}, ${esc(who(s, 1))} ${s.points[1]}.</p>
      <div class="choices"><button class="ink" data-a="rematch" ${canRematch && !G.waitId ? "" : "disabled"}>${lost ? "Badla lena hai?" : "Play again"}</button>
      <button class="pen" data-a="home">Home</button></div></div>`;
  }

  const confirm = G.confirmLeave ? `<div class="confirm" role="alertdialog" aria-label="Leave the match?"><p>Leave the match?</p>
    <div class="choices"><button class="ink" data-a="home">Leave</button><button class="pen" data-a="stay">Keep playing</button></div></div>` : "";
  const canTease = G.mode === "cpu" || (online() && !offline && !G.oppLeft && G.conn && G.conn.open);
  const opp = 1 - me;
  const teases = G.mode === "here" || !canTease ? "" : G.teaseOpen
    ? `<p class="teases open">${Object.entries(PHRASES).map(([k, t]) => `<button class="tease" data-a="tease" data-v="${k}">${t}</button>`).join(" ")} <button class="text say" data-a="say">close</button></p>`
    : `<p class="teases"><button class="text say" data-a="say">Say something to ${esc(s.names[opp])}</button></p>`;
  const bubble = G.bubble ? `<p class="dots-bubble" style="color:${PEN[G.bubble.who]}" role="status">${esc(G.bubble.who === me && G.mode !== "here" ? "You" : s.names[G.bubble.who])}: “${esc(G.bubble.text)}”</p>` : "";
  const where = G.mode === "cpu" ? "vs computer" : G.mode === "here" ? "pass the phone" : `room ${esc(G.code)}`;

  $app.innerHTML = `
    <div class="gamehead"><h1 class="small">Phansi</h1><span class="pencil">${where}, word ${s.round} of ${s.rounds}</span>
      <div class="tools">${muteHtml()}<button class="leave" data-a="leave">Leave</button></div></div>
    ${confirm}
    <div class="board dots-score">${scoreRow}</div>
    ${games}
    ${notice}
    <p class="call" aria-live="polite">${call}</p>
    <p class="sub pencil" aria-live="polite">${sub}</p>
    ${body}
    ${bubble}
    ${result}
    ${teases}`;
  if (s.phase === "set" && mine && !offline) document.getElementById("secret")?.focus({ preventScroll: true });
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
  G.mode = mode; G.me = 0; G.code = ""; G.error = ""; G.played = -1; G.draft = ""; G.setErr = "";
  G.name = myName();
  const other = mode === "cpu" ? "Computer" : G.friend || "Friend";
  G.state = newState([G.name, other === G.name ? other + " 2" : other], mode === "cpu" ? (Math.random() < 0.5 ? 0 : 1) : 0, [0, 0], 0, G.size);
  G.screen = "game";
  save();
  render();
  if (mode === "cpu") cpuTurn();
}

function setWord() {
  const w = cleanWord(G.draft);
  if (letterCount(w) < 3) { G.setErr = "Write a word of at least 3 letters, using A to Z."; render(); return; }
  if (!okWord(w)) { G.setErr = "That's too easy. Use a word with different letters, up to 24 long."; render(); return; }
  G.setErr = "";
  const a = { type: "set", word: w, hint: G.hint || "Anything" };
  G.draft = "";
  act(a);
}

function guess(l) {
  const s = G.state;
  if (!s || s.phase !== "guess" || (G.mode !== "here" && turnOf(s) !== G.me)) return;
  if (s.guessed.includes(l)) return;
  act({ type: "guess", l });
}

function handle(a, el) {
  if (a !== "guess") Sound.play("click");
  switch (a) {
    case "create": readHomeInputs(); return startHost({});
    case "join": readHomeInputs(); return joinRoom(urlRoom && el.classList.contains("ink") ? urlRoom : "");
    case "here": return startLocal("here");
    case "cpu": return startLocal("cpu");
    case "setword": return setWord();
    case "guess": return guess(el.dataset.l);
    case "next": return act({ type: "next" });
    case "rematch": G.played = G.state ? G.state.seq : -1; act({ type: "rematch" }); return;
    case "leave":
      if (G.state && G.state.phase !== "over" && G.state.seq > 0) { G.confirmLeave = true; render(); $app.querySelector(".confirm .pen")?.focus(); return; }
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
$app.addEventListener("input", (e) => {
  if (e.target.id === "secret") { G.draft = e.target.value.slice(0, 24); if (G.setErr) { G.setErr = ""; } }
});
$app.addEventListener("change", (e) => {
  if (e.target.name === "hint") G.hint = e.target.value;
  else if (G.screen === "home" && e.target.name) readHomeInputs();
});
$app.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "code") handle("join", e.target);
  if (e.key === "Enter" && e.target.id === "secret") { e.preventDefault(); setWord(); }
  if (e.key === "Escape" && G.confirmLeave) { G.confirmLeave = false; render(); }
});
// Type a letter on a keyboard to guess it.
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA)$/.test(document.activeElement && document.activeElement.tagName)) return;
  if (/^[a-z]$/i.test(e.key) && G.screen === "game") guess(e.key.toUpperCase());
});

async function shareInvite(btn) {
  const link = btn.dataset.link;
  if (navigator.share) {
    try { await navigator.share({ title: "Phansi", text: `Phansi khelega? Room ${G.code}`, url: link }); return; } catch (e) { if (e && e.name === "AbortError") return; }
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
  const g = store.get("phansi-game");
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
