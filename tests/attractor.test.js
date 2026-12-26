//tests for the strange attractor card (site/js/projects/attractor.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../site/js/lib/rng.js';
import { clifford, chaosBox, smoothstep, lerpParams, pickParams, accumulate, toneMap, init, step, draw }
  from '../site/js/projects/attractor.js';
import { colourRamp } from '../site/js/lib/colour.js';
import { fakeCtx, assertFinite } from './helpers.js';

const KNOWN = { a: -1.4, b: 1.6, c: 1.0, d: 0.7 };
const LUT = colourRamp([[0, '#f7e6e8', 0], [1, '#2b1420', 255]]);

function covered(st) {
  /**
   * Gives the share of buffer cells with visible density.
   *
   * @param {{hist: Float32Array}} st Attractor state.
   * @returns {number} Fraction of cells above the transparency cut-off.
   *
   * Structure:
   * Counts cells whose true density (stored value / gain) is over 0.05, divided by the buffer length.
   */
  let n = 0;
  for (const v of st.hist) if (v > 0.05 * st.gain) n++;
  return n / st.hist.length;
}

test('clifford: output stays inside 1+|c| by 1+|d|, even for huge a and b', () => {
  const r = mulberry32(1);
  const o = [0, 0];
  for (let i = 0; i < 100000; i++) {
    const p = { a: 100 * r() - 50, b: 100 * r() - 50, c: 6 * r() - 3, d: 6 * r() - 3 };
    clifford(1e3 * (r() - 0.5), 1e3 * (r() - 0.5), p, o);
    assert.ok(Math.abs(o[0]) <= 1 + Math.abs(p.c) + 1e-12 && Math.abs(o[1]) <= 1 + Math.abs(p.d) + 1e-12);
  }
});

test('chaosBox: a fixed point is rejected, a known attractor gives a sensible box', () => {
  assert.equal(chaosBox({ a: 0, b: 0, c: 0, d: 0 }), null);
  const box = chaosBox(KNOWN);
  assert.ok(box);
  assert.ok(box.x0 < box.x1 && box.x0 >= -2 && box.x1 <= 2);
  assert.ok(box.y0 < box.y1 && box.y0 >= -1.7 && box.y1 <= 1.7);
});

test('smoothstep and lerpParams: ends, clamping, every key blended', () => {
  assert.equal(smoothstep(0), 0);
  assert.equal(smoothstep(1), 1);
  assert.equal(smoothstep(0.5), 0.5);
  assert.equal(smoothstep(-5), 0);
  assert.equal(smoothstep(9), 1);
  const m = lerpParams({ a: 0, b: 2, x0: -1 }, { a: 1, b: 4, x0: 1 }, 0.5);
  assert.deepEqual(m, { a: 0.5, b: 3, x0: 0 });
});

test('pickParams: deterministic, always chaotic, nudged keyframes stay close', () => {
  assert.deepEqual(pickParams(mulberry32(4)), pickParams(mulberry32(4)));
  for (let seed = 0; seed < 50; seed++) {
    const p = pickParams(mulberry32(seed));
    assert.ok(p && chaosBox(p), `seed ${seed}`);
    const q = pickParams(mulberry32(seed + 1000), p, 50);
    if (!q) continue;
    for (const k of ['a', 'b', 'c', 'd']) assert.ok(Math.abs(q[k] - p[k]) <= 0.5 + 1e-12);
    assert.ok(chaosBox(lerpParams(p, q, 0.4)));
  }
  assert.equal(pickParams(mulberry32(1), null, 0), null);
});

test('accumulate: stays inside tiny and huge buffers, ignores bad parameters', () => {
  const p = { ...KNOWN, ...chaosBox(KNOWN) };
  for (const [bw, bh] of [[1, 1], [2000, 2000]]) {
    const st = { hist: new Float32Array(bw * bh), bw, bh, rng: mulberry32(2) };
    accumulate(st, p, 20000);
    let sum = 0;
    for (const v of st.hist) sum += v;
    assert.equal(st.hist.length, bw * bh);
    assert.ok(sum > 0 && sum <= 20000);
  }
  const st = { hist: new Float32Array(100), bw: 10, bh: 10, rng: mulberry32(3) };
  accumulate(st, { ...p, a: NaN }, 1000);
  accumulate(st, { ...p, x1: Infinity }, 1000);
  assert.ok(st.hist.every((v) => v === 0));
  accumulate(st, p, 0);
  assert.ok(st.hist.every((v) => v === 0));
});

test('toneMap: zero ink level and empty buffers do not break', () => {
  const lut = LUT;
  const out = new Uint8ClampedArray(16).fill(9);
  toneMap(new Float32Array(4), 0, lut, out);
  for (let i = 3; i < 16; i += 4) assert.equal(out[i], 0);
  toneMap(new Float32Array([0, 1, 1e6, 1e30]), 0, lut, out);
  assert.equal(out[3], 0);
  assert.equal(out[15], 255);
  assert.ok(out[7] > 0);
});

test('toneMap: a gain-scaled buffer looks the same as the plain one', () => {
  const lut = LUT;
  const r = mulberry32(5);
  const hist = Float32Array.from({ length: 500 }, () => (r() < 0.3 ? 0 : 200 * r() ** 3));
  const a = new Uint8ClampedArray(2000);
  const b = new Uint8ClampedArray(2000);
  toneMap(hist, 60, lut, a);
  toneMap(hist.map((v) => v * 437), 60, lut, b, 437);
  let worst = 0;
  for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
  assert.ok(worst <= 3, `largest channel difference ${worst}`);
});

test('morph: over a full blend the picture never vanishes and keyframes move on', () => {
  const st = init(200, 150, 3);
  const k0 = st.k0;
  let total0 = 0;
  for (const v of st.hist) total0 += v;
  for (let i = 1; i <= 920; i++) {
    step(st, 1 / 60);
    if (i % 60 === 0) assert.ok(covered(st) > 0.02, `step ${i}: ${covered(st)}`);
  }
  assert.notDeepEqual(st.k0, k0);
  let total = 0;
  for (const v of st.hist) total += v / st.gain;
  assert.ok(total > 0.5 * total0 && total < 2 * total0, `fade keeps density level: ${total0} -> ${total}`);
});

test('breaking inputs: odd dt values and draw with a stub canvas', () => {
  const st = init(40, 30, 1);
  for (const dt of [0, -1, 1e9, NaN]) step(st, dt);
  assertFinite(st);
  const { ctx, calls } = fakeCtx();
  draw(ctx, st);
  assert.deepEqual(calls.map(([k, a]) => [k, k === 'drawImage' ? a.slice(1) : a]),
    [['fillRect', [0, 0, 40, 30]], ['drawImage', [0, 0, 40, 32]]], 'whole 4 px cells, last row cut off');
  assert.ok(st.layer.img.data.some((v, i) => i % 4 === 3 && v > 0));
});
