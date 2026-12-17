// poop structures — smallest honest proof: editor + play.
// live edit: parse on edit, adopt at bar boundary, broken edit keeps
// last good playing with a visible warning (spec 2.40).
import { parseSong, centsToFreq, LITTLE_CHIMPUS } from "./parser.js";

const editor = document.getElementById("editor");
const playBtn = document.getElementById("play");
const warning = document.getElementById("warning");
const status = document.getElementById("status");
const dotsEl = document.getElementById("dots");

editor.value = LITTLE_CHIMPUS;
for (let i = 0; i < 16; i++) {
  const d = document.createElement("span");
  d.className = "dot" + (i % 4 === 0 ? " beat" : "");
  dotsEl.appendChild(d);
}
const dots = [...dotsEl.children];

let ctx = null;
let master = null;
let noiseBuf = null;
let bassVoice = null;
let playing = false;
let current = null; // song now playing
let pending = null; // parsed song waiting for bar boundary
let barStartTime = 0;
let barIndex = 0;
let timer = null;

const initial = parseSong(editor.value);
current = initial.song;

function showErrors(errors) {
  if (errors.length) {
    warning.textContent = "⚠ " + errors.join(" · ") + " — last good keeps playing";
    warning.classList.add("show");
  } else {
    warning.classList.remove("show");
  }
}

editor.addEventListener("input", () => {
  const { song, errors } = parseSong(editor.value);
  showErrors(errors);
  if (!errors.length) {
    pending = song;
    if (!playing) current = song;
  }
});

function ensureAudio() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.connect(ctx.destination);
  master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(comp);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  bassVoice = makeBassVoice();
}

function makeBassVoice() {
  const shaper = ctx.createWaveShaper();
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 900;
  const env = ctx.createGain();
  env.gain.value = 0;
  shaper.connect(filter).connect(env).connect(master);
  const oscs = [0, 1].map(() => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    g.gain.value = 0;
    osc.connect(g).connect(shaper);
    osc.start();
    return { osc, g };
  });
  return { shaper, filter, env, oscs, active: false, releaseAt: 0 };
}

function distortionCurve(amount) {
  const n = 256;
  const curve = new Float32Array(n);
  const k = amount * 60;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

function kick(t, vel) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.frequency.setValueAtTime(150, t);
  osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
  g.gain.setValueAtTime(vel, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + 0.3);
}

function noiseHit(t, vel, { type, freq, q, dur }) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vel, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

function snare(t, vel) {
  noiseHit(t, vel * 0.7, { type: "bandpass", freq: 1900, q: 0.8, dur: 0.16 });
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.frequency.value = 195;
  g.gain.setValueAtTime(vel * 0.5, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + 0.1);
}

function hat(t, vel) {
  noiseHit(t, vel * 0.32, { type: "highpass", freq: 7500, q: 0.7, dur: 0.05 });
}

const DRUMS = { kick, snare, snr: snare, hat, clap: (t, v) => noiseHit(t, v * 0.6, { type: "bandpass", freq: 1200, q: 2, dur: 0.2 }) };

function bassNote(t, song, note, durSteps, stepDur, glide) {
  const voice = song.bass.voice;
  const bv = bassVoice;
  bv.shaper.curve = distortionCurve(voice.distortion);
  const freqs = note.cents.map((c) => centsToFreq(song.rootPc, c));
  const glideTime = Math.max(0.005, voice.porta * stepDur);
  bv.oscs.forEach(({ osc, g }, i) => {
    osc.type = voice.waveform;
    const freq = freqs[Math.min(i, freqs.length - 1)];
    g.gain.setTargetAtTime(i < freqs.length ? 0.5 : 0, t, 0.005);
    if (glide && bv.active) {
      // constant-time glide: same duration whatever the leap (spec 2.15).
      osc.frequency.cancelScheduledValues(t);
      osc.frequency.setValueAtTime(osc.frequency.value, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + glideTime);
    } else {
      osc.frequency.setValueAtTime(freq, t);
    }
  });
  const { attack, decay, sustain, release } = voice.adsr;
  const env = bv.env.gain;
  if (!glide || !bv.active) {
    env.cancelScheduledValues(t);
    env.setValueAtTime(0.0001, t);
    env.exponentialRampToValueAtTime(0.9, t + attack);
    env.exponentialRampToValueAtTime(Math.max(0.001, sustain * 0.9), t + attack + decay);
  }
  const end = t + durSteps * stepDur;
  env.setTargetAtTime(0.0001, end, release / 3);
  bv.active = true;
  bv.releaseAt = end;
}

