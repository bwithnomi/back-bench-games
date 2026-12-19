// Hand Cricket — play vs computer, or online with a friend (peer-to-peer via PeerJS).
// Rules: both players throw 1–6 at the same time. Same number = batter OUT.
// Different = batter scores the number they threw. 👍 thumb = 6, like in school.

const HAND = { 1: "☝️", 2: "✌️", 3: "🤟", 4: "🖖", 5: "🖐️", 6: "👍" };
const FIST = "✊";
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
  const s = structuredClone(state);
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
  pending: null,        // guest's own pick while waiting for host's reply
  error: "",
  seenSeq: -1,
  cpuBusy: false,
  oppLeft: false,
  wickets: 3,
};

const $app = document.getElementById("app");
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const savedName = () => localStorage.getItem("hc-name") || "";
const urlRoom = new URLSearchParams(location.search).get("room") || "";

function myName() {
  const el = document.getElementById("name");
  const n = ((el && el.value) || savedName()).trim().slice(0, 16) || "Player";
  try { localStorage.setItem("hc-name", n); } catch {}
  return n;
}
function wicketsChoice() { return G.wickets; }

function act(a) {
  if (G.mode === "guest") {
    if (!G.conn || !G.conn.open) return;
    if (a.type === "pick") G.pending = a.n;
    G.conn.send({ type: "action", a });
    render();
  } else {
    hostApply(G.me, a);
  }
}

function hostApply(p, a) {
  const next = apply(G.state, p, a);
  if (!next) return;
  G.state = next;
  broadcast();
  render();
  if (G.mode === "cpu") cpuTurn();
}

function broadcast() {
  if (G.mode === "host" && G.conn && G.conn.open) G.conn.send({ type: "state", s: sanitize(G.state) });
}

// ---------------- Computer opponent ----------------

function cpuTurn() {
  const s = G.state, c = 1;
  if (G.cpuBusy) return;
  const later = (ms, a) => { G.cpuBusy = true; setTimeout(() => { G.cpuBusy = false; hostApply(c, a); }, ms); };
  if (s.phase === "toss-call" && s.caller === c) later(700, { type: "call", choice: Math.random() < 0.5 ? "odd" : "even" });
  else if ((s.phase === "toss-throw" || s.phase === "play") && s.picks[0] != null && s.picks[c] == null)
    later(650, { type: "pick", n: 1 + Math.floor(Math.random() * 6) });
  else if (s.phase === "toss-choice" && s.tossWinner === c) later(900, { type: "choose", bat: Math.random() < 0.5 });
}

function startCpu() {
  G.mode = "cpu"; G.me = 0;
  G.state = newState([myName(), "Computer"], wicketsChoice(), 0);
  G.screen = "game"; G.seenSeq = -1;
  render();
}

// ---------------- Online (PeerJS, free public broker, no server of our own) ----------------

function genCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = ""; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}

function noPeerLib() {
  if (typeof Peer === "undefined") { G.error = "Couldn't load the online library. Check your internet and refresh."; render(); return true; }
  return false;
}

function createRoom(attempt = 0) {
  if (noPeerLib()) return;
  cleanupPeer();
  const name = myName(), wickets = wicketsChoice();
  G.code = genCode(); G.error = ""; G.screen = "lobby"; G.mode = "host"; G.me = 0; G.oppLeft = false;
  render();
  const peer = new Peer(PEER_PREFIX + G.code);
  G.peer = peer;
  peer.on("error", (e) => {
    if (e.type === "unavailable-id" && attempt < 3) return createRoom(attempt + 1);
    G.error = "Online error: " + (e.type || e.message); render();
  });
  peer.on("connection", (conn) => {
    if (G.conn && G.conn.open) { conn.on("open", () => conn.close()); return; }
    G.conn = conn;
    conn.on("data", (d) => {
      if (!d || typeof d !== "object") return;
      if (d.type === "hello") {
        const guest = String(d.name || "Friend").slice(0, 16);
        if (!G.state) G.state = newState([name, guest], wickets, 1); // friend calls the toss
        else G.state.names[1] = guest;
        G.screen = "game"; G.oppLeft = false; G.seenSeq = -1;
        broadcast(); render();
      } else if (d.type === "action" && d.a) {
        hostApply(1, d.a);
      }
    });
    conn.on("close", () => { G.oppLeft = true; G.conn = null; render(); });
  });
}

