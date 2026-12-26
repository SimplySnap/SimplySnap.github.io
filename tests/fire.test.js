//tests for the fire agency card animation (site/js/projects/fire.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../site/js/lib/rng.js';
import * as fire from '../site/js/projects/fire.js';

const [BARE, FUEL, BURN, BURNT, WET] = [0, 1, 2, 3, 4];
const CALM = { x: 0, y: 0 };

function count(g, state) {
  /**
   * Counts the cells of a grid in one state.
   *
   * @param {{cells: Uint8Array}} g The grid.
   * @param {number} state The cell state to count.
   * @returns {number} Number of matching cells.
   *
   * Structure:
   * One pass over the cell array.
   */
  return g.cells.reduce((n, c) => n + (c === state), 0);
}

function lightCentre(w, h) {
  /**
   * Makes an all-fuel grid with one burning cell in the middle.
   *
   * @param {number} w Width in cells.
   * @param {number} h Height in cells.
   * @returns {object} The grid.
   *
   * Structure:
   * Builds a grid with fuel chance 1, then lights the centre cell with a full timer.
   */
  const g = fire.initGrid(w, h, mulberry32(1), 1);
  const c = Math.floor(h / 2) * w + Math.floor(w / 2);
  g.cells[c] = BURN;
  g.timer[c] = 5;
  return g;
}

test('basic: grids repeat for a seed and hold about 85% fuel', () => {
  const a = fire.initGrid(60, 45, mulberry32(7));
  const b = fire.initGrid(60, 45, mulberry32(7));
  assert.deepEqual(a.cells, b.cells);
  assert.ok(Math.abs(count(a, FUEL) / a.cells.length - 0.85) < 0.03);
});

test('basic: with spread chance 1 the fire grows in exact diamond rings', () => {
  const g = lightCentre(21, 21);
  for (let t = 1; t <= 4; t++) {
    const burning = fire.stepFire(g, CALM, mulberry32(1), 1, 0);
    assert.equal(burning, 2 * t * t + 2 * t + 1);
    for (let i = 0; i < g.cells.length; i++) {
      const d = Math.abs((i % 21) - 10) + Math.abs(Math.floor(i / 21) - 10);
      assert.equal(g.cells[i] === BURN, d <= t);
    }
  }
});

test('extremes: no fuel never burns, full fuel burns out in bounded time, 1x1 is safe', () => {
  const rng = mulberry32(2);
  const bare = fire.initGrid(30, 20, rng, 0);
  assert.equal(fire.ignite(bare, rng, 5), 0);
  assert.equal(fire.stepFire(bare, CALM, rng), 0);
  assert.equal(count(bare, BARE), 600);
  const full = lightCentre(40, 30);
  let ticks = 0;
  while (fire.stepFire(full, CALM, rng, 1, 0) > 0) ticks++;
  assert.ok(ticks <= 40 + 30 + 5);
  assert.equal(count(full, BURNT), 1200);
  const tiny = fire.initGrid(1, 1, rng, 1);
  assert.equal(fire.ignite(tiny, rng, 3), 0);
  assert.equal(fire.stepFire(tiny, CALM, rng), 0);
  assert.deepEqual(fire.frontCells(tiny), []);
});

