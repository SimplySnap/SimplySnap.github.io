//tests for the hero ant simulation in site/js/hero/antsim.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, createSim, setTarget, stepSource, stepAnts, scatter, tick, rescale, placeFood, pickGoal, nearest, live }
  from '../site/js/hero/antsim.js';

const CHI2_63_99 = 92.01; //chi-square 99% critical value, 63 degrees of freedom
const CURSOR_ONLY = { FOOD_MIN: 0, FOOD_MAX: 0 }; //no fixed food: the cursor food is the only one

function chi2(sim) {
  /**
   * Measures how far the ants are from a uniform spread.
   *
   * @param {object} sim The simulation.
   * @returns {number} Chi-square statistic of ant counts in an 8x8 grid of bins.
   *
   * Structure:
   * Counts ants per bin and sums (count - expected)^2 / expected.
   */
  const bins = new Array(64).fill(0);
  for (let i = 0; i < sim.n; i++) {
    bins[Math.floor((sim.y[i] / sim.gh) * 8) * 8 + Math.floor((sim.x[i] / sim.gw) * 8)]++;
  }
  const e = sim.n / 64;
  return bins.reduce((s, b) => s + ((b - e) * (b - e)) / e, 0);
}

function meanDist(sim, x, y) {
  /**
   * Gives the mean ant distance to a point.
   *
   * @param {object} sim The simulation.
   * @param {number} x Point x in cells.
   * @param {number} y Point y in cells.
   * @returns {number} Mean distance in cells.
   *
   * Structure:
   * Sums the distances of the active ants and divides by their count.
   */
  let d = 0;
  for (let i = 0; i < sim.n; i++) d += Math.hypot(sim.x[i] - x, sim.y[i] - y);
  return d / sim.n;
}

function assertSane(sim) {
  /**
   * Checks that every ant is inside the grid and the field is finite and capped.
   *
   * @param {object} sim The simulation.
   * @returns {void}
   *
   * Structure:
   * Loops over ants and cells and asserts on the first bad value.
   */
  for (let i = 0; i < sim.n; i++) {
    assert.ok(sim.x[i] >= 0 && sim.x[i] < sim.gw && sim.y[i] >= 0 && sim.y[i] < sim.gh, `ant ${i} out`);
    assert.ok(Number.isFinite(sim.h[i]), `ant ${i} heading`);
  }
  for (const v of sim.T) assert.ok(v >= 0 && v <= sim.p.TMAX + 1e-6, `T=${v}`);
}

function run(sim, n) {
  /**
   * Advances a simulation by n ticks.
   *
   * @param {object} sim The simulation.
   * @param {number} n Number of ticks.
   * @returns {object} The simulation.
   *
   * Structure:
   * Calls tick n times.
   */
  for (let i = 0; i < n; i++) tick(sim);
  return sim;
}

test('same seed repeats exactly; a different seed differs', () => {
  const a = run(createSim({ gw: 60, gh: 40, n: 300, seed: 1 }), 300);
  const b = run(createSim({ gw: 60, gh: 40, n: 300, seed: 1 }), 300);
  const c = run(createSim({ gw: 60, gh: 40, n: 300, seed: 2 }), 300);
  assert.deepEqual(a.x, b.x);
  assert.deepEqual(a.y, b.y);
  assert.deepEqual(a.T, b.T);
  assert.notDeepEqual(a.x, c.x);
});

test('start is uniform noise with an empty field and no scent', () => {
  const s = createSim({ gw: 120, gh: 80, n: 3000, seed: 4 });
  assert.ok(chi2(s) < CHI2_63_99, `chi2=${chi2(s)}`);
  assert.ok(s.T.every((v) => v === 0));
  assert.equal(s.gain, 0);
  assert.equal(s.cursor, false);
  assert.ok(s.goal.every((g) => g === -1));
});