function joinRoom() {
  if (noPeerLib()) return;
  const el = document.getElementById("code");
  const code = (el ? el.value : "").trim().toUpperCase();
  if (code.length !== 4) { G.error = "Enter the 4-letter room code."; render(); return; }
  cleanupPeer();
  const name = myName();
  G.mode = "guest"; G.me = 1; G.code = code; G.error = ""; G.screen = "joining"; G.oppLeft = false;
  render();
  const peer = new Peer();
  G.peer = peer;
  peer.on("error", (e) => {
    G.error = e.type === "peer-unavailable" ? `Room ${code} not found. Check the code — your friend must keep their page open.` : "Online error: " + (e.type || e.message);
    G.screen = "home"; render();
  });
  peer.on("open", () => {
    const conn = peer.connect(PEER_PREFIX + code, { reliable: true });
    G.conn = conn;
    conn.on("open", () => conn.send({ type: "hello", name }));
    conn.on("data", (d) => {
      if (d && d.type === "state") { G.state = d.s; G.pending = null; G.screen = "game"; render(); }
    });
    conn.on("close", () => { G.oppLeft = true; render(); });
  });
}

function cleanupPeer() {
  try { G.conn && G.conn.close(); } catch {}
  try { G.peer && G.peer.destroy(); } catch {}
  G.conn = null; G.peer = null; G.state = null; G.pending = null;
}

