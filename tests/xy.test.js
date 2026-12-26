//tests for the xy synchrony card animation (site/js/projects/xy.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../site/js/lib/rng.js';
import * as xy from '../site/js/projects/xy.js';

const TAU = 2 * Math.PI;

function stepsToSync(chords, seed, limit = 4000) {
  /**
   * Counts the steps a fresh graph needs to reach r > 0.95 at fixed coupling and low noise.
   *
   * @param {number} chords Chords in the graph.
   * @param {number} seed Seed for the graph and phases.
   * @param {number} [limit=4000] Steps allowed before giving up.
   * @returns {number} Steps taken, or limit when sync never came.
   *
   * Structure:
   * Builds the graph and equal-frequency phases, then steps at K = 1.2, T = 0.02.
   */
  const rng = mulberry32(seed);
  const g = xy.buildGraph(14, chords, rng);
  const { theta, omega } = xy.initPhases(14, rng, 0);
  for (let i = 0; i < limit; i++) {
    if (xy.orderParam(theta) > 0.95) return i;
    xy.stepXY(theta, omega, g, 1.2, 0.02, 1 / 60, rng);
  }
  return limit;
}

test('orderParam: 1 for equal phases, near 0 for even spacing, 0 when empty', () => {
  assert.ok(Math.abs(xy.orderParam([1, 1, 1, 1]) - 1) < 1e-12);
  assert.ok(xy.orderParam(Array.from({ length: 10 }, (_, i) => (i * TAU) / 10)) < 1e-9);
  assert.equal(xy.orderParam([]), 0);
});

test('basic: no noise, fixed coupling and equal frequencies reach r > 0.99', () => {
  const rng = mulberry32(3);
  const g = xy.buildGraph(14, 8, rng);
  const { theta, omega } = xy.initPhases(14, rng, 0);
  for (let i = 0; i < 3000; i++) xy.stepXY(theta, omega, g, 1.2, 0, 1 / 60, rng);
  assert.ok(xy.orderParam(theta) > 0.99);
});

test('spectral: lambda2 is 0 when disconnected, matches the ring and complete graph', () => {
  const ring = xy.buildGraph(10, 0, mulberry32(1));
  assert.ok(Math.abs(xy.fiedler(ring) - (2 - 2 * Math.cos(TAU / 10))) < 1e-4);
  const full = xy.buildGraph(6, 1000, mulberry32(1));
  assert.equal(full.edges.length, 15);
  assert.ok(Math.abs(xy.fiedler(full) - 6) < 1e-6);
  //two separate 5-rings packed into one 10-node graph
  const n = 10;
  const two = { n, A: new Float32Array(n * n), deg: new Uint16Array(n).fill(2), edges: [] };
  for (let i = 0; i < n; i++) {
    const j = i < 5 ? (i + 1) % 5 : 5 + ((i - 4) % 5);
    two.A[i * n + j] = two.A[j * n + i] = 1;
  }
  assert.ok(xy.fiedler(two) < 1e-6);
  assert.equal(xy.fiedler(xy.buildGraph(1, 0, mulberry32(1))), 0);
});

test('spectral: adding chords on a fixed seed never lowers lambda2', () => {
  let last = 0;
  for (let c = 0; c <= 12; c++) {
    const l2 = xy.fiedler(xy.buildGraph(14, c, mulberry32(5)));
    assert.ok(l2 >= last - 1e-3, `chords ${c}: ${l2} < ${last}`);
    last = l2;
  }
});

test('interplay: more chords (bigger lambda2) means faster sync on matched seeds', () => {
  const [few, some, many] = [2, 6, 12].map((c) => Array.from({ length: 12 }, (_, k) => stepsToSync(c, k + 1)).reduce((a, b) => a + b) / 12);
  assert.ok(few > some && some > many, `${few} ${some} ${many}`);
});

test('extremes: n=1, n=2, chord cap, K=0 drift and very high noise', () => {
  const rng = mulberry32(9);
  const one = xy.buildGraph(1, 5, rng);
  assert.equal(one.edges.length, 0);
  const p1 = xy.initPhases(1, rng);
  xy.stepXY(p1.theta, p1.omega, one, 1, 0.1, 1 / 60, rng);
  assert.ok(Math.abs(xy.orderParam(p1.theta) - 1) < 1e-12);
  assert.equal(xy.buildGraph(2, 9, rng).edges.length, 1);
  assert.equal(xy.buildGraph(5, 99, rng).edges.length, 10);
  const g = xy.buildGraph(14, 3, rng);
  const { theta, omega } = xy.initPhases(14, rng);
  const before = Float64Array.from(theta);
  xy.stepXY(theta, omega, g, 0, 0, 0.05, rng);
  theta.forEach((t, i) => assert.ok(Math.abs(t - ((before[i] + 0.05 * omega[i]) % TAU)) < 1e-12));
  let rSum = 0;
  for (let i = 0; i < 2000; i++) {
    xy.stepXY(theta, omega, g, 1.2, 10, 1 / 60, rng);
    rSum += xy.orderParam(theta);
  }
  assert.ok(rSum / 2000 < 0.5);
  assert.equal(xy.couplingAt(-5), 0);
  assert.equal(xy.couplingAt(1e9), 3);
});

test('breaking: zero, NaN and negative dt change nothing; negative K keeps r low; theta stays wrapped', () => {
  const rng = mulberry32(4);
  const g = xy.buildGraph(14, 5, rng);
  const { theta, omega } = xy.initPhases(14, rng);
  const before = Float64Array.from(theta);
  for (const dt of [0, NaN, -1]) xy.stepXY(theta, omega, g, 1, 0.1, dt, rng);
  assert.deepEqual(theta, before);
  let rSum = 0;
  for (let i = 0; i < 3000; i++) {
    xy.stepXY(theta, omega, g, -1.5, 0.01, i % 2 ? 1e6 : 1 / 60, rng);
    if (i >= 1000) rSum += xy.orderParam(theta);
    for (const t of theta) assert.ok(t >= 0 && t < TAU);
  }
  assert.ok(rSum / 2000 < 0.5);
  const s = xy.init(400, 300, 2);
  const snap = JSON.stringify([s.t, [...s.theta]]);
  for (const dt of [0, NaN, -3]) xy.step(s, dt);
  assert.equal(JSON.stringify([s.t, [...s.theta]]), snap);
});

test('module: episodes end after sync, then restart with the next chord count', () => {
  const s = xy.init(400, 300, 2);
  const first = s.g.edges.length;
  let maxR = 0;
  for (let i = 0; i < 60 * 40 && s.episode === 1; i++) {
    xy.step(s, 1 / 60);
    maxR = Math.max(maxR, s.r);
  }
  assert.equal(s.episode, 2);
  assert.ok(maxR > 0.98);
  assert.ok(s.t < 0.1);
  assert.notEqual(s.g.edges.length, first);
});