test('3 to 5 fixed foods land inside the field, spread apart, the same for the same seed', () => {
  const counts = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const s = createSim({ gw: 180, gh: 110, n: 0, seed });
    const k = s.fx.length - 1;
    counts.add(k);
    assert.ok(k >= P.FOOD_MIN && k <= P.FOOD_MAX, `count ${k}`);
    for (let j = 1; j <= k; j++) {
      assert.ok(s.fx[j] >= 0.1 * 180 && s.fx[j] <= 0.9 * 180 && s.fy[j] >= 0.1 * 110 && s.fy[j] <= 0.9 * 110);
      for (let i = 1; i < j; i++) assert.ok(Math.hypot(s.fx[i] - s.fx[j], s.fy[i] - s.fy[j]) >= 0.2 * 110 - 1e-9);
    }
  }
  assert.deepEqual([...counts].sort(), [3, 4, 5]);
  assert.deepEqual(createSim({ gw: 90, gh: 60, n: 0, seed: 3 }).fx, createSim({ gw: 90, gh: 60, n: 0, seed: 3 }).fx);
  const crowd = createSim({ gw: 5, gh: 5, n: 0, params: { FOOD_MIN: 30, FOOD_MAX: 30 } });
  assert.equal(crowd.fx.length, 31, 'no room to spread: foods still placed, just closer');
  placeFood(crowd);
  assert.equal(crowd.fx.length, 61);
});

test('nearest, live and pickGoal: the cursor food only counts once placed', () => {
  const s = createSim({ gw: 100, gh: 100, n: 0, params: CURSOR_ONLY });
  assert.equal(nearest(s, 50, 50), -1);
  assert.equal(live(s, 0), false);
  assert.equal(live(s, 1), false);
  setTarget(s, 10, 10);
  assert.equal(live(s, 0), true);
  assert.equal(nearest(s, 90, 90), 0);
  assert.equal(pickGoal(s, 0), 0, 'the only food: go back to it');
  s.fx.push(20, 90);
  s.fy.push(10, 90);
  const hits = [0, 0, 0];
  for (let i = 0; i < 3000; i++) hits[pickGoal(s, 0)]++;
  assert.equal(hits[0], 0, 'never the food just eaten at');
  assert.ok(hits[1] > 20 * hits[2], `near ${hits[1]} vs far ${hits[2]}`);
  assert.equal(nearest(s, 85, 85), 2);
});

test('ants shuttle between the foods and build trails along the links', () => {
  const s = createSim({ gw: 120, gh: 80, n: 800, seed: 4, params: { FOOD_MIN: 3, FOOD_MAX: 3, IDLE: Infinity } });
  const visits = new Set();
  for (let t = 0; t < 1200; t++) {
    tick(s);
    for (let i = 0; i < s.n; i++) if (s.goal[i] >= 0) visits.add(s.goal[i]);
  }
  assert.deepEqual([...visits].sort(), [1, 2, 3], 'every food gets visited');
  for (let j = 1; j <= 3; j++) {
    let c = 0;
    for (let i = 0; i < s.n; i++) if (Math.hypot(s.x[i] - s.fx[j], s.y[i] - s.fy[j]) < P.FOOD_R + 2) c++;
    assert.ok(c / s.n <= 0.6, `food ${j} holds ${c} ants: a crowd, not a dot`);
  }
  let link = 0;
  let pairs = 0;
  for (let a = 1; a <= 3; a++) {
    for (let b = a + 1; b <= 3; b++, pairs++) {
      let sum = 0;
      for (let k = 1; k < 20; k++) {
        const x = s.fx[a] + ((s.fx[b] - s.fx[a]) * k) / 20;
        const y = s.fy[a] + ((s.fy[b] - s.fy[a]) * k) / 20;
        let m = 0;
        for (let dy = -4; dy <= 4; dy++) {
          for (let dx = -4; dx <= 4; dx++) m = Math.max(m, s.T[Math.min(79, Math.max(0, (y + dy) | 0)) * 120 + Math.min(119, Math.max(0, (x + dx) | 0))]);
        }
        sum += m / 19;
      }
      link = Math.max(link, sum);
    }
  }
  const mean = s.T.reduce((a, v) => a + v, 0) / s.T.length;
  assert.ok(pairs === 3 && link > 10 * mean, `best link trail ${link} vs field mean ${mean}`);
});

test('trails form out of noise without any scent', () => {
  const s = createSim({ gw: 120, gh: 80, n: 1500, seed: 1, params: { RAMP: Infinity } });
  run(s, 300);
  assert.equal(s.gain, 0);
  assert.ok(chi2(s) > 5 * CHI2_63_99, `chi2=${chi2(s)}`);
});