function goHome() {
  cleanupPeer();
  G.screen = "home"; G.mode = null; G.error = "";
  history.replaceState(null, "", location.pathname);
  render();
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
      <p class="pencil">Connecting to your friend…</p>
      <button class="text" data-a="home">Cancel</button>`;
    return;
  }
  renderGame();
}

function renderHome() {
  $app.innerHTML = `
    <h1>Hand Cricket</h1>
    <p class="lede">Throw a number from 1 to 6. If the bowler throws the same one, you're out.</p>
    ${G.error ? `<p class="err">${esc(G.error)}</p>` : ""}

    <div class="line"><label for="name">Name:</label><input type="text" id="name" maxlength="16" value="${esc(savedName())}" placeholder="write your name" autocomplete="nickname"></div>
    <fieldset class="circle-pick"><legend>Wickets:</legend>
      <div class="opts">${WICKET_OPTIONS.map((n) => `<label><input type="radio" name="wk" value="${n}" ${G.wickets === n ? "checked" : ""}><span>${n}</span></label>`).join("")}</div>
    </fieldset>

    <h2>Play a friend</h2>
    <p>Start a room and send your friend the link.</p>
    <button class="ink" data-a="create">Start a room</button>
    <div class="join">
      <label for="code">Got a code?</label>
      <input type="text" id="code" maxlength="4" placeholder="ABCD" value="${esc(urlRoom.toUpperCase())}" autocomplete="off" autocapitalize="characters">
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
    <p class="pencil">Tip: press 1 to 6 on your keyboard to throw.</p>`;
}

function renderLobby() {
  const link = `${location.origin}${location.pathname}?room=${G.code}`;
  $app.innerHTML = `
    <h1 class="small">Hand Cricket</h1>
    <h2>Send this code to your friend</h2>
    <div class="bigcode" aria-label="Room code ${esc(G.code.split("").join(" "))}">${esc(G.code)}</div>
    <p class="invite">${esc(link)}</p>
    <button class="ink" data-a="copy" data-link="${esc(link)}">Copy invite link</button>
    <p class="${G.error ? "err" : "pencil"}">${G.error ? esc(G.error) : "Waiting for your friend to join. Keep this page open."}</p>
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
  const myPicked = G.mode === "guest" ? (!!s.picks[me] || G.pending != null) : s.picks[me] != null;
  const oppPicked = !!s.picks[opp];
  const throwing = s.phase === "toss-throw" || s.phase === "play";
  const fresh = s.seq !== G.seenSeq;
  G.seenSeq = s.seq;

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
  let prompt = "", controls = "";

  if (G.oppLeft && G.mode !== "cpu") {
    controls += `<p class="notice">${G.mode === "host" ? "Your friend left. They can rejoin with the same code." : "Lost the connection to your friend."}</p>`;
  }

  if (s.phase === "toss-call") {
    if (s.caller === me) {
      prompt = "Call the toss.";
      controls += `<div class="choices"><button class="ink" data-a="call" data-v="odd">Odd</button><button class="ink" data-a="call" data-v="even">Even</button></div>`;
    } else prompt = `${esc(s.names[opp])} is calling odd or even…`;
  } else if (throwing) {
    if (s.phase === "toss-throw") {
      prompt = `${s.caller === me ? "You" : esc(s.names[opp])} called ${s.call}. Throw for the toss.`;
    } else {
      prompt = s.batting === me ? "You're batting. Throw your shot." : "You're bowling. Guess their number.";
    }
    if (myPicked) prompt = `Waiting for ${esc(s.names[opp])} to throw…`;
    controls += `<div class="picks" role="group" aria-label="Throw a number">${[1, 2, 3, 4, 5, 6].map((n) =>
      `<button class="finger" data-a="pick" data-v="${n}" ${myPicked ? "disabled" : ""} aria-label="Throw ${n}">${n}${n === 6 ? "<small aria-hidden=\"true\">👍</small>" : ""}</button>`).join("")}</div>`;
  } else if (s.phase === "toss-choice") {
    if (s.tossWinner === me) {
      prompt = "Bat or bowl first?";
      controls += `<div class="choices"><button class="ink" data-a="choose" data-v="bat">Bat first</button><button class="pen" data-a="choose" data-v="bowl">Bowl first</button></div>`;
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
      <button class="ink" data-a="rematch" ${G.oppLeft ? "disabled" : ""}>Play again</button></div>`;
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
      <button class="text" data-a="home">Leave</button>
    </div>
    <div class="board">${teamHtml(s, me)}${teamHtml(s, opp)}</div>
    ${chase}
    ${arena}
    <p class="call ${call.cls}">${call.text}</p>
    <p class="prompt">${prompt}</p>
    ${controls}
    ${sheetHtml(s)}`;
}

// ---------------- Events ----------------

$app.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-a]");
  if (!b || b.disabled) return;
  const a = b.dataset.a, v = b.dataset.v;
  switch (a) {
    case "cpu": return startCpu();
    case "create": return createRoom();
    case "join": return joinRoom();
    case "home": return goHome();
    case "copy":
      navigator.clipboard?.writeText(b.dataset.link).then(() => { b.textContent = "Copied! ✔"; }, () => {});
      return;
    case "call": return act({ type: "call", choice: v });
    case "pick": return act({ type: "pick", n: parseInt(v, 10) });
    case "choose": return act({ type: "choose", bat: v === "bat" });
    case "rematch": return act({ type: "rematch" });
  }
});

$app.addEventListener("change", (e) => {
  if (e.target.name === "wk") G.wickets = parseInt(e.target.value, 10);
});

$app.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "code") joinRoom();
});

document.addEventListener("keydown", (e) => {
  if (G.screen !== "game" || e.target.tagName === "INPUT") return;
  if (/^[1-6]$/.test(e.key)) {
    const btn = $app.querySelector(`button[data-a="pick"][data-v="${e.key}"]`);
    if (btn && !btn.disabled) btn.click();
  }
});

render();