function scheduleBar(song, startTime, bar) {
  const stepDur = 60 / song.tempo / 4;
  const barStartStep = bar * 16;
  for (const pattern of Object.values(song.lanes)) {
    const fn = DRUMS[pattern.lane] || hat;
    const firstCycle = Math.floor(barStartStep / pattern.length);
    for (let cycle = firstCycle; cycle <= firstCycle + 1; cycle++) {
      for (const e of pattern.events) {
        if (e.tie) continue;
        const g = cycle * pattern.length + e.step;
        if (g >= barStartStep && g < barStartStep + 16) {
          fn(startTime + (g - barStartStep) * stepDur, e.vel);
        }
      }
    }
  }
  const bass = song.bass;
  if (bass.notes.length) {
    const firstCycle = Math.floor(barStartStep / bass.length);
    for (let cycle = firstCycle; cycle <= firstCycle + 1; cycle++) {
      bass.notes.forEach((note, i) => {
        if (!note.cents) return;
        const g = cycle * bass.length + note.step;
        if (g < barStartStep || g >= barStartStep + 16) return;
        let dur = 1;
        while (bass.notes[(i + dur) % bass.length]?.tie && dur < bass.length) dur++;
        const prev = bass.notes[(i - 1 + bass.length) % bass.length];
        const glide = !!(prev && (prev.cents || prev.tie));
        bassNote(startTime + (g - barStartStep) * stepDur, song, note, dur, stepDur, glide);
      });
    }
  }
  return 16 * stepDur;
}

function scheduler() {
  while (barStartTime < ctx.currentTime + 0.15) {
    if (pending) {
      current = pending;
      pending = null;
      status.textContent = `adopted · tempo ${current.tempo} · seed ${current.seed ?? "—"}`;
    }
    const barDur = scheduleBar(current, barStartTime, barIndex);
    barStartTime += barDur;
    barIndex++;
  }
}

function drawDots() {
  if (!playing) return;
  const stepDur = 60 / current.tempo / 4;
  const elapsed = ctx.currentTime - (barStartTime - 16 * stepDur);
  const step = Math.floor(elapsed / stepDur) % 16;
  dots.forEach((d, i) => d.classList.toggle("on", i === step));
  requestAnimationFrame(drawDots);
}

playBtn.addEventListener("click", async () => {
  ensureAudio();
  if (playing) {
    playing = false;
    clearInterval(timer);
    bassVoice.env.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.03);
    bassVoice.active = false;
    playBtn.textContent = "▶ play";
    status.textContent = "stopped";
    dots.forEach((d) => d.classList.remove("on"));
    return;
  }
  await ctx.resume();
  const { song, errors } = parseSong(editor.value);
  showErrors(errors);
  if (!errors.length) current = song;
  playing = true;
  barIndex = 0;
  barStartTime = ctx.currentTime + 0.06;
  timer = setInterval(scheduler, 25);
  scheduler();
  playBtn.textContent = "■ stop";
  status.textContent = `playing · tempo ${current.tempo} · seed ${current.seed ?? "—"}`;
  drawDots();
});

// verification surface
window.__poop = {
  get playing() { return playing; },
  get song() { return current; },
  parseSong,
};
