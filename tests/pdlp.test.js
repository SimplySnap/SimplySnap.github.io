//tests for the pdlp card (site/js/projects/pdlp.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../site/js/lib/rng.js';
import {
  makeLP, clipPolygon, lpOptimum, stepSizes, pdhgStep, fitness, castNet, evolve,
  init, step, draw, STILL_STEPS,
} from '../site/js/projects/pdlp.js';
import { fakeCtx } from './helpers.js';

function dist(p, q) {
  /**
   * Distance between two 2D points.
   *
   * @param {number[]} p First point.
   * @param {number[]} q Second point.
   * @returns {number} The Euclidean distance.
   *
   * Structure:
   * Math.hypot of the coordinate differences.
   */
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
}

function solve(lp, x, iters) {
  /**
   * Runs PDHG from a start point with zero duals.
   *
   * @param {object} lp The program.
   * @param {number[]} x Start point.
   * @param {number} iters Iterations to run.
   * @returns {{x: number[], y: number[]}} The last iterate.
   *
   * Structure:
   * Takes the module's step sizes and calls pdhgStep iters times.
   */
  const { tau, sigma } = stepSizes(lp.A);
  let it = { x, y: lp.A.map(() => 0) };
  for (let k = 0; k < iters; k++) it = pdhgStep(lp, it.x, it.y, tau, sigma);
  return it;
}

function cross(o, a, b) {
  /**
   * Gives the z part of the cross product (a - o) x (b - o).
   *
   * @param {number[]} o Origin point.
   * @param {number[]} a First point.
   * @param {number[]} b Second point.
   * @returns {number} Positive for a left turn, negative for a right turn.
   *
   * Structure:
   * One 2x2 determinant.
   */
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

test('makeLP: centre is feasible and the region is a convex polygon', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const lp = makeLP(mulberry32(seed));
    lp.A.forEach((a, i) => assert.ok(a[0] * 0.5 + a[1] * 0.5 <= lp.b[i]));
    const poly = clipPolygon(lp.A, lp.b);
    assert.ok(poly.length >= 3);
    const n = poly.length;
    const signs = poly.map((p, k) => Math.sign(cross(p, poly[(k + 1) % n], poly[(k + 2) % n])));
    assert.ok(signs.every((s) => s >= 0) || signs.every((s) => s <= 0), `seed ${seed}`);
  }
});

test('clipPolygon: no constraints gives the box; infeasible programs give nothing', () => {
  assert.equal(clipPolygon([], []).length, 4);
  assert.deepEqual(clipPolygon([[1, 0]], [-0.5]), []);
  assert.deepEqual(clipPolygon([[1, 0], [-1, 0]], [0.3, -0.6]), []);
});

test('lpOptimum: one half-plane puts the optimum on the box, and PDHG finds it', () => {
  const lp = { A: [[1, 1].map((v) => v / Math.SQRT2)], b: [0.5], c: [-0.6, -0.8] };
  const opt = lpOptimum(lp, clipPolygon(lp.A, lp.b));
  assert.ok(dist(opt.x, [0, Math.SQRT2 / 2]) < 1e-12);
  assert.ok(dist(solve(lp, [0.9, 0.1], 6000).x, opt.x) < 1e-6);
});

test('lpOptimum: cost along a constraint normal picks a vertex on that edge', () => {
  const lp = makeLP(mulberry32(3));
  lp.c = [-lp.A[0][0], -lp.A[0][1]];
  const opt = lpOptimum(lp, clipPolygon(lp.A, lp.b));
  assert.ok(Math.abs(lp.A[0][0] * opt.x[0] + lp.A[0][1] * opt.x[1] - lp.b[0]) < 1e-9);
});

test('stepSizes: tau * sigma * ||A||^2 < 1, also for zero and huge A', () => {
  for (const A of [makeLP(mulberry32(1)).A, makeLP(mulberry32(2), 20).A, [[0, 0]], [[1e6, 0]]]) {
    const { tau, sigma } = stepSizes(A);
    assert.ok(Number.isFinite(tau) && tau > 0);
    //spectral norm squared: largest eigenvalue of the 2x2 matrix A^T A
    let p = 0, q = 0, r = 0;
    for (const a of A) { p += a[0] * a[0]; q += a[0] * a[1]; r += a[1] * a[1]; }
    const l = (p + r) / 2 + Math.sqrt(((p - r) / 2) ** 2 + q * q);
    assert.ok(tau * sigma * l < 1);
  }
});

test('pdhgStep: x stays in the box and y stays non-negative, even from wild starts', () => {
  const lp = makeLP(mulberry32(9));
  const { tau, sigma } = stepSizes(lp.A);
  let it = { x: [50, -50], y: lp.A.map(() => 1e3) };
  for (let k = 0; k < 3000; k++) {
    it = pdhgStep(lp, it.x, it.y, tau, sigma);
    assert.ok(it.x.every((v) => v >= 0 && v <= 1));
    assert.ok(it.y.every((v) => v >= 0 && Number.isFinite(v)));
  }
});

