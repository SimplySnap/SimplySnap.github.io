//tests for the spatial rock-paper-scissors card animation (site/js/projects/rps.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../site/js/lib/rng.js';
import * as rps from '../site/js/projects/rps.js';
import { fakeCtx } from './helpers.js';

const { beats, initGame, stepGame, boundaryEntropy, extinct } = rps;

function recount(g) {
  /**
   * Counts the cells holding each value from scratch.
   *
   * @param {{cells: Uint8Array}} g Lattice from initGame.
   * @returns {number[]} Counts of empty, species 1, 2 and 3.
   *
   * Structure:
   * One pass over the cells, adding to a 4-slot tally.
   */
  const c = [0, 0, 0, 0];
  for (const v of g.cells) c[v]++;
  return c;
}

function lattice(w, h, fill) {
  /**
   * Builds a lattice with chosen cell values.
   *
   * @param {number} w Columns.
   * @param {number} h Rows.
   * @param {(x: number, y: number) => number} fill Value (0-3) for each cell.
   * @returns {object} A lattice shaped like initGame's, with correct counts.
   *
   * Structure:
   * Fills the cells from fill, then tallies them with recount.
   */
  const cells = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cells[y * w + x] = fill(x, y);
  const g = { w, h, cells, counts: [0, 0, 0, 0] };
  g.counts = recount(g);
  return g;
}

test('rps: beats is cyclic, never reflexive, and empty never plays', () => {
  assert.ok(beats(1, 2) && beats(2, 3) && beats(3, 1));
  assert.ok(!beats(2, 1) && !beats(3, 2) && !beats(1, 3));
  for (let a = 0; a <= 3; a++) {
    assert.ok(!beats(a, a));
    assert.ok(!beats(0, a) && !beats(a, 0));
  }
});

test('rps: initGame repeats for a seed and counts always match the cells', () => {
  const a = initGame(40, 30, mulberry32(8));
  const b = initGame(40, 30, mulberry32(8));
  assert.deepEqual(a.cells, b.cells);
  assert.equal(a.counts.reduce((t, c) => t + c, 0), 1200);
  const rng = mulberry32(8);
  for (let i = 0; i < 50; i++) stepGame(a, rng, 1200);
  assert.deepEqual(a.counts, recount(a));
  assert.ok(initGame(10, 10, rng, 1).cells.every((v) => v === 0));
  assert.ok(initGame(10, 10, rng, 0).cells.every((v) => v > 0));
});

test('rps entropy: one species is 0, all eight block signatures evenly is 1', () => {
  assert.equal(boundaryEntropy(lattice(8, 8, () => 2)), 0);
  //block m (0-7) holds exactly the species in the bits of m
  const g = lattice(16, 2, (x, y) => {
    const list = [1, 2, 3].filter((s) => (x >> 1) & (1 << (s - 1)));
    return list[((y * 2) + (x & 1)) % Math.max(1, list.length)] ?? 0;
  });
  assert.ok(Math.abs(boundaryEntropy(g) - 1) < 1e-12);
  assert.equal(boundaryEntropy(lattice(1, 1, () => 1)), 0);
  const s = initGame(64, 48, mulberry32(2));
  const rng = mulberry32(2);
  for (let i = 0; i < 100; i++) {
    stepGame(s, rng, 64 * 48, { eps: 0.8 });
    const H = boundaryEntropy(s);
    assert.ok(H >= 0 && H <= 1);
  }
});

test('rps extremes: pure swapping keeps counts, frozen rates change nothing, tiny grids work', () => {
  const rng = mulberry32(6);
  const g = initGame(30, 20, rng);
  const counts = [...g.counts];
  stepGame(g, rng, 6000, { sigma: 0, mu: 0, eps: 1 });
  assert.deepEqual(g.counts, counts);
  assert.deepEqual(recount(g), counts);
  const full = initGame(30, 20, rng, 0);
  const before = Uint8Array.from(full.cells);
  stepGame(full, rng, 6000, { sigma: 0, mu: 1, eps: 0 });
  assert.deepEqual(full.cells, before);
  stepGame(full, rng, 0);
  assert.deepEqual(full.cells, before);
  for (const [w, h] of [[1, 1], [2, 2], [1, 5]]) {
    const t = initGame(w, h, rng);
    stepGame(t, rng, 1000, { eps: 5 });
    assert.deepEqual(t.counts, recount(t));
  }
});

test('rps breaking: bad rates throw, zero rates and empty lattices stay put', () => {
  const rng = mulberry32(1);
  const g = initGame(10, 10, rng);
  assert.throws(() => stepGame(g, rng, 10, { sigma: -1 }), RangeError);
  assert.throws(() => stepGame(g, rng, 10, { eps: NaN }), RangeError);
  const before = Uint8Array.from(g.cells);
  stepGame(g, rng, 1000, { sigma: 0, mu: 0, eps: 0 });
  assert.deepEqual(g.cells, before);
  const empty = initGame(10, 10, rng, 1);
  stepGame(empty, rng, 10000);
  assert.deepEqual(empty.counts, [100, 0, 0, 0]);
  assert.ok(extinct(empty));
});

test('rps interplay: with only two species the prey dies out', () => {
  const rng = mulberry32(3);
  const g = lattice(20, 20, () => 1 + Math.floor(rng() * 2));
  assert.ok(extinct(g));
  for (let i = 0; i < 400 && g.counts[2] > 0; i++) stepGame(g, rng, 400);
  assert.equal(g.counts[2], 0);
  assert.equal(g.counts[3], 0);
  assert.ok(g.counts[1] > 0);
  assert.ok(!extinct(initGame(20, 20, mulberry32(3))));
});

test('rps module: dt 0 is a no-op, extinction reseeds after the hold', () => {
  const s = rps.init(400, 120, 5);
  const before = Uint8Array.from(s.game.cells);
  rps.step(s, 0);
  rps.step(s, -1);
  assert.deepEqual(s.game.cells, before);
  rps.step(s, 1e6);
  assert.equal(s.frame, 1);
  s.game = lattice(s.gw, s.gh, () => 1);
  const dead = s.game;
  for (let i = 0; i < 70 && s.game === dead; i++) rps.step(s, 1 / 60);
  assert.notEqual(s.game, dead);
  assert.ok(!extinct(s.game));
  assert.equal(s.history.length, 1);
});

test('rps module: entropy history is bounded and sampled every 10 frames', () => {
  const s = rps.init(400, 300, 2);
  assert.equal(s.history.length, 1);
  for (let i = 0; i < 20; i++) rps.step(s, 1 / 60);
  assert.equal(s.history.length, 3);
  s.history = new Array(120).fill(0.5);
  for (let i = 0; i < 20; i++) rps.step(s, 1 / 60);
  assert.equal(s.history.length, 120);
  assert.notEqual(s.history[119], 0.5);
  assert.ok(rps.STILL_STEPS > 0);
});

test('rps draw: covers the lattice area, draws the strip only when tall enough', () => {
  for (const [w, h, strip] of [[1, 1, 0], [400, 300, 36]]) {
    const s = rps.init(w, h, 2);
    rps.step(s, 1 / 60);
    const { ctx, calls } = fakeCtx();
    rps.draw(ctx, s);
    const blit = calls.find((c) => c[0] === 'drawImage');
    assert.deepEqual(blit[1].slice(1), [0, 0, w, h - strip]);
    const text = calls.find((c) => c[0] === 'fillText');
    assert.equal(Boolean(text), strip > 0);
    if (text) assert.match(text[1][0], /^H_b \d\.\d\d$/);
  }
});
