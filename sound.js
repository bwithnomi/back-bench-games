// Sound effects, made in the browser with Web Audio (no files to download).
// Browsers only allow audio after the first tap or key press, so the context starts then.
const Sound = (() => {
  let ctx = null, master = null, noiseBuf = null;
  let muted = false;
  try { muted = localStorage.getItem("hc-mute") === "1"; } catch {}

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
    } catch { ctx = null; }
  }
  ["pointerdown", "keydown", "touchstart"].forEach((e) => addEventListener(e, init, { capture: true, passive: true }));

  const ready = () => ctx && !muted && ctx.state === "running";

  // A tone that glides from f0 to f1 with a quick attack and decay.
  function tone({ f0, f1 = f0, type = "sine", at = 0, dur = 0.15, vol = 0.5 }) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  // Filtered noise: crowd, rattle, swish.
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

  const fx = {
    // Your hand comes down.
    throw() { tone({ f0: 160, f1: 70, dur: 0.12, vol: 0.6 }); noise({ dur: 0.05, vol: 0.12, freq: 1800, q: 0.7 }); },
    // Both hands open.
    reveal() { tone({ f0: 520, f1: 880, type: "triangle", dur: 0.09, vol: 0.35 }); },
    // Bat on ball: a woody knock, higher for more runs.
    runs(n) {
      tone({ f0: 300 + n * 60, f1: 180, type: "triangle", dur: 0.1, vol: 0.45 });
      noise({ dur: 0.04, vol: 0.2, freq: 2500, q: 2 });
    },
    // Four or six: crack of the bat, then the crowd.
    boundary(six) {
      fx.runs(6);
      noise({ at: 0.05, dur: six ? 1.6 : 1.1, vol: six ? 0.32 : 0.24, freq: 1400, q: 0.6, attack: 0.25 });
      noise({ at: 0.1, dur: six ? 1.4 : 0.9, vol: 0.12, freq: 3200, q: 1.5, attack: 0.3 });
      const notes = six ? [523, 659, 784, 1047] : [523, 659, 784];
      notes.forEach((f, i) => tone({ f0: f, type: "square", at: 0.12 + i * 0.09, dur: 0.12, vol: 0.08 }));
    },
    // Out: stumps rattle, then a falling note.
    out() {
      [0, 0.05, 0.11, 0.16].forEach((at, i) => noise({ at, dur: 0.07, vol: 0.35 - i * 0.06, type: "highpass", freq: 2500 + i * 400 }));
      tone({ f0: 180, f1: 110, type: "square", at: 0.02, dur: 0.12, vol: 0.15 });
      tone({ f0: 392, f1: 196, type: "triangle", at: 0.25, dur: 0.5, vol: 0.3 });
    },
    // Toss result.
    toss() { tone({ f0: 660, type: "triangle", dur: 0.08, vol: 0.3 }); tone({ f0: 990, type: "triangle", at: 0.08, dur: 0.12, vol: 0.3 }); },
    // Innings over: two-note bell.
    innings() { tone({ f0: 784, type: "sine", at: 0.35, dur: 0.4, vol: 0.3 }); tone({ f0: 523, type: "sine", at: 0.6, dur: 0.6, vol: 0.3 }); },
    win() {
      [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone({ f0: f, type: "square", at: 0.3 + i * 0.11, dur: i === 5 ? 0.5 : 0.13, vol: 0.12 }));
      noise({ at: 0.3, dur: 1.8, vol: 0.2, freq: 1400, q: 0.6, attack: 0.3 });
    },
    lose() { [392, 349, 311, 262].forEach((f, i) => tone({ f0: f, type: "triangle", at: 0.3 + i * 0.22, dur: 0.3, vol: 0.28 })); },
    tie() { [523, 523, 659].forEach((f, i) => tone({ f0: f, type: "triangle", at: 0.3 + i * 0.16, dur: 0.18, vol: 0.25 })); },
    click() { tone({ f0: 900, f1: 700, type: "triangle", dur: 0.04, vol: 0.18 }); },
  };

  return {
    play(name, ...args) {
      if (!ready() || !fx[name]) return;
      try { fx[name](...args); } catch {}
    },
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      try { localStorage.setItem("hc-mute", muted ? "1" : "0"); } catch {}
      init();
      if (!muted) setTimeout(() => this.play("click"), 30);
      return muted;
    },
  };
})();