test('pdhg: converges to the exact optimal vertex from many starts (10 programs x 20 starts)', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const r = mulberry32(seed);
    const lp = makeLP(r);
    const opt = lpOptimum(lp, clipPolygon(lp.A, lp.b));
    for (let k = 0; k < 20; k++) {
      const x = solve(lp, [r(), r()], 6000).x;
      assert.ok(dist(x, opt.x) < 1e-8, `seed ${seed} start ${k}: ${dist(x, opt.x)}`);
    }
  }
});

test('pdhg: 20 crowded constraints converge too, only more slowly', () => {
  const lp = makeLP(mulberry32(5), 20);
  const opt = lpOptimum(lp, clipPolygon(lp.A, lp.b));
  const x = solve(lp, [0.5, 0.5], 40000).x;
  assert.ok(dist(x, opt.x) < 1e-4);
  assert.ok(Math.abs(lp.c[0] * x[0] + lp.c[1] * x[1] - opt.val) < 1e-5);
});

test('pdhg: the path spirals (winds around the optimum) before it lands', () => {
  let turns = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const lp = makeLP(mulberry32(seed));
    const opt = lpOptimum(lp, clipPolygon(lp.A, lp.b)).x;
    const { tau, sigma } = stepSizes(lp.A);
    let it = { x: [0.5, 0.5], y: lp.A.map(() => 0) };
    let ang = 0;
    let prev = Math.atan2(0.5 - opt[1], 0.5 - opt[0]);
    for (let k = 0; k < 600 && dist(it.x, opt) > 2e-3; k++) {
      it = pdhgStep(lp, it.x, it.y, tau, sigma);
      const a = Math.atan2(it.x[1] - opt[1], it.x[0] - opt[0]);
      ang += ((a - prev + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
      prev = a;
    }
    if (Math.abs(ang) > Math.PI) turns++;
  }
  assert.ok(turns >= 8, `only ${turns}/20 runs made half a turn`);
});

test('fitness: feasible beats infeasible at equal cost', () => {
  const lp = { A: [[1, 0]], b: [0.5], c: [0, 1] };
  assert.ok(fitness(lp, [0.4, 0.3]) < fitness(lp, [0.6, 0.3]));
  assert.equal(fitness(lp, [0.4, 0.3]), 0.3);
});

test('castNet and evolve: sizes, bounds, determinism and elitism', () => {
  assert.equal(castNet(1, 1, 0.2, 0.8).length, 1);
  const lp = makeLP(mulberry32(4));
  function run(seed) {
    /**
     * Evolves the fishnet for six generations and records the best fitness each time.
     *
     * @param {number} seed Seed for the evolution's random numbers.
     * @returns {number[]} Best fitness after each generation.
     *
     * Structure:
     * Casts a 3x4 net, then evolves it, checking size and bounds on the way.
     */
    const r = mulberry32(seed);
    let pop = castNet(3, 4, 0.1, 0.9);
    const best = [];
    for (let g = 0; g < 6; g++) {
      pop = evolve(pop, lp, r);
      assert.equal(pop.length, 12);
      assert.ok(pop.every((p) => p.x.every((v) => v >= 0 && v <= 1)));
      best.push(fitness(lp, pop[0].x));
    }
    return best;
  }
  const a = run(11);
  assert.deepEqual(a, run(11));
  for (let g = 1; g < a.length; g++) assert.ok(a[g] <= a[g - 1]);
  assert.equal(evolve(castNet(2, 2, 0, 1), lp, mulberry32(1), 0, 10).length, 4);
});

test('step: dt of 0 or 10 s is harmless; scene runs the same frame by frame', () => {
  const a = init(400, 300, 2);
  const b = init(400, 300, 2);
  for (let k = 0; k < 300; k++) {
    step(a, 0);
    step(b, 10);
  }
  assert.deepEqual(a.trail, b.trail);
});

test('scene: fishnet start solves within the cap on >= 90% of 50 seeds, then reseeds', () => {
  let ok = 0;
  for (let seed = 1; seed <= 50; seed++) {
    const s = init(400, 300, seed);
    let k = 0;
    while (!s.hold && k++ < 2000) step(s, 1 / 60);
    if (s.it < 900 && dist(s.cur.x, s.opt.x) < 2e-3) ok++;
    if (seed === 1) {
      for (let j = 0; j < 200; j++) step(s, 1 / 60);
      assert.equal(s.seed, 2);
      assert.ok(s.pop && s.hold === 0);
    }
  }
  assert.ok(ok >= 45, `${ok}/50`);
});

test('draw: paints the full canvas first and never throws, at any size or act', () => {
  for (const [w, h] of [[1, 1], [400, 300]]) {
    const s = init(w, h, 3);
    for (const n of [0, 30, 200, 400]) {
      for (let k = 0; k < n; k++) step(s, 1 / 60);
      const { ctx, calls } = fakeCtx();
      draw(ctx, s);
      assert.deepEqual(calls.find((c) => c[0] === 'fillRect'), ['fillRect', [0, 0, w, h]]);
    }
  }
  assert.ok(STILL_STEPS > 0 && STILL_STEPS < 1000);
});
