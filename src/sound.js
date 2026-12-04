// Sound effects, synthesized on the fly with Web Audio: no files to load.
// Browsers only allow audio after a click or key press, so call unlock() from one.

let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem('prims-isles.muted') === '1'; } catch (e) { /* private mode */ }

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    // A gentle compressor keeps stacked sounds from clipping.
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; ++i) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  loadQuack();
}

export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem('prims-isles.muted', m ? '1' : '0'); } catch (e) { /* private mode */ }
  if (master) master.gain.setTargetAtTime(m ? 0 : 0.5, ctx.currentTime, 0.02);
}

// A note: frequency glides from f0 to f1 over dur seconds, with a quick attack and decay.
function tone({ f0, f1 = f0, dur = 0.15, type = 'sine', vol = 0.3, at = 0, attack = 0.005 }) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

// Filtered noise: splashes, cracks, whooshes, footsteps.
function noise({ dur = 0.2, vol = 0.3, type = 'bandpass', f0 = 1000, f1 = f0, q = 1, at = 0 }) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + at, src = ctx.createBufferSource(), filt = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf;
  filt.type = type;
  filt.Q.value = q;
  filt.frequency.setValueAtTime(f0, t);
  filt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filt).connect(g).connect(master);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

// A duck's quack: a raspy buzz (a square wave with a fast wobble in its loudness) through
// two nasal formants, falling in pitch. Used until a recording is found (see loadQuack).
function quackNote({ at = 0, dur = 0.16, f0 = 520, f1 = 360, vol = 0.22 }) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain(), out = ctx.createGain();
  o.type = 'square';
  o.frequency.setValueAtTime(f0 * 0.55, t);
  o.frequency.exponentialRampToValueAtTime(f1 * 0.55, t + dur);
  // The rasp: loudness wobbling ~45 times a second.
  const lfo = ctx.createOscillator(), depth = ctx.createGain();
  lfo.frequency.value = 45; depth.gain.value = 0.45;
  lfo.connect(depth).connect(g.gain);
  g.gain.value = 0.55;
  o.connect(g);
  for (const [f, q, v] of [[1150, 4, 1], [2500, 6, 0.55]]) {  // the "aa" of "quaack"
    const bp = ctx.createBiquadFilter(), lv = ctx.createGain();
    bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f * 1.1, t);
    bp.frequency.exponentialRampToValueAtTime(f * 0.85, t + dur);
    lv.gain.value = v;
    g.connect(bp).connect(lv).connect(out);
  }
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(vol * 2.2, t + 0.012);
  out.gain.setValueAtTime(vol * 2.2, t + dur * 0.55);
  out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  out.connect(master);
  for (const n of [o, lfo]) { n.start(t); n.stop(t + dur + 0.02); }
}

// A recorded quack, if there is one at assets/quack.mp3: it's used instead of the synth.
let quackBuf = null, quackTried = false;
function loadQuack() {
  if (quackTried) return;
  quackTried = true;
  fetch('assets/quack.mp3').then((r) => (r.ok ? r.arrayBuffer() : null))
    .then((data) => data && ctx.decodeAudioData(data))
    .then((buf) => { if (buf) quackBuf = buf; })
    .catch(() => { /* no recording: the synth it is */ });
}
function playQuack(rate = 1, vol = 0.9, at = 0) {
  if (!ctx || muted) return;
  const src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = quackBuf;
  src.playbackRate.value = rate;
  g.gain.value = vol;
  src.connect(g).connect(master);
  src.start(ctx.currentTime + at);
}

const NOTE = (n) => 440 * 2 ** ((n - 69) / 12);  // MIDI note number -> Hz