test('scent pulls ants towards the cursor food', () => {
  function make(KS) {
    /**
     * Builds the test sim with a given scent strength.
     *
     * @param {number} KS Scent strength (0 turns the scent off).
     * @returns {object} A 120x80 sim of 1000 ants and only the cursor food, at (90, 40), with no anteater.
     *
     * Structure:
     * Creates the sim with fixed seed and sets the target.
     */
    const s = createSim({ gw: 120, gh: 80, n: 1000, seed: 3, params: { ...CURSOR_ONLY, KS, IDLE: Infinity } });
    setTarget(s, 90, 40);
    return s;
  }
  const s = make(P.KS);
  const control = make(0);
  const d0 = meanDist(s, 90, 40);
  let d = 0;
  let dc = 0;
  for (let t = 1; t <= 750; t++) {
    tick(s);
    tick(control);
    if (t > 450 && t % 10 === 0) {
      d += meanDist(s, 90, 40) / 30;
      dc += meanDist(control, 90, 40) / 30;
    }
  }
  assert.ok(d < 0.6 * d0, `mean distance ${d0} -> ${d}`);
  assert.ok(d < 0.7 * dc, `scent ${d} vs no scent ${dc}`);
});

test('fed ants lay more trail than hungry ants', () => {
  function total(fed) {
    /**
     * Measures how much trail ants lay in 20 steps.
     *
     * @param {number} fed 1 makes every ant fed, 0 makes every ant hungry.
     * @returns {number} Sum of the field after 20 ant steps, with no decay.
     *
     * Structure:
     * Builds a sim without scent or decay, sets every ant's fed flag, steps, and sums.
     */
    const s = createSim({ gw: 60, gh: 40, n: 500, seed: 5, params: { RAMP: Infinity, DECAY: 1 } });
    s.fed.fill(fed);
    for (let i = 0; i < 20; i++) stepAnts(s);
    return s.T.reduce((a, v) => a + v, 0);
  }
  assert.ok(total(1) > 1.2 * total(0));
});

test('cursor food appears where first placed, then moves at most VMAX per tick to the target', () => {
  const s = createSim({ gw: 120, gh: 80, n: 0 });
  setTarget(s, 60, 40);
  assert.deepEqual([s.fx[0], s.fy[0]], [60, 40]);
  setTarget(s, 5, 75);
  let x = s.fx[0];
  let y = s.fy[0];
  for (let i = 0; i < 900; i++) {
    stepSource(s);
    assert.ok(Math.hypot(s.fx[0] - x, s.fy[0] - y) <= P.VMAX + 1e-9);
    x = s.fx[0];
    y = s.fy[0];
  }
  assert.ok(Math.hypot(s.fx[0] - 5, s.fy[0] - 75) < 1);
});

test('re-targeting is slow: ants follow the new target over seconds, not instantly', () => {
  const s = createSim({ gw: 120, gh: 80, n: 1000, seed: 3, params: { ...CURSOR_ONLY, IDLE: Infinity } });
  setTarget(s, 20, 40);
  run(s, 400);
  setTarget(s, 100, 40);
  run(s, 30);
  const early = s.x.reduce((a, v) => a + v, 0) / s.n;
  assert.ok(early < 60, `after 0.5 s centroid x=${early}`);
  run(s, 570);
  const late = s.x.reduce((a, v) => a + v, 0) / s.n;
  assert.ok(late > 60, `after 10 s centroid x=${late}`);
});

test('idle time spawns the anteater; tiny moves do not count as input', () => {
  const s = createSim({ gw: 60, gh: 40, n: 100 });
  s.gain = 1;
  s.quiet = P.IDLE - 1;
  tick(s);
  assert.equal(s.eater, null);
  tick(s);
  assert.ok(s.eater);
  assert.equal(s.gain, 0);

  const t = createSim({ gw: 60, gh: 40, n: 0 });
  assert.equal(setTarget(t, 30, 20), true, 'placing the cursor food counts as input');
  t.quiet = 100;
  assert.equal(setTarget(t, t.tx + 0.2, t.ty), false);
  assert.equal(t.quiet, 100);
  assert.equal(setTarget(t, t.tx + 1, t.ty), true);
  assert.equal(t.quiet, 0);
});

test('desktop rests after one anteater pass until input; touch loops', () => {
  const params = { IDLE: 60, RAMP: 30, EATER_SPEED: 1 };
  function passes(touch, poke) {
    /**
     * Counts anteater passes over 1000 ticks.
     *
     * @param {boolean} touch True for the touch-screen sim.
     * @param {boolean} poke True to move the target once, at tick 600.
     * @returns {number} How many times an anteater appeared.
     *
     * Structure:
     * Ticks a small sim and counts the ticks where an anteater starts.
     */
    const s = createSim({ gw: 60, gh: 40, n: 100, touch, params });
    let count = 0;
    for (let i = 0; i < 1000; i++) {
      const had = !!s.eater;
      tick(s);
      if (!had && s.eater) count++;
      if (poke && i === 600) setTarget(s, s.tx + 5, s.ty);
    }
    return count;
  }
  assert.equal(passes(false, false), 1);
  assert.equal(passes(false, true), 2);
  assert.ok(passes(true, false) >= 3);
});

