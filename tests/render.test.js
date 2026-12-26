//tests for hero drawing (site/js/hero/render.js) and sizing (site/js/hero/hero.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawBackground, drawAnts, drawFood, drawAnteater } from '../site/js/hero/render.js';
import { gridFor } from '../site/js/hero/hero.js';
import { createSim, setTarget, tick } from '../site/js/hero/antsim.js';
import { fakeCtx } from './helpers.js';

class FakePath {
  //stand-in for Path2D that keeps every square, segment count and coordinate
  constructor() {
    /**
     * Starts an empty recorded path.
     *
     * @returns {void}
     *
     * Structure:
     * Keeps a segment count, a flat list of coordinates and a list of squares.
     */
    this.moves = 0;
    this.coords = [];
    this.rects = [];
  }

  moveTo(x, y) {
    /**
     * Records the start of a segment.
     *
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {void}
     *
     * Structure:
     * Counts the segment and stores the point.
     */
    this.moves++;
    this.coords.push(x, y);
  }

  lineTo(x, y) {
    /**
     * Records the end of a segment.
     *
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {void}
     *
     * Structure:
     * Stores the point.
     */
    this.coords.push(x, y);
  }

  rect(x, y, w, h) {
    /**
     * Records one square.
     *
     * @param {number} x Left edge.
     * @param {number} y Top edge.
     * @param {number} w Width.
     * @param {number} h Height.
     * @returns {void}
     *
     * Structure:
     * Stores the four numbers.
     */
    this.rects.push([x, y, w, h]);
  }
}
globalThis.Path2D = FakePath;

test('ants are grid squares in two batched fills, one per ant, all finite', () => {
  const s = createSim({ gw: 60, gh: 40, n: 500, seed: 1 });
  for (let i = 0; i < 500; i++) tick(s);
  const { ctx, calls } = fakeCtx();
  drawAnts(ctx, s, 8);
  const fills = calls.filter(([k]) => k === 'fill');
  assert.equal(fills.length, 2);
  const [hungry, fed] = fills.map(([, a]) => a[0]);
  let fedCount = 0;
  for (let i = 0; i < s.n; i++) if (s.fed[i] > 0) fedCount++;
  assert.equal(hungry.rects.length + fed.rects.length, s.n);
  assert.equal(fed.rects.length, fedCount);
  assert.ok(fedCount > 0, 'some ants reached food');
  for (const [x, y, w, h] of [...hungry.rects, ...fed.rects]) {
    assert.ok(x % 8 === 0 && y % 8 === 0, 'snapped to the grid');
    assert.deepEqual([w, h], [7, 7]);
  }
  const none = fakeCtx();
  drawAnts(none.ctx, createSim({ gw: 5, gh: 5, n: 0 }), 1);
  assert.equal(none.calls.filter(([k]) => k === 'fill').length, 2);
});

test('background covers the grid; food is a 3x3 block per source, the cursor only once placed', () => {
  const s = createSim({ gw: 60, gh: 40, n: 0, params: { FOOD_MIN: 3, FOOD_MAX: 3 } });
  const bg = fakeCtx();
  drawBackground(bg.ctx, s, 8);
  assert.deepEqual(bg.calls.find(([k]) => k === 'fillRect')[1], [0, 0, 480, 320]);
  function blocks() {
    /**
     * Draws the food once and returns the squares it used.
     *
     * @returns {number[][]} The [x, y, w, h] of every square in the food path.
     *
     * Structure:
     * Draws into a fake context and reads the path handed to fill.
     */
    const { ctx, calls } = fakeCtx();
    drawFood(ctx, s, 8, 0);
    return calls.find(([k]) => k === 'fill')[1][0].rects;
  }
  assert.equal(blocks().length, 27);
  setTarget(s, 30, 20);
  const r = blocks();
  assert.equal(r.length, 36);
  assert.deepEqual(r[4], [30 * 8, 20 * 8, 7, 7], 'centre square sits on the cursor cell');
});

test('anteater drawing is balanced, finite and scaled to its body length', () => {
  for (const pose of [
    { x: 10, y: 20, ang: 0.7, legPhase: 3, len: 30 },
    { x: -50, y: 1e4, ang: -3, legPhase: 1e6, len: 0.5 },
  ]) {
    const { ctx, calls } = fakeCtx();
    drawAnteater(ctx, pose, 5);
    assert.equal(calls.filter(([k]) => k === 'save').length, 1);
    assert.equal(calls.filter(([k]) => k === 'restore').length, 1);
    assert.deepEqual(calls.find(([k]) => k === 'scale')[1], [pose.len * 5, pose.len * 5]);
    for (const [, args] of calls) for (const a of args) if (typeof a === 'number') assert.ok(Number.isFinite(a));
    assert.ok(calls.filter(([k]) => k === 'fill').length >= 3);
  }
});

test('gridFor: laptop, phone, 4k, tiny and huge screens', () => {
  const lap = gridFor(1440, 900, false);
  assert.deepEqual([lap.cell, lap.gw, lap.gh, lap.n], [9, 160, 100, 640]);
  const phone = gridFor(390, 844, true);
  assert.deepEqual([phone.cell, phone.gw, phone.gh, phone.n], [8, 49, 106, 300]);
  assert.equal(phone.body, 90);
  const big = gridFor(3840, 2160, false);
  assert.ok(Number.isInteger(big.cell) && big.gw * big.gh < 21000 && big.n === 754 && big.body === 220);
  assert.equal(gridFor(3840, 2160, true).n, 600);
  const tiny = gridFor(1, 1, false);
  assert.deepEqual([tiny.cell, tiny.gw, tiny.gh, tiny.n], [8, 1, 1, 300]);
  const sim = createSim({ gw: tiny.gw, gh: tiny.gh, n: tiny.n });
  tick(sim);
  assert.ok(sim.x.every((v) => v >= 0 && v < 1));
});