export const sfx = {
  jump() { tone({ f0: 320, f1: 720, dur: 0.14, type: 'square', vol: 0.12 }); tone({ f0: 640, f1: 1300, dur: 0.1, vol: 0.06 }); },
  land() { tone({ f0: 140, f1: 55, dur: 0.12, vol: 0.35 }); noise({ dur: 0.08, vol: 0.12, type: 'lowpass', f0: 900, f1: 300 }); },
  // Wings flapping into a glide: soft whooshes, quick then slower.
  glide() { [0, 0.11, 0.24, 0.4, 0.6].forEach((at, i) => noise({ dur: 0.1, vol: 0.16 - i * 0.02, f0: 700, f1: 300, q: 0.8, at })); },
  // A footstep as each foot plants: a soft webbed pat, or a hollow knock on wood (bridges, decks).
  step(alt, wood = false) {
    const p = 1 + (Math.random() - 0.5) * 0.12;
    if (wood) {
      tone({ f0: (alt ? 250 : 220) * p, f1: 150, dur: 0.06, type: 'triangle', vol: 0.1 });
      noise({ dur: 0.04, vol: 0.06, f0: 900 * p, q: 3 });
    } else {
      noise({ dur: 0.045, vol: 0.09, f0: (alt ? 1300 : 1100) * p, f1: 500, q: 1.4 });
      tone({ f0: (alt ? 170 : 150) * p, f1: 90, dur: 0.05, vol: 0.07 });
    }
  },
  quack() {
    const p = 1 + (Math.random() - 0.5) * 0.15;
    if (quackBuf) return playQuack(p);
    quackNote({ f0: 560 * p, f1: 400 * p, dur: 0.2 });
    quackNote({ at: 0.24, f0: 520 * p, f1: 360 * p, dur: 0.14, vol: 0.18 });
  },
  good() { [72, 76, 79].forEach((n, i) => tone({ f0: NOTE(n), dur: 0.22, type: 'triangle', vol: 0.18, at: i * 0.07 })); },
  crack() {
    noise({ dur: 0.18, vol: 0.45, type: 'highpass', f0: 1800, f1: 700 });
    tone({ f0: 220, f1: 70, dur: 0.4, type: 'sawtooth', vol: 0.12, at: 0.03 });
    tone({ f0: NOTE(58), f1: NOTE(52), dur: 0.35, type: 'square', vol: 0.06, at: 0.05 });  // "uh-oh"
  },
  collapse() { noise({ dur: 0.7, vol: 0.35, type: 'lowpass', f0: 600, f1: 80 }); tone({ f0: 90, f1: 40, dur: 0.6, vol: 0.25 }); },
  splash() { noise({ dur: 0.55, vol: 0.4, f0: 1400, f1: 300, q: 0.7 }); noise({ dur: 0.25, vol: 0.2, type: 'highpass', f0: 4000, f1: 2000, at: 0.05 }); },
  joined() {
    [72, 76, 79, 84].forEach((n, i) => tone({ f0: NOTE(n), dur: 0.3, type: 'triangle', vol: 0.18, at: i * 0.08 }));
    [96, 100, 103].forEach((n, i) => tone({ f0: NOTE(n), dur: 0.12, vol: 0.05, at: 0.3 + i * 0.05 }));  // sparkle
    noise({ dur: 0.12, vol: 0.12, type: 'highpass', f0: 5000, at: 0.02 });  // confetti pop
  },
  bonk() { tone({ f0: 620, f1: 150, dur: 0.35, type: 'triangle', vol: 0.25 }); tone({ f0: 900, f1: 300, dur: 0.2, vol: 0.08, at: 0.02 }); },
  boing() { tone({ f0: 260, f1: 520, dur: 0.18, type: 'sine', vol: 0.3 }); tone({ f0: 520, f1: 330, dur: 0.25, type: 'triangle', vol: 0.12, at: 0.08 }); },
  respawn() { tone({ f0: 500, f1: 1100, dur: 0.12, vol: 0.15 }); tone({ f0: 1100, dur: 0.08, vol: 0.08, at: 0.1 }); },
  // Lava
  sizzle() { noise({ dur: 0.7, vol: 0.35, type: 'highpass', f0: 3000, f1: 6000 }); noise({ dur: 0.4, vol: 0.25, type: 'lowpass', f0: 500, f1: 120 }); tone({ f0: 300, f1: 90, dur: 0.4, type: 'sawtooth', vol: 0.05 }); },
  erupt() { noise({ dur: 0.6, vol: 0.25, type: 'lowpass', f0: 200, f1: 900 }); tone({ f0: 70, f1: 140, dur: 0.5, vol: 0.2 }); },
  splat() { tone({ f0: 150, f1: 50, dur: 0.3, vol: 0.35 }); noise({ dur: 0.5, vol: 0.3, type: 'highpass', f0: 2500, f1: 5000, at: 0.05 }); },
  // Class Photo: an angry duckling squawking (low, harsh, fast).
  squawk() {
    const p = 0.8 + Math.random() * 0.3;
    if (quackBuf) return [0, 0.16, 0.32].forEach((at) => playQuack(0.8 * p, 0.6, at));
    [0, 0.13, 0.26].forEach((at) => quackNote({ at, f0: 380 * p, f1: 260 * p, dur: 0.1, vol: 0.14 }));
  },
  // Class Photo: a heart lost (a swap bubble sort wouldn't make). Short, soft and low.
  heartLost() { tone({ f0: 520, f1: 260, dur: 0.28, type: 'triangle', vol: 0.09 }); tone({ f0: 390, f1: 200, dur: 0.3, type: 'sine', vol: 0.05, at: 0.12 }); },
  // Class Photo: a ruined photo. A soft, quiet two-note "aww" that slides down.
  aww() {
    tone({ f0: NOTE(67), f1: NOTE(65), dur: 0.35, type: 'triangle', vol: 0.07, attack: 0.04 });
    tone({ f0: NOTE(64), f1: NOTE(60), dur: 0.6, type: 'triangle', vol: 0.06, at: 0.32, attack: 0.05 });
  },
  // Class Photo: the camera's shutter (a click and a whirr).
  shutter() { noise({ dur: 0.04, vol: 0.4, type: 'highpass', f0: 3000 }); noise({ dur: 0.05, vol: 0.3, type: 'highpass', f0: 2200, at: 0.07 }); tone({ f0: 900, f1: 1400, dur: 0.25, type: 'triangle', vol: 0.04, at: 0.12 }); },
  // Bubble Fleet
  ram() { tone({ f0: 120, f1: 45, dur: 0.35, vol: 0.4 }); noise({ dur: 0.3, vol: 0.3, type: 'lowpass', f0: 900, f1: 200 }); noise({ dur: 0.4, vol: 0.15, f0: 1500, f1: 500, q: 0.8, at: 0.08 }); },
  boom() { noise({ dur: 0.5, vol: 0.45, type: 'lowpass', f0: 700, f1: 60 }); tone({ f0: 70, f1: 30, dur: 0.45, vol: 0.35 }); },
  hit() { noise({ dur: 0.6, vol: 0.3, type: 'lowpass', f0: 1200, f1: 100 }); tone({ f0: 200, f1: 60, dur: 0.3, type: 'sawtooth', vol: 0.06 }); },
  horn() { [0, 0.5].forEach((at) => { tone({ f0: 98, dur: 0.42, type: 'sawtooth', vol: 0.08, at }); tone({ f0: 147, dur: 0.42, type: 'triangle', vol: 0.1, at }); }); },
  click() { tone({ f0: 900, f1: 600, dur: 0.06, type: 'square', vol: 0.06 }); },
  done() {
    const tune = [[72, 0], [76, 0.12], [79, 0.24], [84, 0.36], [79, 0.52], [84, 0.62]];
    tune.forEach(([n, at], i) => tone({ f0: NOTE(n), dur: i === tune.length - 1 ? 0.7 : 0.18, type: 'square', vol: 0.1, at }));
    tune.forEach(([n, at]) => tone({ f0: NOTE(n - 12), dur: 0.2, type: 'triangle', vol: 0.12, at }));
    noise({ dur: 0.3, vol: 0.15, type: 'highpass', f0: 6000, at: 0.62 });
  },
};
