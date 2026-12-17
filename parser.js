// poop structures — parser for the smallest honest proof.
// pure module: no dom, no audio. node-testable.
//
// song shape:
//   tempo 140 key f# minor seed 7
//   #div=1/16
//   kick:  9... ..9. 9... ..9.
//   snare: .... 9... .... 9...
//   hat:   o.o. o.o. o.oa o.o> ramp up
//   bass notes 1 . . 1 . . b3 . 5 . . 1' . . 5 3
//   bass voice saw distortion 0.4 porta 0.5
//   hat rotateBy: 2 thinEvery: 3
//
// grid cells: . empty · 0-9 velocity (0 softest audible, 9 max, linear)
// o single · a-h repeats (2-9 hits in the cell) · uppercase = accent
// > rush (accelerating hits) · ~ shuffle (2 hits, swung) · - tie
// row modifier: ramp up / ramp down scales repeat/rush velocities.
//
// programmatic lines follow the arity model (spec 3.28): first token is
// the sink lane, keyword messages want one argument, unary want none,
// no separators, each send returns the lane.

export const SCALES = {
  major: [0, 200, 400, 500, 700, 900, 1100],
  minor: [0, 200, 300, 500, 700, 800, 1000],
  dorian: [0, 200, 300, 500, 700, 900, 1000],
  phrygian: [0, 100, 300, 500, 700, 800, 1000],
  lydian: [0, 200, 400, 600, 700, 900, 1100],
  mixolydian: [0, 200, 400, 500, 700, 900, 1000],
  locrian: [0, 100, 300, 500, 600, 800, 1000],
  "harmonic-minor": [0, 200, 300, 500, 700, 800, 1100],
  pentatonic: [0, 200, 400, 700, 900],
  "minor-pentatonic": [0, 300, 500, 700, 1000],
  chromatic: [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100],
};

const NOTE_PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const DEFAULT_VEL = 0.8;
const ACCENT_VEL = 1.0;

// message registry: name -> arity. the parser never guesses.
export const MESSAGES = {
  "rotateBy:": 1,
  "thinEvery:": 1,
  reverse: 0,
};

export function digitVelocity(d) {
  // 0 = softest audible, 9 = max, linear between (spec 2.35).
  return 0.12 + (0.88 * d) / 9;
}

