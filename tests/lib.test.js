//tests for the shared helpers in site/js/lib/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, gauss } from '../site/js/lib/rng.js';
import { createLoop } from '../site/js/lib/loop.js';
import { heroFade, pickActive } from '../site/js/lib/scroll.js';
import { hexToRgb, colourRamp } from '../site/js/lib/colour.js';

function fakeFrames() {
  /**
   * Builds a fake frame scheduler and clock for loop tests.
   *
   * @returns {{raf: Function, caf: Function, now: () => number, tick: (ms: number) => void, pending: () => number}}
   *   Scheduler hooks plus tick(ms), which advances the clock and fires queued frames.
   *
   * Structure:
   * Keeps a map of queued callbacks. tick moves the clock forward, then runs the
   * callbacks that were queued before it was called.
   */
  let t = 0;
  let next = 1;
  const queue = new Map();
  return {
    raf: (f) => { queue.set(next, f); return next++; },
    caf: (id) => { queue.delete(id); },
    now: () => t,
    tick(ms) {
      /**
       * Advances the fake clock and fires the frames queued so far.
       *
       * @param {number} ms Milliseconds to advance.
       * @returns {void}
       *
       * Structure:
       * Moves the clock, takes a copy of the queue, clears it, then runs each callback.
       */
      t += ms;
      const due = [...queue.values()];
      queue.clear();
      due.forEach((f) => f());
    },
    pending: () => queue.size,
  };
}

test('rng: same seed repeats, values stay in [0, 1), seeds differ', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  const c = mulberry32(43);
  let differs = false;
  for (let i = 0; i < 10000; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
    if (x !== c()) differs = true;
  }
  assert.ok(differs);
});

test('rng: gauss has mean near 0 and variance near 1, always finite', () => {
  const r = mulberry32(7);
  let s = 0;
  let s2 = 0;
  const n = 20000;
  for (let i = 0; i < n; i++) {
    const g = gauss(r);
    assert.ok(Number.isFinite(g));
    s += g;
    s2 += g * g;
  }
  assert.ok(Math.abs(s / n) < 0.05);
  assert.ok(Math.abs(s2 / n - 1) < 0.05);
  assert.ok(Number.isFinite(gauss(() => 0)));
});

test('loop: start is idempotent and stop leaves no pending frame', () => {
  const f = fakeFrames();
  const loop = createLoop({ step() {}, draw() {}, ...f });
  loop.start();
  loop.start();
  assert.equal(f.pending(), 1);
  assert.ok(loop.running());
  loop.stop();
  assert.equal(f.pending(), 0);
  assert.ok(!loop.running());
  loop.stop();
});

test('loop: 120 Hz frames give about 60 steps and draws per second', () => {
  const f = fakeFrames();
  let steps = 0;
  let draws = 0;
  const loop = createLoop({ step: () => steps++, draw: () => draws++, ...f });
  loop.start();
  for (let i = 0; i < 120; i++) f.tick(1000 / 120);
  assert.ok(Math.abs(steps - 60) <= 1, `steps=${steps}`);
  assert.equal(draws, steps, 'frames with no step are not drawn again');
});

test('loop: a 5 s stall runs at most maxSteps steps', () => {
  const f = fakeFrames();
  let steps = 0;
  const loop = createLoop({ step: () => steps++, draw() {}, maxSteps: 3, ...f });
  loop.start();
  f.tick(5000);
  assert.ok(steps <= 3);
});

test('loop: restart after a pause does not catch up on lost time', () => {
  const f = fakeFrames();
  let steps = 0;
  const loop = createLoop({ step: () => steps++, draw() {}, ...f });
  loop.start();
  f.tick(16);
  loop.stop();
  f.tick(10000);
  steps = 0;
  loop.start();
  f.tick(1000 / 60);
  assert.ok(steps <= 1);
});

test('loop: every=2 does work on half the frames', () => {
  const f = fakeFrames();
  let draws = 0;
  const loop = createLoop({ step() {}, draw: () => draws++, every: 2, ...f });
  loop.start();
  for (let i = 0; i < 60; i++) f.tick(1000 / 60);
  assert.equal(draws, 30);
});

test('heroFade: ends, clamping and bad heights', () => {
  assert.equal(heroFade(0, 1000), 1);
  assert.equal(heroFade(800, 1000), 0);
  assert.equal(heroFade(5000, 1000), 0);
  assert.equal(heroFade(-200, 1000), 1);
  assert.ok(Math.abs(heroFade(400, 1000) - 0.5) < 1e-12);
  assert.equal(heroFade(100, 0), 1);
  assert.equal(heroFade(100, NaN), 1);
});

test('pickActive: picks the top (last) card at or above threshold', () => {
  assert.equal(pickActive([]), -1);
  assert.equal(pickActive([0.1, 0.2, 0.49]), -1);
  assert.equal(pickActive([1, 1, 0.5, 0]), 2);
  assert.equal(pickActive([1, 1, 1]), 2);
  assert.equal(pickActive([1, 0.2, 0]), 0);
  assert.equal(pickActive([0.3, 0.3], 0.3), 1);
});

test('colour: hexToRgb reads bytes; colourRamp hits its stops, defaults alpha, clamps outside', () => {
  assert.deepEqual(hexToRgb('#f7e6e8'), [247, 230, 232]);
  assert.deepEqual(hexToRgb('#000000'), [0, 0, 0]);
  const lut = colourRamp([[0, '#0a141e', 0], [0.5, '#646464', 128], [1, '#c8d2dc']]);
  assert.equal(lut.length, 1024);
  assert.deepEqual([...lut.slice(0, 4)], [10, 20, 30, 0]);
  assert.deepEqual([...lut.slice(1020)], [200, 210, 220, 255]);
  for (let i = 1; i < 256; i++) assert.ok(lut[i * 4 + 3] >= lut[i * 4 - 1]);
  const flat = colourRamp([[0, '#102030'], [1, '#102030']], () => 5);
  assert.deepEqual([...flat.slice(1020)], [16, 32, 48, 255]);
  const same = colourRamp([[0.5, '#000000'], [0.5, '#ffffff']]);
  assert.ok(same.every(Number.isFinite));
});
