// Звуки и музыка: всё синтезируется в браузере (WebAudio), файлов нет.
// Режимы: 2 — звуки и музыка, 1 — только звуки, 0 — тишина.
let ctx = null, master = null, fx = null, mus = null, noiseBuf = null;
let mode = 2;
try { const v = localStorage.getItem('chess-sound'); if (v !== null) mode = +v; } catch (e) {}

const N = { C3: 130.81, D3: 146.83, F2: 87.31, G2: 98, A2: 110, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880 };

function safe(fn) { return (...a) => { try { if (ctx && mode > 0 && ctx.state !== 'closed') fn(...a); } catch (e) { /* звук не критичен */ } }; }

function tone(freq, t, dur, type = 'sine', gain = 0.3, slideTo = null, out = fx) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
}
function noise(t, dur, type, f0, f1, gain = 0.3) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(fx); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function bell(freq, t, dur = 1.2, gain = 0.2, out = fx) {
  tone(freq, t, dur, 'sine', gain, null, out);
  tone(freq * 2.01, t, dur * 0.5, 'sine', gain * 0.35, null, out);
}

export const audio = {
  get mode() { return mode; },
  init() {
    try {
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
        fx = ctx.createGain(); fx.gain.value = 0.8; fx.connect(master);
        mus = ctx.createGain(); mus.gain.value = 0; mus.connect(master);
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        document.addEventListener('visibilitychange', () => { if (!ctx) return; document.hidden ? ctx.suspend() : ctx.resume(); });
      }
      if (ctx.state === 'suspended') ctx.resume();
      this.apply();
    } catch (e) { ctx = null; }
  },
  setMode(m) {
    mode = m;
    try { localStorage.setItem('chess-sound', String(m)); } catch (e) {}
    this.apply();
  },
  apply() {
    if (!ctx) return;
    const t = ctx.currentTime;
    fx.gain.setTargetAtTime(mode > 0 ? 0.8 : 0, t, 0.05);
    mus.gain.setTargetAtTime(mode > 1 ? 0.5 : 0, t, 0.4);
    if (mode > 1) startMusic();
  },
  step: safe(() => { const t = ctx.currentTime; noise(t, 0.07, 'lowpass', 900 + Math.random() * 300, 200, 0.22); tone(120 + Math.random() * 25, t, 0.08, 'sine', 0.18, 70); }),
  jump: safe(() => { const t = ctx.currentTime; tone(220, t, 0.28, 'sine', 0.3, 640); tone(330, t + 0.05, 0.22, 'triangle', 0.1, 820); }),
  land: safe(() => { const t = ctx.currentTime; tone(150, t, 0.14, 'sine', 0.35, 60); noise(t, 0.09, 'lowpass', 1200, 200, 0.25); }),
  hit: safe(() => { const t = ctx.currentTime; noise(t, 0.12, 'bandpass', 1800, 500, 0.4); tone(190, t, 0.22, 'square', 0.18, 55); tone(95, t, 0.25, 'sine', 0.4, 45); }),
  poof: safe(() => {
    const t = ctx.currentTime;
    noise(t, 0.5, 'lowpass', 3500, 300, 0.35);
    [1318, 1568, 1976, 2349].forEach((f, i) => tone(f, t + 0.08 + i * 0.07, 0.35, 'sine', 0.09, f * 0.9));
  }),
  select: safe(() => { const t = ctx.currentTime; tone(620, t, 0.09, 'sine', 0.25, 900); }),
  bonk: safe(() => { const t = ctx.currentTime; tone(210, t, 0.16, 'square', 0.15, 140); tone(150, t + 0.1, 0.18, 'square', 0.15, 100); }),
  undo: safe(() => { const t = ctx.currentTime; noise(t, 0.25, 'bandpass', 400, 2500, 0.2); }),
  promo: safe(() => { const t = ctx.currentTime; [N.C5, N.E5, N.G5, N.A5 * 1.25].forEach((f, i) => bell(f, t + i * 0.1, 0.9, 0.2)); }),
  check: safe(() => { const t = ctx.currentTime; tone(520, t, 0.16, 'triangle', 0.3); tone(390, t + 0.17, 0.3, 'triangle', 0.3); }),
  win: safe(() => {
    const t = ctx.currentTime;
    [N.C4, N.E4, N.G4, N.C5, N.G4, N.C5, N.E5, N.G5].forEach((f, i) => { tone(f, t + i * 0.13, 0.35, 'triangle', 0.25); tone(f * 2, t + i * 0.13, 0.25, 'sine', 0.08); });
    [N.C4, N.E4, N.G4, N.C5].forEach((f) => bell(f * 2, t + 1.1, 1.8, 0.12));
  }),
  lose: safe(() => { const t = ctx.currentTime; [N.E4, N.D4, N.C4, N.A2 * 2].forEach((f, i) => tone(f, t + i * 0.28, 0.5, 'sine', 0.25)); }),
  draw: safe(() => { const t = ctx.currentTime; [N.G4, N.E4, N.G4].forEach((f, i) => bell(f, t + i * 0.22, 0.8, 0.2)); }),
};

// ---- фоновая колыбельная: «музыкальная шкатулка» по кругу аккордов
let musicOn = false, nextBar = 0, bar = 0, timer = null;
const PROG = [
  { bass: N.C3, tones: [N.C4, N.E4, N.G4], mel: [N.E4, N.G4, N.A4, N.C5, N.D5, N.E5] },
  { bass: N.A2, tones: [N.C4, N.E4, N.A4], mel: [N.E4, N.A4, N.C5, N.D5, N.E5, N.A5] },
  { bass: N.F2, tones: [N.C4, N.F4, N.A4], mel: [N.F4, N.A4, N.C5, N.D5, N.E5, N.C5] },
  { bass: N.G2, tones: [N.D4, N.G4, N.B4], mel: [N.D4, N.G4, N.B4, N.D5, N.G5, N.E5] },
];
const BEAT = 0.72;
function scheduleBar(t) {
  const c = PROG[bar % 4];
  tone(c.bass, t, BEAT * 3.6, 'sine', 0.35, null, mus);
  tone(c.bass * 2, t, BEAT * 2, 'triangle', 0.08, null, mus);
  c.tones.forEach((f, i) => bell(f, t + BEAT * (i * 0.5 + 0.5), 1.6, 0.1, mus));
  let last = Math.floor(Math.random() * c.mel.length);
  for (let b = 0; b < 8; b++) {
    if (Math.random() < 0.35) continue;
    last = Math.max(0, Math.min(c.mel.length - 1, last + Math.floor(Math.random() * 3) - 1));
    bell(c.mel[last], t + BEAT * b * 0.5, 1.4, 0.16, mus);
  }
  bar++;
}
function startMusic() {
  if (musicOn || !ctx) return;
  musicOn = true; nextBar = ctx.currentTime + 0.2;
  timer = setInterval(() => {
    if (!ctx || ctx.state !== 'running') return;
    while (nextBar < ctx.currentTime + 1.5) { scheduleBar(nextBar); nextBar += BEAT * 4; }
  }, 250);
}
