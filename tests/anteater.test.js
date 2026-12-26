//tests for the hero anteater path in site/js/hero/anteater.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnAnteater, stepAnteater, poseAt } from '../site/js/hero/anteater.js';
import { P, createSim, setTarget, tick } from '../site/js/hero/antsim.js';
import { mulberry32 } from '../site/js/lib/rng.js';

function outside(x, y, gw, gh, m) {
  /**
   * Tells whether a point is at least m cells outside the grid.
   *
   * @param {number} x Point x in cells.
   * @param {number} y Point y in cells.
   * @param {number} gw Grid width.
   * @param {number} gh Grid height.
   * @param {number} m Required gap in cells.
   * @returns {boolean} True if the point is m or more cells beyond some edge.
   *
   * Structure:
   * Checks each of the four edges.
   */
  return x <= -m || y <= -m || x >= gw + m || y >= gh + m;
}

test('path starts and ends off screen (past a body length) and crosses the target at u = 0.5', () => {
  const rng = mulberry32(1);
  for (let k = 0; k < 300; k++) {
    const [gw, gh] = [10 + Math.floor(rng() * 300), 10 + Math.floor(rng() * 300)];
    const [tx, ty] = [rng() * gw, rng() * gh];
    const len = 1 + rng() * 40;
    const e = spawnAnteater(gw, gh, tx, ty, rng, P, len);
    const a = poseAt(e, 0);
    const b = poseAt(e, 1);
    assert.ok(outside(a.x, a.y, gw, gh, len), `start ${a.x},${a.y}`);
    assert.ok(outside(b.x, b.y, gw, gh, len), `end ${b.x},${b.y}`);
    const mid = poseAt(e, 0.5);
    assert.ok(Math.hypot(mid.x - tx, mid.y - ty) < 0.01);
  }
});

test('a crossing through the centre takes 5 to 15 seconds; legs move; done ends it', () => {
  const e = spawnAnteater(288, 180, 144, 90, mulberry32(2), P, 40);
  let pose = null;
  let ticks = 0;
  do {
    pose = stepAnteater(e);
    ticks++;
  } while (!pose.done && ticks < 2000);
  assert.ok(ticks >= 5 * 60 && ticks <= 15 * 60, `ticks=${ticks}`);
  assert.ok(Math.abs(pose.legPhase - ticks * 0.25) < 1e-9);
  assert.equal(stepAnteater(e).done, true);
});

test('heading follows the path and the snout sits 0.55 body lengths ahead', () => {
  const e = spawnAnteater(200, 120, 60, 80, mulberry32(3), P, 30);
  let last = poseAt(e, 0);
  for (let i = 0; i < 200; i++) {
    const p = stepAnteater(e);
    const mx = p.x - last.x;
    const my = p.y - last.y;
    assert.ok(mx * Math.cos(p.ang) + my * Math.sin(p.ang) > 0, 'walks forwards');
    assert.ok(Math.abs(Math.hypot(p.snoutX - p.x, p.snoutY - p.y) - 16.5) < 1e-9);
    last = p;
  }
});

test('extreme inputs: tiny grid, zero length, corner targets, huge speed', () => {
  const rng = mulberry32(4);
  const cases = [
    [1, 1, 0.5, 0.5, 0],
    [1000, 2, 0, 0, 5],
    [50, 50, 50, 50, 200],
    [300, 10, 299.99, 9.99, 1],
  ];
  for (const [gw, gh, tx, ty, len] of cases) {
    const e = spawnAnteater(gw, gh, tx, ty, rng, P, len);
    for (let i = 0; i < 3; i++) {
      const p = stepAnteater(e);
      for (const v of [p.x, p.y, p.ang, p.snoutX, p.snoutY]) assert.ok(Number.isFinite(v));
    }
  }
  const fast = spawnAnteater(100, 100, 50, 50, rng, { EATER_SPEED: 1e9 }, 10);
  assert.equal(stepAnteater(fast).done, true);
});

test('in the sim, the anteater walks through the ant crowd and scatters it', () => {
  const s = createSim({ gw: 120, gh: 80, n: 800, seed: 5 });
  setTarget(s, 70, 30);
  for (let i = 0; i < 400; i++) tick(s);
  s.quiet = P.IDLE;
  tick(s);
  assert.ok(s.eater);
  let closest = Infinity;
  let scared = 0;
  while (s.eater) {
    tick(s);
    if (s.pose) closest = Math.min(closest, Math.hypot(s.pose.snoutX - 70, s.pose.snoutY - 30));
    let c = 0;
    for (let i = 0; i < s.n; i++) if (s.scare[i] > 0) c++;
    scared = Math.max(scared, c);
  }
  assert.ok(closest < 1.5, `snout came within ${closest} of the target`);
  assert.ok(scared > 0.2 * s.n, `${scared} ants fled at once`);
  assert.equal(s.pose, null);
});