test('scatter scares nearby ants, sends them away from the snout, and licks the trail', () => {
  const s = createSim({ gw: 120, gh: 80, n: 3000, seed: 6 });
  s.T.fill(5);
  const hit = scatter(s, 60, 40, 15);
  assert.ok(hit > 50);
  let far = 0;
  for (let i = 0; i < s.n; i++) {
    if (s.scare[i] === 0) continue;
    assert.equal(s.fed[i], 0);
    assert.equal(s.goal[i], -1);
    assert.ok(s.dx[i] >= 0 && s.dx[i] < s.gw && s.dy[i] >= 0 && s.dy[i] < s.gh);
    if ((s.dx[i] - 60) * (s.x[i] - 60) + (s.dy[i] - 40) * (s.y[i] - 40) >= 0) far++;
  }
  assert.ok(far >= 0.9 * hit, `${far}/${hit} on the far side`);
  assert.equal(scatter(s, 60, 40, 15), 0);
  assert.ok(s.T[40 * 120 + 60] < 5 * P.LICK * P.LICK + 1e-6);
  assert.equal(s.T[0], 5);
});

test('scared ants arrive at their destination by the time their timer ends', () => {
  const s = createSim({ gw: 120, gh: 80, n: 2000, seed: 7 });
  scatter(s, 60, 40, 20);
  const hit = [...s.scare.keys()].filter((i) => s.scare[i] > 0);
  const done = new Map();
  for (let t = 0; t < P.SCARE_STEPS; t++) {
    stepAnts(s);
    for (const i of hit) {
      if (s.scare[i] === 0 && !done.has(i)) done.set(i, Math.hypot(s.x[i] - s.dx[i], s.y[i] - s.dy[i]));
    }
  }
  assert.equal(done.size, hit.length);
  for (const d of done.values()) assert.ok(d < 1.5, `arrived ${d} cells away`);
});

test('full cycle: converge, the anteater breaks up the crowd and licks the trail away', () => {
  const s = createSim({ gw: 120, gh: 80, n: 1000, seed: 3, params: CURSOR_ONLY });
  setTarget(s, 60, 40);
  run(s, 600);
  const r = P.EATER_R * 80;
  function near() {
    /**
     * Counts ants close to the target.
     *
     * @returns {number} Ants within 15 cells of (60, 40).
     *
     * Structure:
     * One pass over the ants.
     */
    let c = 0;
    for (let i = 0; i < s.n; i++) if (Math.hypot(s.x[i] - 60, s.y[i] - 40) < 15) c++;
    return c;
  }

  function peak() {
    /**
     * Finds the strongest trail near the target.
     *
     * @returns {number} The largest field value within the anteater's lick radius of (60, 40).
     *
     * Structure:
     * Scans the cells of a small square around the target and keeps the largest in range.
     */
    let m = 0;
    for (let j = 27; j < 54; j++) {
      for (let i = 47; i < 74; i++) if (Math.hypot(i - 60, j - 40) < r) m = Math.max(m, s.T[j * 120 + i]);
    }
    return m;
  }

  const [n0, p0, c0] = [near(), peak(), chi2(s)];
  s.quiet = P.IDLE;
  tick(s);
  assert.ok(s.eater);
  let low = Infinity;
  let licked = Infinity;
  while (s.eater) {
    tick(s);
    low = Math.min(low, chi2(s));
    licked = Math.min(licked, peak());
  }
  assert.ok(near() < 0.5 * n0, `ants near target ${n0} -> ${near()}`);
  assert.ok(licked < 0.3 * p0, `trail peak ${p0} -> ${licked}`);
  assert.ok(low < 0.6 * c0, `clumping ${c0} -> ${low}`);
  assert.equal(s.gain, 0);
});

