import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSong, degreeCents, digitVelocity, SCALES, LITTLE_CHIMPUS } from "./parser.js";

test("little chimpus parses clean", () => {
  const { song, errors } = parseSong(LITTLE_CHIMPUS);
  assert.deepEqual(errors, []);
  assert.equal(song.tempo, 140);
  assert.equal(song.rootPc, 6);
  assert.equal(song.seed, 7);
  assert.equal(song.lanes.kick.length, 16);
  assert.equal(song.lanes.kick.events.length, 4);
  assert.equal(song.lanes.snare.events.length, 2);
  assert.equal(song.bass.notes.length, 16);
});

test("velocity digits linear, 0 softest audible", () => {
  assert.ok(digitVelocity(0) > 0);
  assert.equal(digitVelocity(9), 1);
  const mid = digitVelocity(4) - digitVelocity(0);
  const top = digitVelocity(9) - digitVelocity(5);
  assert.ok(Math.abs(mid - top) < 0.02);
});

test("repeat letters a-h are 2-9 hits, uppercase accents", () => {
  const { song, errors } = parseSong("#div=1/16\nhat: a... b... h... A...");
  assert.deepEqual(errors, []);
  const ev = song.lanes.hat.events;
  assert.equal(ev.filter((e) => e.step < 4).length, 2);
  assert.equal(ev.filter((e) => e.step >= 4 && e.step < 8).length, 3);
  assert.equal(ev.filter((e) => e.step >= 8 && e.step < 12).length, 9);
  assert.equal(ev.at(-1).vel, 1);
});

test("rush accelerates, shuffle swings, tie marks", () => {
  const { song } = parseSong("#div=1/16\nsnare: >... ~... -...");
  const ev = song.lanes.snare.events;
  const rush = ev.filter((e) => e.step < 4);
  assert.equal(rush.length, 4);
  assert.ok(rush[3].step - rush[2].step < rush[1].step - rush[0].step);
  assert.ok(rush[3].vel > rush[0].vel);
  const shuffle = ev.filter((e) => e.step >= 4 && e.step < 8);
  assert.equal(shuffle.length, 2);
  assert.ok(Math.abs(shuffle[1].step - (4 + 2 / 3)) < 1e-9);
  assert.equal(ev.find((e) => e.step === 8).tie, true);
});

test("ramp up scales repeat velocities", () => {
  const { song } = parseSong("#div=1/16\nhat: c............... ramp up");
  const ev = song.lanes.hat.events;
  assert.equal(ev.length, 4);
  assert.ok(ev[0].vel < ev[3].vel);
});

test("degrees: counting, octave mark, accidentals, cents, dyad", () => {
  const minor = SCALES.minor;
  assert.deepEqual(degreeCents("1", minor), [0]);
  assert.deepEqual(degreeCents("8", minor), [1200]);
  assert.deepEqual(degreeCents("1'", minor), [1200]);
  assert.deepEqual(degreeCents("b3", minor), [200]);
  assert.deepEqual(degreeCents("2+", minor), [300]);
  assert.deepEqual(degreeCents("2+50c", minor), [250]);
  assert.deepEqual(degreeCents("1:5", minor), [0, 700]);
  assert.equal(degreeCents("x", minor), null);
});

test("bass octave motion glyphs shift going forward", () => {
  const { song, errors } = parseSong("bass notes 1 ^ 1 v 1");
  assert.deepEqual(errors, []);
  const cents = song.bass.notes.filter((n) => n.cents).map((n) => n.cents[0]);
  assert.deepEqual(cents, [0, 1200, 0]);
});

test("programmatic arity stream: rotateBy: thinEvery: reverse", () => {
  const src = "#div=1/16\nhat: o.o. o.o. o.o. o.o.\nhat rotateBy: 1";
  const { song, errors } = parseSong(src);
  assert.deepEqual(errors, []);
  assert.equal(song.lanes.hat.events[0].step, 1);

  const thinned = parseSong("#div=1/16\nhat: oooo oooo oooo oooo\nhat thinEvery: 4");
  assert.equal(thinned.song.lanes.hat.events.length, 12);

  const chained = parseSong(
    "#div=1/16\nhat: 9... .... .... ....\nhat rotateBy: 2 reverse",
  );
  assert.deepEqual(chained.errors, []);
  assert.equal(chained.song.lanes.hat.events[0].step, 13);
});

test("unknown message teaches, broken line errors", () => {
  const { errors } = parseSong("#div=1/16\nhat: o...\nhat rotatBy: 2");
  assert.equal(errors.length, 1);
  assert.match(errors[0], /does not understand 'rotatBy:'/);
  assert.match(errors[0], /rotateBy:/);
});

test("unknown cell and unknown scale error, song still returned", () => {
  const bad = parseSong("tempo 120 key c wobbly\n#div=1/16\nkick: 9..x");
  assert.ok(bad.errors.length >= 2);
  assert.equal(bad.song.tempo, 120);
});
