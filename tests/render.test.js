//tests for hero drawing (site/js/hero/render.js) and sizing (site/js/hero/hero.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLut, fillField, drawAnts, drawFood, drawAnteater } from '../site/js/hero/render.js';
import { gridFor } from '../site/js/hero/hero.js';
import { createSim, setTarget, tick } from '../site/js/hero/antsim.js';
import { fakeCtx } from './helpers.js';

const STOPS = [[0, '#f7e6e8'], [0.5, '#d98ca0'], [1, '#6d2443']];

function px(hex) {
  /**
   * Packs a colour the way makeLut does.
   *
   * @param {string} hex Colour as '#rrggbb'.
   * @returns {number} Opaque pixel as an unsigned 32-bit ABGR value.
   *
   * Structure:
   * Reads the three channels and packs alpha 255 in the top byte.
   */
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

class FakePath {
  //stand-in for Path2D that counts segments and keeps every coordinate
  constructor() {
    /**
     * Starts an empty recorded path.
     *
     * @returns {void}
     *
     * Structure:
     * Keeps a segment count and a flat list of coordinates.
     */
    this.moves = 0;
    this.coords = [];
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
}
globalThis.Path2D = FakePath;

test('lut: ends match the palette, every entry is opaque, colour only darkens', () => {
  const lut = makeLut(STOPS);
  assert.equal(lut.length, 256);
  assert.equal(lut[0], px('#f7e6e8'));
  assert.equal(lut[255], px('#6d2443'));
  let last = Infinity;
  for (const v of lut) {
    assert.equal(v >>> 24, 255);
    const sum = (v & 255) + ((v >>> 8) & 255) + ((v >>> 16) & 255);
    assert.ok(sum <= last);
    last = sum;
  }
  const two = makeLut([[0, '#000000'], [1, '#ffffff']]);
  assert.equal(two[0], px('#000000'));
  assert.equal(two[255], px('#ffffff'));
});

test('fillField maps empty, full, huge and broken values safely', () => {
  const lut = makeLut(STOPS);
  const T = Float32Array.from([0, 10, 1e9, NaN, 5]);
  const buf = new Uint32Array(5);
  fillField(buf, T, lut);
  assert.deepEqual([...buf.slice(0, 4)], [lut[0], lut[255], lut[255], lut[0]]);
  assert.equal(buf[4], lut[127]);
});

test('ants are drawn as two batched paths, one dash per ant, all finite', () => {
  const s = createSim({ gw: 60, gh: 40, n: 500, seed: 1 });
  setTarget(s, 30, 20);
  for (let i = 0; i < 400; i++) tick(s);
  const { ctx, calls } = fakeCtx();
  drawAnts(ctx, s, 5);
  const strokes = calls.filter(([k]) => k === 'stroke');
  assert.equal(strokes.length, 2);
  const [hungry, fed] = strokes.map(([, a]) => a[0]);
  let fedCount = 0;
  for (let i = 0; i < s.n; i++) if (s.fed[i] > 0) fedCount++;
  assert.equal(hungry.moves + fed.moves, s.n);
  assert.equal(fed.moves, fedCount);
  assert.ok(fedCount > 0, 'some ants reached the food');
  for (const v of [...hungry.coords, ...fed.coords]) assert.ok(Number.isFinite(v));
  const none = fakeCtx();
  drawAnts(none.ctx, createSim({ gw: 5, gh: 5, n: 0 }), 5);
  assert.equal(none.calls.filter(([k]) => k === 'stroke').length, 2);
});

test('food ring sits on the food with radius FOOD_R cells; touch adds a dot', () => {
  const s = createSim({ gw: 60, gh: 40, n: 0 });
  const { ctx, calls } = fakeCtx();
  drawFood(ctx, s, 5, 0, true);
  const arc = calls.find(([k]) => k === 'arc')[1];
  assert.deepEqual(arc.slice(0, 3), [s.sx * 5, s.sy * 5, s.p.FOOD_R * 5]);
  assert.ok(calls.some(([k]) => k === 'fillRect'));
  const desk = fakeCtx();
  drawFood(desk.ctx, s, 5, 0, false);
  assert.ok(!desk.calls.some(([k]) => k === 'fillRect'));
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
  assert.deepEqual([lap.cell, lap.gw, lap.gh, lap.n], [5, 288, 180, 3629]);
  const phone = gridFor(390, 844, true);
  assert.deepEqual([phone.gw, phone.gh, phone.n], [78, 169, 923]);
  assert.equal(phone.body, 90);
  const big = gridFor(3840, 2160, false);
  assert.ok(big.gw * big.gh < 62000 && big.n === 4000 && big.body === 220);
  assert.equal(gridFor(3840, 2160, true).n, 1500);
  const tiny = gridFor(1, 1, false);
  assert.deepEqual([tiny.gw, tiny.gh, tiny.n], [1, 1, 600]);
  const sim = createSim({ gw: tiny.gw, gh: tiny.gh, n: tiny.n });
  tick(sim);
  assert.ok(sim.x.every((v) => v >= 0 && v < 1));
});
