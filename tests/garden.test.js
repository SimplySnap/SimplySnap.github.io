//tests for the native plant restoration card (site/js/projects/garden.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../site/js/lib/rng.js';
import { YEAR, seasonAt, bloomAt, spreadSumac, replant, flowers, init, step, draw } from '../site/js/projects/garden.js';
import { fakeCtx, assertFinite } from './helpers.js';

function count(slots, kind) {
  /**
   * Counts the slots holding one plant kind.
   *
   * @param {{kind: string}[]} slots Garden slots.
   * @param {string} kind Kind to count.
   * @returns {number} How many slots hold it.
   *
   * Structure:
   * Filters and takes the length.
   */
  return slots.filter((s) => s.kind === kind).length;
}

function line(n) {
  /**
   * Builds a row of poppies with sumac in the first slot.
   *
   * @param {number} n Number of slots.
   * @returns {{kind: string, g: number}[]} The slots.
   *
   * Structure:
   * Array.from with slot 0 set to sumac.
   */
  return Array.from({ length: n }, (_, i) => ({ kind: i === 0 ? 'sumac' : 'poppy', g: 1 }));
}

test('seasonAt: phase boundaries are exact and the year wraps', () => {
  assert.deepEqual(seasonAt(0), seasonAt(YEAR));
  assert.equal(seasonAt(0).phase, 'grow');
  assert.equal(seasonAt(YEAR * 0.2 - 1).phase, 'grow');
  assert.equal(seasonAt(YEAR * 0.2).phase, 'bloom');
  assert.equal(seasonAt(YEAR * 0.6).phase, 'invade');
  assert.equal(seasonAt(YEAR * 0.8).phase, 'remove');
  assert.equal(seasonAt(YEAR * 0.95).phase, 'dormant');
  assert.equal(seasonAt(YEAR - 1).phase, 'dormant');
  assert.equal(seasonAt(-1).phase, 'dormant');
  assert.equal(seasonAt(1e9 * YEAR + 5).t, 5 / YEAR);
});

test('bloomAt: closed outside summer, fully open mid-summer', () => {
  assert.equal(bloomAt(0), 0);
  assert.equal(bloomAt(0.19), 0);
  assert.equal(bloomAt(0.4), 1);
  assert.equal(bloomAt(0.6), 0);
  assert.equal(bloomAt(0.9), 0);
});

test('spreadSumac: p=0 changes nothing, p=1 takes one slot per side per round', () => {
  const rng = mulberry32(1);
  const a = line(12);
  const before = JSON.stringify(a);
  for (let r = 0; r < 20; r++) spreadSumac(a, rng, 0);
  assert.equal(JSON.stringify(a), before);
  const b = line(12);
  spreadSumac(b, rng, 1);
  assert.equal(count(b, 'sumac'), 2);
  for (let r = 0; r < 10; r++) spreadSumac(b, rng, 1);
  assert.equal(count(b, 'sumac'), 12);
  const one = spreadSumac([{ kind: 'sumac', g: 1 }], rng, 1);
  assert.equal(one.length, 1);
  const none = spreadSumac(line(5).map((s) => ({ ...s, kind: 'sage' })), rng, 1);
  assert.equal(count(none, 'sumac'), 0);
});

test('replant: fills every empty slot and tops milkweed up first', () => {
  const rng = mulberry32(2);
  const slots = Array.from({ length: 10 }, () => ({ kind: 'empty', g: 0 }));
  replant(slots, rng, 4);
  assert.equal(count(slots, 'empty'), 0);
  assert.ok(count(slots, 'milkweed') >= 4);
  assert.ok(slots.every((s) => s.g > 0 && s.g < 0.5));
  assert.equal(replant([{ kind: 'empty', g: 0 }], rng, 4)[0].kind, 'milkweed');
  assert.deepEqual(replant([], rng), []);
});

