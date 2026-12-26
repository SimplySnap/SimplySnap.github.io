//tests for the parallel pso card animation (site/js/projects/pso.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../site/js/lib/rng.js';
import * as pso from '../site/js/projects/pso.js';
import { fakeCtx } from './helpers.js';

const { makeLandscape, renderBands, initSwarms, stepSwarm, links, migrate, spread } = pso;

function bump(x, y, cx, cy, s) {
  /**
   * Gives the height of one Gaussian well.
   *
   * @param {number} x Point x.
   * @param {number} y Point y.
   * @param {number} cx Well centre x.
   * @param {number} cy Well centre y.
   * @param {number} s Well width.
   * @returns {number} exp(-d^2 / (2 s^2)), with d the distance to the centre.
   *
   * Structure:
   * One exponential of the squared distance.
   */
  return Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * s * s));
}

function quadrantLand() {
  /**
   * Builds a landscape whose only deep well lies in swarm 0's quadrant.
   *
   * @returns {(x: number, y: number) => number} Cost function: deep well at (0.25, 0.25), shallow wells elsewhere.
   *
   * Structure:
   * Sums one deep and three shallow Gaussian wells, one per quadrant.
   */
  return (x, y) => 1 - 1.2 * bump(x, y, 0.25, 0.25, 0.07)
    - 0.6 * (bump(x, y, 0.75, 0.25, 0.08) + bump(x, y, 0.25, 0.75, 0.08) + bump(x, y, 0.75, 0.75, 0.08));
}

function stepsToShare(topology, seed) {
  /**
   * Counts PSO iterations until every swarm holds a point in the deep well.
   *
   * @param {string} topology Communication topology for migrate.
   * @param {number} seed Random seed.
   * @returns {number} Iterations needed (capped at 2000).
   *
   * Structure:
   * Runs four swarms on quadrantLand, migrating every 30 iterations, and stops
   * once all swarm bests are below the shallow wells' floor.
   */
  const f = quadrantLand();
  const rng = mulberry32(seed);
  const swarms = initSwarms(4, 10, rng, f);
  for (let i = 1; i <= 2000; i++) {
    swarms.forEach((s) => stepSwarm(s, f, rng));
    if (i % 30 === 0) migrate(swarms, links(topology, 4));
    if (swarms.every((s) => s.bf < -0.1)) return i;
  }
  return 2000;
}

test('pso: one swarm finds a single well, and its best never gets worse', () => {
  const rng = mulberry32(11);
  const land = makeLandscape(rng, 0, 0);
  const [sw] = initSwarms(1, 10, rng, land.f);
  let last = sw.bf;
  for (let i = 0; i < 600; i++) {
    stepSwarm(sw, land.f, rng);
    assert.ok(sw.bf <= last);
    last = sw.bf;
  }
  assert.ok(Math.hypot(sw.bx - land.wells[0].x, sw.by - land.wells[0].y) < 0.01);
  assert.ok(spread(sw) < 0.01);
});

test('pso: topologies give the right links and never self-links', () => {
  assert.equal(links('ring', 4).length, 4);
  assert.equal(links('star', 4).length, 6);
  assert.equal(links('full', 4).length, 12);
  assert.equal(links('ring', 2).length, 2);
  for (const t of ['ring', 'star', 'full']) {
    assert.deepEqual(links(t, 1), []);
    assert.deepEqual(links(t, 0), []);
    assert.ok(links(t, 7).every(([a, b]) => a !== b && a >= 0 && b < 7));
  }
  assert.deepEqual(links('mesh', 4), []);
});

test('pso: migrate leaves each receiver at least as good as its senders', () => {
  const rng = mulberry32(5);
  const land = makeLandscape(rng);
  for (const t of ['ring', 'star', 'full']) {
    const swarms = initSwarms(4, 10, rng, land.f);
    const before = swarms.map((s) => s.bf);
    const pairs = links(t, 4);
    const n = migrate(swarms, pairs);
    assert.ok(n >= 1 && n <= pairs.length);
    swarms.forEach((s, b) => {
      const senders = pairs.filter((p) => p[1] === b).map((p) => before[p[0]]);
      assert.ok(s.bf <= Math.min(before[b], ...senders));
    });
    assert.equal(migrate(swarms, []), 0);
  }
});

