// Sound effects, made in the browser (no files to download).
// Two styles: "desi" (dhol, whistles, crowd and a recorded voice shouting Chhakka! Chauka! Gaya!) and "classic".
// Both use the recorded voice for milestones (Anda! Fifty!) and for the teases players send.
// Browsers only allow audio after the first tap or key press, so everything starts then.
const Sound = (() => {
  const MODES = ["desi", "off"]; // "classic" from older versions plays as desi
  let mode = "desi";
  try {
    const m = localStorage.getItem("hc-sound");
    if (MODES.includes(m)) mode = m;
    else if (m === "classic") mode = "desi";
    else if (localStorage.getItem("hc-mute") === "1") mode = "off"; // older setting
  } catch {}

  let ctx = null, master = null, noiseBuf = null;

  function init() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      loadClips();
    } catch { ctx = null; }
  }
  ["pointerdown", "keydown", "touchstart"].forEach((e) => addEventListener(e, init, { capture: true, passive: true }));

  // ---------- building blocks ----------

  function tone({ f0, f1 = f0, type = "sine", at = 0, dur = 0.15, vol = 0.5, vib = 0, vibRate = 6, lp = 0 }) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    if (vib) {
      const l = ctx.createOscillator(), lg = ctx.createGain();
      l.frequency.value = vibRate; lg.gain.value = vib;
      l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur + 0.02);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o.connect(g);
    if (lp) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = lp; node = node.connect(f); }
    node.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  function noise({ at = 0, dur = 0.3, vol = 0.3, type = "bandpass", freq = 1000, q = 1, attack = 0.01 }) {
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  }

  const crowd = (at, dur, vol) => {
    noise({ at, dur, vol, freq: 1300, q: 0.6, attack: 0.25 });
    noise({ at: at + 0.05, dur: dur * 0.9, vol: vol * 0.45, freq: 3000, q: 1.5, attack: 0.3 });
  };

  // ---------- desi kit ----------

  // Dhol: "dha" is the deep side, "ta" the sharp stick side.
  const dha = (at = 0, vol = 0.7) => { tone({ f0: 120, f1: 52, at, dur: 0.32, vol }); noise({ at, dur: 0.08, vol: vol * 0.3, type: "lowpass", freq: 400 }); };
  const ta = (at = 0, vol = 0.5) => { noise({ at, dur: 0.07, vol, freq: 2000, q: 2.5 }); tone({ f0: 420, f1: 300, type: "triangle", at, dur: 0.05, vol: vol * 0.4 }); };
  // Bhangra chaal: dha . ta dha . ta dha ta
  function chaal(at = 0, bars = 1, step = 0.14) {
    const pat = ["D", "", "t", "D", "", "t", "D", "t"];
    for (let b = 0; b < bars; b++) pat.forEach((p, i) => {
      const when = at + (b * 8 + i) * step;
      if (p === "D") dha(when); else if (p === "t") ta(when);
    });
  }
  // Seeti: a two-finger whistle from the stands.
  const seeti = (at = 0, dur = 0.35) => tone({ f0: 2300, f1: 2700, at, dur, vol: 0.13, vib: 120, vibRate: 28 });
  // Pipni: the cheap plastic trumpet.
  const pipni = (at = 0, dur = 0.55) => tone({ f0: 470, f1: 490, type: "sawtooth", at, dur, vol: 0.18, vib: 8, vibRate: 7, lp: 1600 });

  // ---------- voice ----------
  // Recorded shouts (the browser's own speech is silent or missing on many devices).
  const CLIPS = {
    six: ["six1", "six2"], four: ["four1"], out: ["out1", "out2", "out3"],
    win: ["win1", "win2"], lose: ["lose1"], tie: ["tie1"],
    hattrick: ["hattrick1"], duck: ["anda1"], century: ["century1"], fifty: ["fifty1"], lastball: ["lastball1"],
    calledit: ["t_bolatha"],
    t_oye: ["tease0"], t_aaja: ["tease1"], t_bachgaya: ["tease2"], t_kyabaat: ["tease3"], t_hehe: ["tease4"],
  };
  // Newer teases and bluffs: sounds/t_<name>.m4a
  ["nikal", "pavilion", "tata", "tukka", "dikha", "bachke", "darr", "daal", "bas", "practice", "badla", "agli", "jaldi",
   "bluff0", "bluff1", "bluff2", "bluff3", "bluff4", "bluff5", "bluff6"].forEach((k) => { CLIPS["t_" + k] = ["t_" + k]; });
  const clipBuf = {};
  let clipsLoading = false;
  function loadClips() {
    if (clipsLoading || !ctx) return;
    clipsLoading = true;
    // Four at a time, match shouts first, so a phone isn't flooded with downloads.
    const queue = [...new Set(Object.values(CLIPS).flat())];
    const next = () => {
      const name = queue.shift();
      if (!name) return;
      fetch(`sounds/${name}.m4a`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
        .then((b) => new Promise((ok, bad) => ctx.decodeAudioData(b, ok, bad)))
        .then((buf) => { clipBuf[name] = buf; })
        .catch(() => {})
        .finally(next);
    };
    for (let k = 0; k < 4; k++) next();
  }
  let voiceSrc = null;
  function shout(what, delay = 0) {
    const names = CLIPS[what].filter((n) => clipBuf[n]);
    if (!names.length) return;
    const buf = clipBuf[names[Math.floor(Math.random() * names.length)]];
    try { voiceSrc && voiceSrc.stop(); } catch {} // never let shouts pile up
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf;
    src.playbackRate.value = what === "lose" || what.startsWith("t_") ? 1 : 1.08; // a little more excited
    g.gain.value = 1.6;
    src.connect(g).connect(master);
    src.start(ctx.currentTime + delay);
    voiceSrc = src;
  }

  // The school bell: a hammer rattling on a metal gong.
  function bell(at = 0, dur = 1.3) {
    for (let t = 0; t < dur; t += 0.045) {
      tone({ f0: 2350, f1: 2300, type: "triangle", at: at + t, dur: 0.06, vol: 0.09 });
      tone({ f0: 3480, f1: 3400, at: at + t, dur: 0.04, vol: 0.035 });
    }
    tone({ f0: 2350, f1: 2200, type: "triangle", at: at + dur, dur: 0.6, vol: 0.08 });
  }

  // ---------- the two styles ----------

  const classic = {
    throw() { tone({ f0: 160, f1: 70, dur: 0.12, vol: 0.6 }); noise({ dur: 0.05, vol: 0.12, freq: 1800, q: 0.7 }); },
    runs(n) {
      tone({ f0: 300 + n * 60, f1: 180, type: "triangle", dur: 0.1, vol: 0.45 });
      noise({ dur: 0.04, vol: 0.2, freq: 2500, q: 2 });
    },
    boundary(six) {
      classic.runs(6);
      crowd(0.05, six ? 1.6 : 1.1, six ? 0.32 : 0.24);
      const notes = six ? [523, 659, 784, 1047] : [523, 659, 784];
      notes.forEach((f, i) => tone({ f0: f, type: "square", at: 0.12 + i * 0.09, dur: 0.12, vol: 0.08 }));
    },
    out() {
      [0, 0.05, 0.11, 0.16].forEach((at, i) => noise({ at, dur: 0.07, vol: 0.35 - i * 0.06, type: "highpass", freq: 2500 + i * 400 }));
      tone({ f0: 180, f1: 110, type: "square", at: 0.02, dur: 0.12, vol: 0.15 });
      tone({ f0: 392, f1: 196, type: "triangle", at: 0.25, dur: 0.5, vol: 0.3 });
    },
    toss() { tone({ f0: 660, type: "triangle", dur: 0.08, vol: 0.3 }); tone({ f0: 990, type: "triangle", at: 0.08, dur: 0.12, vol: 0.3 }); },
    innings() { bell(0.5); },
    win(d = 0.25) {
      [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone({ f0: f, type: "square", at: d + 0.05 + i * 0.11, dur: i === 5 ? 0.5 : 0.13, vol: 0.12 }));
      crowd(d + 0.05, 1.8, 0.2);
    },
    lose(d = 0.25) { [392, 349, 311, 262].forEach((f, i) => tone({ f0: f, type: "triangle", at: d + 0.05 + i * 0.22, dur: 0.3, vol: 0.28 })); },
    tie(d = 0.25) { [523, 523, 659].forEach((f, i) => tone({ f0: f, type: "triangle", at: d + 0.05 + i * 0.16, dur: 0.18, vol: 0.25 })); },
    click() { tone({ f0: 900, f1: 700, type: "triangle", dur: 0.04, vol: 0.18 }); },
    // "Ek, do, teen": two light taps, then a firmer one.
    tick(step) { tone({ f0: step < 2 ? 520 : 780, f1: step < 2 ? 400 : 600, type: "triangle", dur: 0.06, vol: step < 2 ? 0.2 : 0.3 }); },
    milestone(kind, d = 0.2) {
      const notes = kind === "duck" ? [392, 330, 262] : [659, 784, 1047, 1319];
      notes.forEach((f, i) => tone({ f0: f, type: "triangle", at: d + i * 0.1, dur: 0.14, vol: 0.2 }));
      shout(kind, d);
    },
    tease(k) { tone({ f0: 700, f1: 1100, type: "triangle", dur: 0.08, vol: 0.15 }); shout("t_" + k, 0.05); },
    // A crumpled paper ball: a soft whoosh, then a papery thup.
    paper(away) {
      noise({ at: 0, dur: 0.35, vol: 0.1, type: "bandpass", freq: away ? 1800 : 1200, q: 0.7, attack: 0.15 });
      if (!away) { noise({ at: 0.55, dur: 0.06, vol: 0.4, type: "lowpass", freq: 900 }); noise({ at: 0.78, dur: 0.04, vol: 0.18, type: "lowpass", freq: 900 }); }
    },
    nudge() { [0, 0.12].forEach((at) => tone({ f0: 180, f1: 160, type: "sawtooth", at, dur: 0.09, vol: 0.18, lp: 900 })); shout("t_jaldi", 0.2); },
    // Dots and boxes: a pen stroke across the page, and a box closed.
    flip() { for (let i = 0; i < 7; i++) noise({ at: i * 0.075, dur: 0.06, vol: 0.16 - i * 0.012, type: "bandpass", freq: 2200 + (i % 3) * 600, q: 0.8, attack: 0.008 }); },
    line() { noise({ dur: 0.11, vol: 0.2, type: "bandpass", freq: 3200, q: 0.9, attack: 0.02 }); noise({ at: 0.02, dur: 0.07, vol: 0.08, type: "highpass", freq: 6000 }); },
    box(n) { classic.line(); [660, 880, 1100].slice(0, Math.min(3, n + 1)).forEach((f, i) => tone({ f0: f, type: "triangle", at: 0.08 + i * 0.08, dur: 0.12, vol: 0.22 })); },
  };

  const desi = {
    throw: classic.throw,
    click: classic.click,
    // Runs: a dhol hit, bigger for more runs.
    runs(n) { if (n >= 3) { dha(0); ta(0.14); } else if (n === 2) { ta(0); ta(0.12); } else ta(0); },
    boundary(six) {
      shout(six ? "six" : "four");
      if (six) { chaal(0.05, 1, 0.11); pipni(0.2); pipni(0.85, 0.4); } else { dha(0); ta(0.12); dha(0.24); ta(0.36); }
      seeti(0.4); if (six) seeti(0.95);
      crowd(0.05, six ? 1.9 : 1.2, six ? 0.3 : 0.22);
    },
    out() {
      [0, 0.05, 0.11, 0.16].forEach((at, i) => noise({ at, dur: 0.07, vol: 0.35 - i * 0.06, type: "highpass", freq: 2500 + i * 400 }));
      shout("out", 0.12);
      noise({ at: 0.15, dur: 1.1, vol: 0.18, freq: 600, q: 0.8, attack: 0.3 }); // crowd "ohhh"
    },
    toss() { dha(0); ta(0.13); },
    innings() { bell(0.6); chaal(2.1, 1, 0.13); },
    win(d = 0.25) {
      shout("win", d);
      chaal(d - 0.05, 3, 0.13);
      crowd(d - 0.05, 2.6, 0.24);
      seeti(d + 0.35); seeti(d + 1.05); pipni(d + 0.75); pipni(d + 1.65, 0.5);
    },
    lose(d = 0.25) { shout("lose", d); dha(d - 0.05, 0.5); dha(d + 0.5, 0.4); },
    tie(d = 0.25) { shout("tie", d); dha(d - 0.05); ta(d + 0.09); dha(d + 0.23); },
    tick(step) { if (step < 2) ta(0, 0.35); else dha(0, 0.55); },
    milestone(kind, d = 0.2) {
      shout(kind, d);
      if (kind === "fifty" || kind === "century") { chaal(d + 0.1, kind === "century" ? 2 : 1, 0.12); seeti(d + 0.5); crowd(d, 1.6, 0.22); }
      else if (kind === "hattrick") { crowd(d, 1.8, 0.26); seeti(d + 0.3); seeti(d + 0.8); }
      else if (kind === "duck") { pipni(d + 0.55, 0.25); pipni(d + 0.85, 0.5); } // a sad little trumpet
    },
    tease(k) { shout("t_" + k, 0); },
    paper: (away) => classic.paper(away),
    nudge() { dha(0, 0.5); dha(0.12, 0.5); shout("t_jaldi", 0.15); },
    flip: () => classic.flip(),
    line: () => classic.line(),
    box(n) { classic.line(); if (n >= 2) { dha(0.05); ta(0.17); dha(0.29); seeti(0.4); crowd(0.1, 1.1, 0.2); } else { ta(0.06); dha(0.18); } },
  };

  return {
    hush: false, // the teacher page keeps the game quiet
    play(name, ...args) {
      if (this.hush || mode === "off" || !ctx || ctx.state !== "running") return;
      const kit = mode === "desi" ? desi : classic;
      if (!kit[name]) return;
      try { kit[name](...args); } catch {}
    },
    get mode() { return mode; },
    get muted() { return mode === "off"; },
    // Desi ⇄ Off
    cycle() {
      mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
      try { localStorage.setItem("hc-sound", mode); localStorage.removeItem("hc-mute"); } catch {}
      init();
      if (mode !== "off") setTimeout(() => this.play(mode === "desi" ? "toss" : "click"), 30);
      return mode;
    },
  };
})();