test('flowers: no targets outside bloom, never sumac, filters kinds', () => {
  const slots = [{ kind: 'milkweed', g: 1 }, { kind: 'sumac', g: 1 }, { kind: 'sage', g: 1 }, { kind: 'poppy', g: 0.2 }];
  assert.deepEqual(flowers(slots, ['milkweed', 'sage', 'poppy', 'sumac'], 0.4), [0, 2]);
  assert.deepEqual(flowers(slots, ['milkweed'], 0.4), [0]);
  assert.deepEqual(flowers(slots, ['milkweed'], 0.1), []);
  assert.deepEqual(flowers(slots, ['milkweed'], 0.7), []);
});

test('three years: invariants for plants, sumac removal and visitors', () => {
  const w = 400, h = 300;
  const st = init(w, h, 5);
  let maxSumac = 0;
  for (let i = 0; i < 3 * YEAR; i++) {
    step(st, 1 / 60);
    const { t, phase } = seasonAt(st.frame);
    assert.equal(st.slots.length, 10);
    maxSumac = Math.max(maxSumac, count(st.slots, 'sumac'));
    if (t >= 0.95) assert.equal(count(st.slots, 'sumac'), 0, `sumac left at t=${t}`);
    if (st.frame % YEAR === YEAR - 1) assert.ok(count(st.slots, 'milkweed') >= 4);
    assert.ok(st.agents.length <= 3);
    if (phase === 'dormant' || phase === 'grow') assert.equal(st.agents.length, 0);
    for (const a of st.agents) {
      assert.ok(a.x >= -40 && a.x <= w + 40 && a.y >= 0 && a.y <= h);
      if (phase !== 'bloom' || a.slot < 0) continue;
      assert.notEqual(st.slots[a.slot].kind, 'sumac');
      if (a.kind === 'monarch' && flowers(st.slots, ['milkweed'], t).length) assert.equal(st.slots[a.slot].kind, 'milkweed');
    }
  }
  assert.ok(maxSumac >= 1, 'sumac should appear each autumn');
  assertFinite(st);
});

test('hummingbird alternates hovering and darting during summer', () => {
  const st = init(400, 300, 8);
  let moves = 0;
  let wasMoving = false;
  let lastX = null;
  for (let i = 0; i < YEAR * 0.6; i++) {
    step(st, 1 / 60);
    const bird = st.agents.find((a) => a.kind === 'hummer');
    if (!bird) continue;
    const moving = lastX !== null && Math.abs(bird.x - lastX) > 0.01;
    if (moving && !wasMoving) moves++;
    wasMoving = moving;
    lastX = bird.x;
  }
  assert.ok(moves >= 5, `darts=${moves}`);
});

test('determinism: same seed same history, other seed differs', () => {
  const a = init(400, 300, 11);
  const b = init(400, 300, 11);
  const c = init(400, 300, 12);
  const histA = [];
  const histC = [];
  for (let i = 0; i < 3 * YEAR; i++) {
    step(a, 1 / 60);
    step(b, 1 / 60);
    step(c, 1 / 60);
    if (i % 200 === 0) {
      histA.push(JSON.stringify(a.slots));
      assert.equal(JSON.stringify(a.slots), JSON.stringify(b.slots));
      histC.push(JSON.stringify(c.slots));
    }
  }
  assert.notDeepEqual(histA, histC);
});

test('breaking inputs: odd dt, 1 slot, 100 slots, zero size', () => {
  const st = init(400, 300, 1);
  for (const dt of [0, -1, 1e9, NaN, Infinity]) step(st, dt);
  assertFinite(st);
  for (const n of [1, 100]) {
    const g = init(300, 200, 4, n);
    for (let i = 0; i < YEAR; i++) step(g, 1 / 60);
    assert.equal(g.slots.length, n);
    assertFinite(g);
  }
  const z = init(0, 0, 1);
  for (let i = 0; i < 600; i++) step(z, 1 / 60);
  assertFinite(z);
});

test('draw: fills the whole card first and draws without errors all year', () => {
  const st = init(400, 300, 6);
  for (let i = 0; i < YEAR; i += 1) {
    step(st, 1 / 60);
    if (i % 100) continue;
    const { ctx, calls } = fakeCtx();
    draw(ctx, st);
    assert.deepEqual(calls[0], ['fillRect', [0, 0, 400, 300]]);
    for (const [, args] of calls) args.forEach((v) => typeof v === 'number' && assert.ok(Number.isFinite(v)));
  }
});