test('breaking: empty inputs, extra targets and bad dt are handled', () => {
  const units = [{ x: 0, y: 0 }, { x: 5, y: 5 }];
  assert.deepEqual([...fire.assignUnits(units, [])], [-1, -1]);
  const many = [{ x: 1, y: 1 }, { x: 9, y: 9 }, { x: 4, y: 4 }];
  const a = fire.assignUnits(units, many);
  assert.ok([...a].every((j) => j >= 0) && a[0] !== a[1]);
  assert.deepEqual([...fire.assignUnits([...units, { x: 3, y: 3 }], [{ x: 2, y: 2 }])].filter((j) => j >= 0), [0]);
  assert.deepEqual(fire.pickTargets([], 6), []);
  assert.equal(fire.pickTargets(many, 99).length, 3);
  assert.deepEqual(fire.pickTargets(many, 0), []);
  for (const dt of [NaN, -1, 0]) {
    const u = { x: 1, y: 2, a: 0 };
    fire.moveUnit(u, 30, 30, dt);
    assert.deepEqual(u, { x: 1, y: 2, a: 0 });
  }
  const s = fire.init(400, 300, 3);
  const snap = JSON.stringify([s.acc, s.tick, s.units, [...s.g.cells]]);
  for (const dt of [0, NaN, -2]) fire.step(s, dt);
  assert.equal(JSON.stringify([s.acc, s.tick, s.units, [...s.g.cells]]), snap);
  fire.step(s, 1e9);
  assert.equal(s.tick, 10);
});

test('interplay: greedy matching is one-to-one and no worse than the naive order', () => {
  const units = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
  const targets = [{ x: 0, y: 9 }, { x: 1, y: 1 }, { x: 9, y: 1 }];
  const a = fire.assignUnits(units, targets);
  assert.equal(new Set(a).size, 3);
  const [greedy, naive] = [a, [0, 1, 2]].map((m) => units.reduce((d, u, i) => d + Math.hypot(u.x - targets[m[i]].x, u.y - targets[m[i]].y), 0));
  assert.ok(greedy <= naive);
  const picks = fire.pickTargets(Array.from({ length: 20 }, (_, i) => ({ x: i, y: 0 })), 2, { x: 1, y: 0 });
  assert.deepEqual(picks, [{ x: 19, y: 0 }, { x: 0, y: 0 }]);
});

test('interplay: suppressed cells turn wet and never reignite', () => {
  const g = lightCentre(21, 21);
  for (let t = 0; t < 2; t++) fire.stepFire(g, CALM, mulberry32(1), 1, 0);
  fire.suppress(g, 10, 10, 3);
  for (let y = 0; y < 21; y++) {
    for (let x = 0; x < 21; x++) {
      if (Math.hypot(x - 10, y - 10) <= 3) assert.equal(g.cells[y * 21 + x], WET);
    }
  }
  while (fire.stepFire(g, CALM, mulberry32(1), 1, 0) > 0);
  assert.equal(count(g, BURN), 0);
  assert.ok(count(g, WET) >= 29);
});

test('interplay: units cut the burnt area compared with no units on the same seed', () => {
  const [helped, alone] = [fire.init(400, 300, 4), fire.init(400, 300, 4)];
  alone.units = [];
  for (let i = 0; i < 60 * 15; i++) [helped, alone].forEach((s) => fire.step(s, 1 / 60));
  assert.ok(count(helped.g, BURNT) + count(helped.g, BURN) < count(alone.g, BURNT) + count(alone.g, BURN));
});

test('interplay: burnt and wet ground regrows into fuel, bare ground stays bare', () => {
  const g = fire.initGrid(20, 20, mulberry32(5));
  g.cells.forEach((c, i) => { if (c === FUEL) g.cells[i] = i % 2 ? BURNT : WET; });
  const bare = count(g, BARE);
  const rng = mulberry32(6);
  for (let i = 0; i < 3000; i++) fire.regrow(g, rng);
  assert.equal(count(g, BARE), bare);
  assert.equal(count(g, FUEL), 400 - bare);
});

test('module: detection makes the plan in the same step, then the fire ends and restarts', () => {
  const s = fire.init(400, 300, 1);
  let i = 0;
  while (!s.detected && i++ < 600) fire.step(s, 1 / 60);
  assert.ok(s.detected && s.burning >= 28);
  assert.ok(s.targets.length > 0 && [...s.assign].some((j) => j >= 0));
  while (s.burning > 0 && i++ < 3600) fire.step(s, 1 / 60);
  assert.equal(s.burning, 0);
  while (s.burning === 0 && i++ < 3600) fire.step(s, 1 / 60);
  assert.ok(s.burning > 0 && !s.detected);
});