test('extreme sizes and parameters stay finite and in bounds', () => {
  const cases = [
    { gw: 1, gh: 1, n: 1 },
    { gw: 30, gh: 20, n: 0 },
    { gw: 2, gh: 300, n: 50 },
    ...[{ DECAY: 0 }, { DECAY: 1 }, { DIFF: 0 }, { DIFF: 1 }, { SS: 5 }, { KS: 0 }, { KS: 100 },
      CURSOR_ONLY, { FOOD_MIN: 40, FOOD_MAX: 40 }, { FOOD_R: 0 }, { FOOD_R: 1000 }]
      .map((params) => ({ gw: 40, gh: 30, n: 200, params: { ...params, IDLE: 50 } })),
  ];
  for (const c of cases) {
    const s = createSim({ seed: 9, ...c });
    setTarget(s, c.gw * 0.3, c.gh * 0.6);
    run(s, 300);
    assertSane(s);
  }
});

test('bad input is rejected or clamped', () => {
  assert.throws(() => createSim({ gw: 0, gh: 10, n: 5 }), RangeError);
  assert.throws(() => createSim({ gw: 10, gh: 10, n: -1 }), RangeError);
  assert.throws(() => createSim({ gw: 10, gh: NaN, n: 5 }), RangeError);
  assert.throws(() => rescale(createSim({ gw: 10, gh: 10, n: 5 }), 0, 10), RangeError);
  const s = createSim({ gw: 50, gh: 30, n: 10 });
  const [tx, ty] = [s.tx, s.ty];
  assert.equal(setTarget(s, NaN, 3), false);
  assert.equal(setTarget(s, 3, Infinity), false);
  assert.deepEqual([s.tx, s.ty], [tx, ty]);
  setTarget(s, 1e9, -1e9);
  assert.ok(Math.abs(s.tx - 49.99) < 1e-9 && s.ty === 0);
});

test('stress: random target jumps with anteater passes keep everything valid', () => {
  const s = createSim({ gw: 60, gh: 40, n: 400, seed: 11, params: { IDLE: 100, EATER_SPEED: 0.5 } });
  const r = s.rng;
  let passes = 0;
  for (let t = 0; t < 2000; t++) {
    if (t % 50 === 0 && t % 400 < 200) setTarget(s, r() * 80 - 10, r() * 60 - 10);
    const had = !!s.eater;
    tick(s);
    if (!had && s.eater) passes++;
  }
  assertSane(s);
  assert.ok(passes >= 1);
});

test('rescale keeps ants inside a new grid shape and the sim keeps running', () => {
  const s = run(createSim({ gw: 120, gh: 80, n: 800, seed: 2 }), 100);
  rescale(s, 60, 200);
  assert.equal(s.x.length, 800);
  assert.equal(s.T.length, 60 * 200);
  assertSane(s);
  assert.ok(s.tx < 60 && s.ty < 200);
  for (let j = 0; j < s.fx.length; j++) assert.ok(s.fx[j] < 60 && s.fy[j] < 200 && s.fx[j] >= 0 && s.fy[j] >= 0);
  run(s, 100);
  assertSane(s);
});

test('after the anteater leaves, the fixed food is recast; the cursor food stays', () => {
  const s = createSim({ gw: 120, gh: 80, n: 600, seed: 8, params: { IDLE: 60, RAMP: 30, EATER_SPEED: 1 } });
  setTarget(s, 30, 30);
  const before = s.fx.slice(1).concat(s.fy.slice(1));
  let ticks = 0;
  while (!s.eater && ticks++ < 500) tick(s);
  assert.ok(s.eater, 'anteater came');
  while (s.eater && ticks++ < 5000) tick(s);
  assert.equal(s.eater, null, 'anteater left');
  const k = s.fx.length - 1;
  assert.ok(k >= P.FOOD_MIN && k <= P.FOOD_MAX && s.fy.length === s.fx.length, `count ${k}`);
  assert.notDeepEqual(s.fx.slice(1).concat(s.fy.slice(1)), before, 'new spots');
  for (let j = 1; j <= k; j++) assert.ok(s.fx[j] >= 12 && s.fx[j] <= 108 && s.fy[j] >= 8 && s.fy[j] <= 72);
  assert.ok(Math.hypot(s.fx[0] - 30, s.fy[0] - 30) < 1, 'cursor food untouched');
  assert.ok(s.goal.every((g) => g === -1), 'goals forgotten');
  assert.equal(s.gain, 0);
  run(s, 600);
  assertSane(s);
  for (let i = 0; i < s.n; i++) assert.ok(s.goal[i] < s.fx.length, 'no goal points at a removed food');
});