test('pso: full topology spreads the deep well faster than ring', () => {
  for (const seed of [1, 2]) {
    const full = stepsToShare('full', seed);
    const ring = stepsToShare('ring', seed);
    assert.ok(full < ring, `seed ${seed}: full ${full}, ring ${ring}`);
  }
});

test('pso extremes: one particle, frozen settings, huge speeds', () => {
  const rng = mulberry32(9);
  const land = makeLandscape(rng);
  const [one] = initSwarms(1, 1, rng, land.f);
  for (let i = 0; i < 50; i++) stepSwarm(one, land.f, rng);
  assert.ok(Number.isFinite(one.bf));
  for (const opts of [{ vmax: 0 }, { w: 0, c1: 0, c2: 0 }]) {
    const [sw] = initSwarms(1, 10, rng, land.f);
    const start = sw.ps.map((p) => [p.x, p.y]);
    for (let i = 0; i < 20; i++) stepSwarm(sw, land.f, rng, opts);
    sw.ps.forEach((p, k) => assert.deepEqual([p.x, p.y], start[k]));
  }
  const [fast] = initSwarms(1, 10, rng, land.f);
  fast.ps.forEach((p) => { p.vx = 1e9; p.vy = -1e9; });
  for (let i = 0; i < 20; i++) stepSwarm(fast, land.f, rng, { w: 1, vmax: 1e9 });
  assert.ok(fast.ps.every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1));
});

test('pso breaking: NaN costs are never stored, zero swarms is empty', () => {
  const rng = mulberry32(4);
  function f(x, y) {
    /**
     * A broken cost function: NaN on the left half, x + y on the right.
     *
     * @param {number} x Position x.
     * @param {number} y Position y.
     * @returns {number} NaN when x < 0.5, otherwise x + y.
     *
     * Structure:
     * One comparison.
     */
    return x < 0.5 ? NaN : x + y;
  }

  const swarms = initSwarms(4, 10, rng, f);
  for (let i = 0; i < 100; i++) swarms.forEach((s) => stepSwarm(s, f, rng));
  migrate(swarms, links('full', 4));
  for (const s of swarms) {
    assert.ok(!Number.isNaN(s.bf));
    assert.ok(s.ps.every((p) => !Number.isNaN(p.bf)));
  }
  assert.deepEqual(initSwarms(0, 10, rng, f), []);
  const flat = renderBands(() => 1, 8, 6, 8);
  assert.ok(flat.every((b) => b === 0));
  const broken = renderBands(() => NaN, 8, 6, 8);
  assert.ok(broken.every((b) => b === 0));
});

test('pso bands: lowest cost gets the darkest band, all bands within range', () => {
  const bands = renderBands((x, y) => x + y, 10, 10, 8);
  assert.equal(bands[0], 7);
  assert.equal(bands[99], 0);
  assert.ok(bands.every((b) => b >= 0 && b < 8));
});

test('pso module: dt 0 is a no-op, huge dt is one frame, episodes cycle topology', () => {
  const s = pso.init(400, 300, 1);
  const t0 = s.t;
  pso.step(s, 0);
  pso.step(s, NaN);
  assert.equal(s.t, t0);
  pso.step(s, 1e6);
  assert.equal(s.t, t0 + 1);
  const seen = [s.topology];
  let land = s.land;
  for (let i = 0; i < 4000 && seen.length < 4; i++) {
    pso.step(s, 1 / 60);
    if (s.land !== land) {
      land = s.land;
      seen.push(s.topology);
    }
  }
  assert.deepEqual(seen, ['ring', 'star', 'full', 'ring']);
  assert.ok(pso.STILL_STEPS > 0);
});

test('pso draw: paints the full canvas first and survives tiny sizes', () => {
  for (const [w, h] of [[1, 1], [400, 300]]) {
    const s = pso.init(w, h, 2);
    for (let i = 0; i < 130; i++) pso.step(s, 1 / 60);
    const { ctx, calls } = fakeCtx();
    pso.draw(ctx, s);
    const [name, args] = calls[0];
    assert.equal(name, 'drawImage');
    assert.deepEqual(args.slice(1), [0, 0, w, h]);
    pso.draw(ctx, s);
  }
});