function parseRoot(token) {
  const m = /^([a-g])(#|b)?$/.exec(token.toLowerCase());
  if (!m) return null;
  let pc = NOTE_PC[m[1]];
  if (m[2] === "#") pc += 1;
  if (m[2] === "b") pc -= 1;
  return ((pc % 12) + 12) % 12;
}

// degree token -> cents offset from root, or null.
// forms: 1 3 8 (counting) · 1' (octave mark) · b3 #4 · 2+ 2- · 2+50c
// dyad/chord: 1:5, 1:3:5 -> array of cents.
export function degreeCents(token, scaleCents) {
  const parts = token.split(":");
  const out = [];
  for (const part of parts) {
    const m = /^(b|#)?(\d+)('*)([+-](?:\d+(?:\.\d+)?c?)?)?$/.exec(part);
    if (!m) return null;
    const degree = parseInt(m[2], 10);
    if (degree < 1) return null;
    const idx = degree - 1;
    const octaves = Math.floor(idx / scaleCents.length) + m[3].length;
    let cents = scaleCents[idx % scaleCents.length] + octaves * 1200;
    if (m[1] === "b") cents -= 100;
    if (m[1] === "#") cents += 100;
    if (m[4]) {
      const sign = m[4][0] === "-" ? -1 : 1;
      const body = m[4].slice(1);
      if (body === "") cents += sign * 100;
      else if (body.endsWith("c")) cents += sign * parseFloat(body);
      else cents += sign * parseFloat(body) * 100;
    }
    out.push(cents);
  }
  return out;
}

function parseGridRow(lane, text, lineNo, errors) {
  let ramp = null;
  const rampMatch = /\bramp\s+(up|down)\s*$/.exec(text);
  if (rampMatch) {
    ramp = rampMatch[1];
    text = text.slice(0, rampMatch.index);
  }
  const cells = text.replace(/\s+/g, "");
  const events = [];
  for (let i = 0; i < cells.length; i++) {
    const ch = cells[i];
    if (ch === ".") continue;
    if (ch === "-") {
      events.push({ lane, step: i, tie: true, vel: 0 });
      continue;
    }
    if (ch >= "0" && ch <= "9") {
      events.push({ lane, step: i, vel: digitVelocity(+ch) });
      continue;
    }
    if (ch === "o" || ch === "O") {
      events.push({ lane, step: i, vel: ch === "O" ? ACCENT_VEL : DEFAULT_VEL });
      continue;
    }
    const lower = ch.toLowerCase();
    if (lower >= "a" && lower <= "h" && ch !== "o") {
      const count = lower.charCodeAt(0) - 96 + 1; // a=2 ... h=9
      const base = ch === lower ? DEFAULT_VEL : ACCENT_VEL;
      for (let k = 0; k < count; k++) {
        let vel = base;
        if (ramp && count > 1) {
          const t = k / (count - 1);
          vel = base * (ramp === "up" ? 0.4 + 0.6 * t : 1 - 0.6 * t);
        }
        events.push({ lane, step: i + k / count, vel });
      }
      continue;
    }
    if (ch === ">") {
      // rush: hits accelerate across the cell, velocity ramps up.
      const offsets = [0, 0.45, 0.72, 0.9];
      offsets.forEach((off, k) => {
        let vel = 0.45 + 0.55 * (k / (offsets.length - 1));
        if (ramp === "down") vel = 1.0 - 0.55 * (k / (offsets.length - 1));
        events.push({ lane, step: i + off, vel });
      });
      continue;
    }
    if (ch === "~") {
      events.push({ lane, step: i, vel: DEFAULT_VEL });
      events.push({ lane, step: i + 2 / 3, vel: DEFAULT_VEL * 0.75 });
      continue;
    }
    errors.push(`line ${lineNo}: unknown grid cell '${ch}' in ${lane} row`);
    return null;
  }
  return { lane, length: cells.length, events };
}

function applyMessage(pattern, name, arg, lineNo, errors) {
  const len = pattern.length;
  if (name === "rotateBy:") {
    const n = ((arg % len) + len) % len;
    return {
      ...pattern,
      events: pattern.events.map((e) => ({ ...e, step: (e.step + n) % len })),
    };
  }
  if (name === "thinEvery:") {
    if (arg < 2) {
      errors.push(`line ${lineNo}: thinEvery: wants 2 or more`);
      return pattern;
    }
    let hit = 0;
    return {
      ...pattern,
      events: pattern.events.filter((e) => e.tie || ++hit % arg !== 0),
    };
  }
  if (name === "reverse") {
    return {
      ...pattern,
      events: pattern.events.map((e) => ({
        ...e,
        step: (len - 1 - Math.floor(e.step) + (e.step % 1)) % len,
      })),
    };
  }
  return pattern;
}

function nearestMessage(name) {
  const known = Object.keys(MESSAGES);
  return known
    .map((k) => [k, levenshtein(name, k)])
    .sort((a, b) => a[1] - b[1])
    .slice(0, 2)
    .map(([k]) => k)
    .join(", ");
}

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
  return dp[a.length][b.length];
}

const ADSR_PRESETS = {
  pluck: { attack: 0.003, decay: 0.18, sustain: 0.25, release: 0.08 },
  stab: { attack: 0.002, decay: 0.09, sustain: 0.0, release: 0.05 },
  swell: { attack: 0.25, decay: 0.3, sustain: 0.7, release: 0.3 },
  hold: { attack: 0.005, decay: 0.1, sustain: 0.85, release: 0.12 },
};

export function parseSong(source) {
  const errors = [];
  const song = {
    tempo: 140,
    rootPc: 6, // f#
    scaleName: "minor",
    scale: SCALES.minor,
    seed: null,
    lanes: {}, // name -> {lane, length, events}
    bass: {
      length: 16,
      notes: [], // {step, cents:[...], tie}
      voice: {
        waveform: "sawtooth",
        distortion: 0.35,
        porta: 0.5, // fraction of a step, constant-time glide
        adsr: { ...ADSR_PRESETS.pluck },
      },
    },
  };
  let inGrid = false;

  const lines = source.split("\n");
  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (!line) return;

    if (/^#div\s*=/.test(line)) {
      const m = /^#div\s*=\s*1\/(\d+)$/.exec(line);
      if (!m || m[1] !== "16") {
        errors.push(`line ${lineNo}: only #div=1/16 in the proof`);
        return;
      }
      inGrid = true;
      return;
    }

    if (/^tempo\b/.test(line) || /^key\b/.test(line) || /^seed\b/.test(line)) {
      const tokens = line.split(/\s+/);
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i] === "tempo") {
          const v = parseFloat(tokens[++i]);
          if (!(v >= 30 && v <= 300)) errors.push(`line ${lineNo}: tempo wants 30-300`);
          else song.tempo = v;
        } else if (tokens[i] === "seed") {
          song.seed = parseInt(tokens[++i], 10);
        } else if (tokens[i] === "key") {
          const root = parseRoot(tokens[++i] || "");
          const scaleName = (tokens[++i] || "").toLowerCase();
          if (root === null) errors.push(`line ${lineNo}: unknown root '${tokens[i - 1]}'`);
          else song.rootPc = root;
          if (!SCALES[scaleName]) {
            errors.push(
              `line ${lineNo}: unknown scale '${scaleName}' (have: ${Object.keys(SCALES).join(", ")})`,
            );
          } else {
            song.scaleName = scaleName;
            song.scale = SCALES[scaleName];
          }
        } else {
          errors.push(`line ${lineNo}: unknown header token '${tokens[i]}'`);
        }
      }
      return;
    }

    const bassNotes = /^bass\s+notes\s+(.+)$/.exec(line);
    if (bassNotes) {
      inGrid = false;
      const tokens = bassNotes[1].split(/\s+/);
      const notes = [];
      let octaveShift = 0;
      tokens.forEach((tok, step) => {
        if (tok === "^") { octaveShift += 1200; notes.push({ step, rest: true }); return; }
        if (tok === "v") { octaveShift -= 1200; notes.push({ step, rest: true }); return; }
        if (tok === ".") { notes.push({ step, rest: true }); return; }
        if (tok === "-") { notes.push({ step, tie: true }); return; }
        const cents = degreeCents(tok, song.scale);
        if (!cents) {
          errors.push(`line ${lineNo}: '${tok}' is not a degree (try 1, b3, 5, 1', 1:5)`);
          return;
        }
        notes.push({ step, cents: cents.map((c) => c + octaveShift) });
      });
      song.bass.notes = notes;
      song.bass.length = tokens.length;
      return;
    }

    const bassVoice = /^bass\s+voice\s+(.+)$/.exec(line);
    if (bassVoice) {
      inGrid = false;
      const tokens = bassVoice[1].split(/\s+/);
      const voice = song.bass.voice;
      for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i].toLowerCase();
        if (tok === "saw") voice.waveform = "sawtooth";
        else if (["square", "triangle", "sine"].includes(tok)) voice.waveform = tok;
        else if (tok === "distortion") voice.distortion = clamp01(parseFloat(tokens[++i]));
        else if (tok === "porta") voice.porta = Math.max(0, parseFloat(tokens[++i]) || 0);
        else if (tok === "adsr") {
          const preset = ADSR_PRESETS[(tokens[++i] || "").toLowerCase()];
          if (!preset) errors.push(`line ${lineNo}: adsr wants ${Object.keys(ADSR_PRESETS).join("/")}`);
          else voice.adsr = { ...preset };
        } else if (["attack", "decay", "sustain", "release"].includes(tok)) {
          voice.adsr[tok] = Math.max(0, parseFloat(tokens[++i]) || 0);
        } else {
          errors.push(`line ${lineNo}: unknown voice token '${tokens[i]}'`);
        }
      }
      return;
    }

    const gridRow = /^([a-z][a-z0-9_-]*)\s*:\s*(.+)$/.exec(line);
    if (gridRow && inGrid) {
      const pattern = parseGridRow(gridRow[1], gridRow[2], lineNo, errors);
      if (pattern) song.lanes[gridRow[1]] = pattern;
      return;
    }

    // programmatic line: sink lane, then arity-known messages.
    const tokens = line.split(/\s+/);
    if (tokens.length >= 2 && song.lanes[tokens[0]]) {
      let pattern = song.lanes[tokens[0]];
      let i = 1;
      let ok = true;
      while (i < tokens.length) {
        const name = tokens[i++];
        if (!(name in MESSAGES)) {
          errors.push(
            `line ${lineNo}: ${tokens[0]} does not understand '${name}' (nearest: ${nearestMessage(name)})`,
          );
          ok = false;
          break;
        }
        let arg = null;
        if (MESSAGES[name] === 1) {
          arg = parseInt(tokens[i++], 10);
          if (Number.isNaN(arg)) {
            errors.push(`line ${lineNo}: ${name} wants a number argument`);
            ok = false;
            break;
          }
        }
        pattern = applyMessage(pattern, name, arg, lineNo, errors);
      }
      if (ok) song.lanes[tokens[0]] = pattern;
      return;
    }

    errors.push(`line ${lineNo}: cannot read '${line}'`);
  });

  if (Object.keys(song.lanes).length === 0 && song.bass.notes.length === 0) {
    errors.push("nothing to play: no grid lanes, no bass notes");
  }
  return { song, errors };
}

function clamp01(v) {
  return Number.isNaN(v) ? 0 : Math.min(1, Math.max(0, v));
}

// cents offset -> frequency, root at midi 36 + pitch class (C2..B2).
export function centsToFreq(rootPc, cents) {
  const midi = 36 + rootPc + cents / 100;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export const LITTLE_CHIMPUS = `tempo 140 key f# minor seed 7
#div=1/16
kick:  9... ..9. 9... ..9.
snare: .... 9... .... 9...
hat:   o.o. o.o. o.oa o.o> ramp up
bass notes 1 . . 1 . . b3 . 5 . . 1' . . 5 3
bass voice saw distortion 0.4 porta 0.5 adsr pluck`;
