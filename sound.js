// Sound effects, made in the browser (no files to download).
// Two styles: "desi" (dhol, whistles, crowd and a voice shouting Chhakka! Chauka! Gaya!) and "classic".
// Browsers only allow audio after the first tap or key press, so everything starts then.
const Sound = (() => {
  const MODES = ["desi", "classic", "off"];
  let mode = "desi";
  try {
    const m = localStorage.getItem("hc-sound");
    if (MODES.includes(m)) mode = m;
    else if (localStorage.getItem("hc-mute") === "1") mode = "off"; // older setting
  } catch {}

  let ctx = null, master = null, noiseBuf = null, unlockedSpeech = false;

  function init() {
    if (!unlockedSpeech && window.speechSynthesis) {
      // iPhones only allow speech that starts from a tap: say nothing once to unlock it.
      try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); } catch {}
      unlockedSpeech = true;
    }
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

  const LINES = {
    six:  { ur: ["چھکا!", "چھکا! شاباش!"], hi: ["छक्का!", "छक्का! शाबाश!"], en: ["Chhakka!", "Chhakka! Shabaash!"] },
    four: { ur: ["چوکا!"], hi: ["चौका!"], en: ["Chauka!"] },
    out:  { ur: ["گیا!", "آؤٹ!", "گیا گیا!"], hi: ["गया!", "आउट!", "गया गया!"], en: ["Gaya!", "Out!", "Gaya gaya!"] },
    win:  { ur: ["جیت گئے!", "شاباش! جیت گئے!"], hi: ["जीत गए!", "शाबाश! जीत गए!"], en: ["Jeet gaye!", "Shabaash! Jeet gaye!"] },
    lose: { ur: ["کوئی بات نہیں!"], hi: ["कोई बात नहीं!"], en: ["Koi baat nahin!"] },
    tie:  { ur: ["برابر!"], hi: ["बराबर!"], en: ["Baraabar!"] },
  };
  let voiceCache = null;
  function pickVoice() {
    if (!window.speechSynthesis) return null;
    if (voiceCache) return voiceCache;
    const vs = speechSynthesis.getVoices() || [];
    const find = (re) => vs.find((v) => re.test(v.lang.replace("_", "-")));
    const v = find(/^ur/i) ? { v: find(/^ur/i), lang: "ur" }
      : find(/^hi/i) ? { v: find(/^hi/i), lang: "hi" }
      : find(/^en-IN/i) ? { v: find(/^en-IN/i), lang: "en" }
      : find(/^en-PK/i) ? { v: find(/^en-PK/i), lang: "en" }
      : vs.length ? { v: null, lang: "en" } : null;
    if (vs.length) voiceCache = v;
    return v;
  }
  if (window.speechSynthesis) speechSynthesis.addEventListener?.("voiceschanged", () => { voiceCache = null; });

  function shout(what, delay = 0) {
    const pick = pickVoice();
    if (!pick) return;
    const opts = LINES[what][pick.lang];
    // Some voices read punctuation aloud ("exclamation point"), so speak the words only.
    const text = opts[Math.floor(Math.random() * opts.length)].replace(/[!?.,،۔]/g, " ").replace(/\s+/g, " ").trim();
    setTimeout(() => {
      if (mode !== "desi") return;
      try {
        speechSynthesis.cancel(); // never let shouts pile up
        const u = new SpeechSynthesisUtterance(text);
        if (pick.v) { u.voice = pick.v; u.lang = pick.v.lang; } else u.lang = "en-IN";
        u.rate = what === "lose" ? 1 : 1.1;
        u.pitch = what === "lose" ? 0.9 : 1.25;
        u.volume = 1;
        speechSynthesis.speak(u);
      } catch {}
    }, delay * 1000);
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
    innings() { tone({ f0: 784, at: 0.35, dur: 0.4, vol: 0.3 }); tone({ f0: 523, at: 0.6, dur: 0.6, vol: 0.3 }); },
    win() {
      [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone({ f0: f, type: "square", at: 0.3 + i * 0.11, dur: i === 5 ? 0.5 : 0.13, vol: 0.12 }));
      crowd(0.3, 1.8, 0.2);
    },
    lose() { [392, 349, 311, 262].forEach((f, i) => tone({ f0: f, type: "triangle", at: 0.3 + i * 0.22, dur: 0.3, vol: 0.28 })); },
    tie() { [523, 523, 659].forEach((f, i) => tone({ f0: f, type: "triangle", at: 0.3 + i * 0.16, dur: 0.18, vol: 0.25 })); },
    click() { tone({ f0: 900, f1: 700, type: "triangle", dur: 0.04, vol: 0.18 }); },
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
    innings() { chaal(0.3, 1, 0.13); },
    win() {
      shout("win", 0.25);
      chaal(0.2, 3, 0.13);
      crowd(0.2, 2.6, 0.24);
      seeti(0.6); seeti(1.3); pipni(1.0); pipni(1.9, 0.5);
    },
    lose() { shout("lose", 0.25); dha(0.2, 0.5); dha(0.75, 0.4); },
    tie() { shout("tie", 0.25); dha(0.2); ta(0.34); dha(0.48); },
  };

  return {
    play(name, ...args) {
      if (mode === "off" || !ctx || ctx.state !== "running") return;
      const kit = mode === "desi" ? desi : classic;
      if (!kit[name]) return;
      try { kit[name](...args); } catch {}
    },
    get mode() { return mode; },
    get muted() { return mode === "off"; },
    // Desi → Classic → Off → Desi
    cycle() {
      mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
      try { localStorage.setItem("hc-sound", mode); localStorage.removeItem("hc-mute"); } catch {}
      try { window.speechSynthesis && speechSynthesis.cancel(); } catch {}
      init();
      if (mode !== "off") setTimeout(() => this.play(mode === "desi" ? "toss" : "click"), 30);
      return mode;
    },
  };
})();
