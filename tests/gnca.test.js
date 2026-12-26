//tests for the gnca card (site/js/projects/gnca.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../site/js/lib/rng.js';
import {
  makeGraph, neighbourMean, trueRule, learnedRule, paramsAt, mse,
  init, tick, step, draw, STILL_STEPS,
} from '../site/js/projects/gnca.js';
import { fakeCtx } from './helpers.js';

const TRUE = { a: 0.29, b: 0.635 };
const START = { a: 0.05, b: 0.95 };

test('makeGraph: symmetric, no self-loops, every node linked, repeatable', () => {
  const g = makeGraph(40, 3, mulberry32(1));
  g.nbr.forEach((list, i) => {
    assert.ok(list.length >= 3);
    assert.ok(!list.includes(i));
    for (const j of list) assert.ok(g.nbr[j].includes(i));
  });
  for (let i = 0; i < 40; i++) assert.ok(g.x[i] >= 0 && g.x[i] < 1 && g.y[i] >= 0 && g.y[i] < 1);
  assert.deepEqual(makeGraph(40, 3, mulberry32(1)), g);
});

test('makeGraph: extremes n = 1, 2, 500 and k >= n - 1 do not throw', () => {
  assert.deepEqual(makeGraph(1, 3, mulberry32(1)).nbr, [[]]);
  assert.deepEqual(makeGraph(2, 3, mulberry32(1)).nbr, [[1], [0]]);
  const full = makeGraph(6, 99, mulberry32(2));
  assert.ok(full.nbr.every((l) => l.length === 5));
  const big = makeGraph(500, 3, mulberry32(3));
  assert.ok(big.nbr.every((l) => l.length >= 3));
});

test('neighbourMean: in [0, 1], and 0 (not NaN) for an isolated node', () => {
  const m = neighbourMean(Float32Array.from([1, 0, 1, 1]), [[1, 2], [0], [0, 1, 3], []]);
  assert.deepEqual([...m], [0.5, 1, 2 / 3, 0].map(Math.fround));
});

test('learnedRule: stays in (0, 1) and, once trained, matches the true rule away from the edges', () => {
  for (let m = -1; m <= 2; m += 0.01) {
    const v = learnedRule(m, START.a, START.b);
    assert.ok(v > 0 && v < 1);
    const end = paramsAt(24, START, TRUE);
    if (Math.abs(m - TRUE.a) >= 0.05 && Math.abs(m - TRUE.b) >= 0.05) {
      assert.ok(Math.abs(learnedRule(m, end.a, end.b) - trueRule(m, TRUE.a, TRUE.b)) < 0.1, `m=${m}`);
    }
  }
  assert.ok(Number.isFinite(learnedRule(1e9, 0, 1)) && Number.isFinite(learnedRule(-1e9, 0, 1)));
});

test('paramsAt: starts at the guess, moves monotonically to the truth, ignores negative epochs', () => {
  assert.deepEqual(paramsAt(0, START, TRUE), START);
  assert.deepEqual(paramsAt(-5, START, TRUE), START);
  let prev = START;
  for (let e = 1; e <= 60; e++) {
    const p = paramsAt(e, START, TRUE);
    assert.ok(p.a >= prev.a && p.a <= TRUE.a && p.b <= prev.b && p.b >= TRUE.b);
    prev = p;
  }
  assert.ok(Math.abs(paramsAt(1e6, START, TRUE).a - TRUE.a) < 1e-12);
});

test('mse: basic values and empty arrays', () => {
  assert.equal(mse([1, 0], [0, 0]), 0.5);
  assert.equal(mse([], []), 0);
});

test('tick: an all-dead or all-live graph is reseeded at once', () => {
  for (const v of [0, 1]) {
    const st = init(400, 300, 5);
    st.s.fill(v);
    tick(st);
    const live = st.s.reduce((a, b) => a + b, 0) / st.s.length;
    assert.ok(live > 0 && live < 1, `start ${v}: live ${live}`);
  }
});

test('learning: loss over the last epochs is far below the first epochs', () => {
  let early = 0;
  let late = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const st = init(400, 300, seed);
    const loss = [];
    for (let e = 0; e < 24; e++) {
      tick(st);
      loss.push(st.loss.at(-1));
    }
    early += loss.slice(0, 5).reduce((a, b) => a + b);
    late += loss.slice(19).reduce((a, b) => a + b);
  }
  assert.ok(late < early / 10, `early ${early} late ${late}`);
});

test('step: 5000 frames with dt 0 or 10 s never produce NaN, and the scene restarts on a new graph', () => {
  for (const dt of [0, 10]) {
    const st = init(400, 300, 7);
    const x0 = st.g.x[0];
    for (let k = 0; k < 5000; k++) {
      step(st, dt);
      assert.ok(!st.s.some(Number.isNaN));
    }
    assert.ok(st.seed > 7 && st.g.x[0] !== x0);
  }
});

test('draw: paints the full canvas first and never throws, at any size or phase', () => {
  for (const [w, h] of [[1, 1], [360, 270]]) {
    const st = init(w, h, 2);
    for (const n of [0, 10, 30, 2000]) {
      for (let k = 0; k < n; k++) step(st, 1 / 60);
      const { ctx, calls } = fakeCtx();
      draw(ctx, st);
      assert.deepEqual(calls.find((c) => c[0] === 'fillRect'), ['fillRect', [0, 0, w, h]]);
    }
  }
  assert.ok(STILL_STEPS > 0 && STILL_STEPS < 1080);
});
