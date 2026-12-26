//pure ant foraging simulation: ants follow trails and shuttle between food sources
//all positions are in grid cells; one tick is 1/60 s; food 0 is the cursor (or the last tap)
import { mulberry32 } from '../lib/rng.js';
import { spawnAnteater, stepAnteater } from './anteater.js';

const TAU = 2 * Math.PI;

export const P = Object.freeze({
  SA: 0.7, SO: 3, RA: 0.35, SS: 0.4, JIT: 0.6, //sensor angle and reach, turn, speed, wobble
  DEP: 1, DEP_FED: 1.5, TMAX: 10, DECAY: 0.95, DIFF: 0.2, //trail laid, cap, evaporation, spread
  KS: 1, SC: 2, FOOD_R: 2.5, FED_STEPS: 75, //scent pull, scent tip, eating radius, glow after eating
  FOOD_MIN: 3, FOOD_MAX: 5, FOOD_GAP: 0.2, //fixed food count, and their spacing (share of the short side)
  EASE: 0.015, VMAX: 0.25, MOVE_EPS: 0.5, //how the cursor food chases the cursor
  RAMP: 360, IDLE: 720, //ticks for the scent to fade in; idle ticks before the anteater
  EATER_SPEED: 0.11, EATER_R: 0.16, LICK: 0.25, EATER_FADE: 0.98, //diagonals/s, radius per short side
  SCARE_STEPS: 180, SCARE_VMAX: 3.5, //flee time and top speed (times SS)
});

export function createSim({ gw, gh, n, seed = 1, touch = false, params = {} }) {
  /**
   * Builds a simulation with every array allocated once.
   *
   * @param {object} o Options.
   * @param {number} o.gw Grid width in cells (at least 1).
   * @param {number} o.gh Grid height in cells (at least 1).
   * @param {number} o.n Number of ants (at least 0). This is also the capacity.
   * @param {number} [o.seed=1] Random seed.
   * @param {boolean} [o.touch=false] True on touch screens: the anteater then loops when idle.
   * @param {object} [o.params={}] Overrides for any value in P.
   * @returns {object} The simulation state.
   *
   * Structure:
   * Checks the sizes, merges the parameters, allocates the ant and field arrays,
   * places the fixed food (the cursor food starts switched off) and scatters the ants uniformly.
   */
  if (!(gw >= 1) || !(gh >= 1) || !(n >= 0)) throw new RangeError('createSim: need gw >= 1, gh >= 1, n >= 0');
  gw = Math.floor(gw);
  gh = Math.floor(gh);
  n = Math.floor(n);
  const sim = {
    gw, gh, cap: n, n, touch, p: Object.freeze({ ...P, ...params }), rng: mulberry32(seed),
    x: new Float32Array(n), y: new Float32Array(n), h: new Float32Array(n), fed: new Float32Array(n),
    dx: new Float32Array(n), dy: new Float32Array(n), scare: new Uint16Array(n), goal: new Int8Array(n),
    T: new Float32Array(gw * gh), tmp: new Float32Array(gw * gh),
    fx: [gw / 2], fy: [gh / 2], cursor: false, tx: gw / 2, ty: gh / 2,
    gain: 0, quiet: 0, armed: true, eater: null, pose: null,
    bodyCells: 0.22 * Math.min(gw, gh),
  };
  placeFood(sim);
  resetUniform(sim);
  return sim;
}

export function resetUniform(sim) {
  /**
   * Scatters every ant uniformly and clears the field.
   *
   * @param {object} sim The simulation.
   * @returns {void}
   *
   * Structure:
   * Gives each ant a random position and heading, marks it hungry, calm and aimed at
   * the nearest food, zeroes the pheromone field and restarts the scent ramp.
   */
  for (let i = 0; i < sim.cap; i++) {
    sim.x[i] = sim.rng() * sim.gw;
    sim.y[i] = sim.rng() * sim.gh;
    sim.h[i] = sim.rng() * TAU;
    sim.fed[i] = 0;
    sim.scare[i] = 0;
  }
  sim.goal.fill(-1);
  sim.T.fill(0);
  sim.gain = 0;
}

export function placeFood(sim) {
  /**
   * Drops FOOD_MIN to FOOD_MAX fixed food sources at random, spread apart.
   *
   * @param {object} sim The simulation (fx and fy hold the cursor food at index 0).
   * @returns {void}
   *
   * Structure:
   * Picks the count, then places each source uniformly inside the middle 80% of the grid.
   * A spot closer than FOOD_GAP (share of the short side) to another source is redrawn,
   * up to 20 times, so sources rarely overlap. They are appended after the cursor food.
   */
  const { p, rng, gw, gh } = sim;
  const k = p.FOOD_MIN + Math.floor(rng() * (p.FOOD_MAX - p.FOOD_MIN + 1));
  const gap = p.FOOD_GAP * Math.min(gw, gh);
  for (let j = 0; j < k; j++) {
    let x = 0;
    let y = 0;
    for (let t = 0; t < 20; t++) {
      x = (0.1 + 0.8 * rng()) * gw;
      y = (0.1 + 0.8 * rng()) * gh;
      if (sim.fx.every((fx, i) => i === 0 || Math.hypot(fx - x, sim.fy[i] - y) >= gap)) break;
    }
    sim.fx.push(x);
    sim.fy.push(y);
  }
}

export function live(sim, j) {
  /**
   * Says whether a food source is on the field.
   *
   * @param {object} sim The simulation.
   * @param {number} j Food index.
   * @returns {boolean} True for every fixed source, and for the cursor food once it has been placed.
   *
   * Structure:
   * Index 0 is the cursor food, which waits for the first pointer move or tap.
   */
  return j > 0 ? j < sim.fx.length : j === 0 && sim.cursor;
}

export function nearest(sim, x, y) {
  /**
   * Finds the closest food source to a point.
   *
   * @param {object} sim The simulation.
   * @param {number} x Point x in cells.
   * @param {number} y Point y in cells.
   * @returns {number} Index of the nearest live source, or -1 if there are none.
   *
   * Structure:
   * One pass over the live sources, keeping the smallest squared distance.
   */
  let best = -1;
  let d2 = Infinity;
  for (let j = 0; j < sim.fx.length; j++) {
    if (!live(sim, j)) continue;
    const e = (x - sim.fx[j]) ** 2 + (y - sim.fy[j]) ** 2;
    if (e < d2) {
      d2 = e;
      best = j;
    }
  }
  return best;
}

export function pickGoal(sim, k) {
  /**
   * Chooses where an ant goes after eating at source k.
   *
   * @param {object} sim The simulation.
   * @param {number} k The source the ant just ate at.
   * @returns {number} Another live source, nearer ones more likely; k if there is no other.
   *
   * Structure:
   * Weighs every other live source by 1 / (distance^2 + 1) and draws one at random.
   * Ants therefore shuttle mostly between neighbours, and their shared trails
   * join the sources into a network.
   */
  const { fx, fy } = sim;
  let total = 0;
  for (let j = 0; j < fx.length; j++) {
    if (j !== k && live(sim, j)) total += 1 / ((fx[j] - fx[k]) ** 2 + (fy[j] - fy[k]) ** 2 + 1);
  }
  let r = sim.rng() * total;
  let pick = k;
  for (let j = 0; j < fx.length && r > 0; j++) {
    if (j === k || !live(sim, j)) continue;
    r -= 1 / ((fx[j] - fx[k]) ** 2 + (fy[j] - fy[k]) ** 2 + 1);
    pick = j;
  }
  return pick;
}

export function setTarget(sim, x, y) {
  /**
   * Moves the target (the cursor or a tap) that the cursor food drifts towards.
   *
   * @param {object} sim The simulation.
   * @param {number} x Target x in cells.
   * @param {number} y Target y in cells.
   * @returns {boolean} True if this counts as real movement (it resets the idle timer).
   *
   * Structure:
   * Ignores non-finite input and clamps to the grid. The first call places the cursor
   * food right there. Later calls compare with the last target: a move bigger than
   * MOVE_EPS resets the idle count and re-arms the anteater.
   */
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  x = Math.min(Math.max(x, 0), sim.gw - 0.01);
  y = Math.min(Math.max(y, 0), sim.gh - 0.01);
  if (!sim.cursor) {
    sim.cursor = true;
    sim.fx[0] = sim.tx = x;
    sim.fy[0] = sim.ty = y;
    sim.quiet = 0;
    sim.armed = true;
    return true;
  }
  const moved = Math.hypot(x - sim.tx, y - sim.ty) > sim.p.MOVE_EPS;
  sim.tx = x;
  sim.ty = y;
  if (moved) {
    sim.quiet = 0;
    sim.armed = true;
  }
  return moved;
}

export function scentAt(sim, x, y, j) {
  /**
   * Gives the scent of one food source at a point: a cone that rises towards it.
   *
   * @param {object} sim The simulation.
   * @param {number} x Point x in cells.
   * @param {number} y Point y in cells.
   * @param {number} j Food index; -1 (no food) gives 0.
   * @returns {number} Minus the softened distance to source j (negative), or 0.
   *
   * Structure:
   * Returns -sqrt(dx^2 + dy^2 + SC^2). The slope is about 1 per cell everywhere,
   * so distant ants feel it as strongly as near ones; SC rounds off the tip.
   */
  if (j < 0) return 0;
  const dx = x - sim.fx[j];
  const dy = y - sim.fy[j];
  return -Math.sqrt(dx * dx + dy * dy + sim.p.SC * sim.p.SC);
}

export function sense(sim, x, y, g, j) {
  /**
   * Reads what one ant sensor feels at a point.
   *
   * @param {object} sim The simulation.
   * @param {number} x Sensor x in cells.
   * @param {number} y Sensor y in cells.
   * @param {number} g Scent weight (positive attracts, negative repels).
   * @param {number} j The food source the ant is heading for (-1 for none).
   * @returns {number} Trail strength plus weighted scent, or -Infinity outside the grid.
   *
   * Structure:
   * Walls read as -Infinity so ants steer away. Inside, adds the cell's trail to g * scent.
   */
  if (x < 0 || y < 0 || x >= sim.gw || y >= sim.gh) return -Infinity;
  return sim.T[(y | 0) * sim.gw + (x | 0)] + g * scentAt(sim, x, y, j);
}

export function stepSource(sim) {
  /**
   * Moves the cursor food a little way towards the target, so the ants follow slowly.
   *
   * @param {object} sim The simulation.
   * @returns {void}
   *
   * Structure:
   * Eases by a fraction EASE of the gap (plus a small floor so it arrives),
   * capped at VMAX cells per tick.
   */
  const ex = sim.tx - sim.fx[0];
  const ey = sim.ty - sim.fy[0];
  const d = Math.hypot(ex, ey);
  if (d < 1e-6) return;
  const m = Math.min(d, sim.p.VMAX, d * sim.p.EASE + 0.05);
  sim.fx[0] += (ex / d) * m;
  sim.fy[0] += (ey / d) * m;
}

function flee(sim, i) {
  /**
   * Moves one scared ant towards its flee destination.
   *
   * @param {object} sim The simulation.
   * @param {number} i Ant index.
   * @returns {void}
   *
   * Structure:
   * Stops fleeing on arrival. Otherwise picks the speed that arrives as the timer
   * runs out (between SS and SCARE_VMAX * SS), heads at the destination with a
   * little jitter, moves, clamps to the grid and counts the timer down.
   */
  const { p, x, y, dx, dy, scare } = sim;
  const ex = dx[i] - x[i];
  const ey = dy[i] - y[i];
  const d = Math.hypot(ex, ey);
  if (d < 1) {
    scare[i] = 0;
    return;
  }
  const v = Math.min(p.SCARE_VMAX * p.SS, Math.max(p.SS, d / scare[i]));
  const a = Math.atan2(ey, ex) + (sim.rng() - 0.5) * 0.3;
  x[i] = Math.min(Math.max(x[i] + Math.cos(a) * v, 0), sim.gw - 0.01);
  y[i] = Math.min(Math.max(y[i] + Math.sin(a) * v, 0), sim.gh - 0.01);
  sim.h[i] = a;
  scare[i]--;
}

export function stepAnts(sim) {
  /**
   * Advances every active ant by one tick.
   *
   * @param {object} sim The simulation.
   * @returns {void}
   *
   * Structure:
   * Scared ants flee and lay nothing. Others smell only their goal (the nearest source
   * until they first eat), read three sensors (left, ahead, right) and turn towards the
   * strongest (Jones' physarum rule), wobble, step, bounce off walls with a random
   * heading, and lay trail. An ant reaching its goal turns round, glows as fed (laying
   * more trail) for FED_STEPS ticks, and is given a new goal by pickGoal.
   */
  const { p, gw, gh, x, y, h, fed, scare, goal, T, rng } = sim;
  const ca = Math.cos(p.SA);
  const sa = Math.sin(p.SA);
  const r2 = p.FOOD_R * p.FOOD_R;
  const g = sim.gain * p.KS;
  for (let i = 0; i < sim.n; i++) {
    if (scare[i] > 0) {
      flee(sim, i);
      continue;
    }
    const c = Math.cos(h[i]);
    const s = Math.sin(h[i]);
    const px = x[i];
    const py = y[i];
    const j = goal[i] >= 0 && live(sim, goal[i]) ? goal[i] : nearest(sim, px, py);
    const C = sense(sim, px + p.SO * c, py + p.SO * s, g, j);
    const L = sense(sim, px + p.SO * (c * ca + s * sa), py + p.SO * (s * ca - c * sa), g, j);
    const R = sense(sim, px + p.SO * (c * ca - s * sa), py + p.SO * (s * ca + c * sa), g, j);
    let a = h[i];
    if (C >= L && C >= R) a = h[i]; //ahead is best: keep going
    else if (C < L && C < R) a += rng() < 0.5 ? -p.RA : p.RA;
    else if (L > R) a -= p.RA;
    else a += p.RA;
    a += (rng() - 0.5) * p.JIT;
    let nx = px + Math.cos(a) * p.SS;
    let ny = py + Math.sin(a) * p.SS;
    if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) {
      nx = Math.min(Math.max(nx, 0), gw - 0.01);
      ny = Math.min(Math.max(ny, 0), gh - 0.01);
      a = rng() * TAU;
    }
    x[i] = nx;
    y[i] = ny;
    h[i] = a;
    const k = (ny | 0) * gw + (nx | 0);
    T[k] = Math.min(p.TMAX, T[k] + (fed[i] > 0 ? p.DEP_FED : p.DEP));
    if (j >= 0 && sim.gain > 0.5 && (nx - sim.fx[j]) ** 2 + (ny - sim.fy[j]) ** 2 < r2) {
      fed[i] = 1;
      goal[i] = pickGoal(sim, j);
      h[i] = (a + Math.PI + rng() - 0.5) % TAU;
    } else if (fed[i] > 0) {
      fed[i] = Math.max(0, fed[i] - 1 / p.FED_STEPS);
    }
  }
}

export function stepField(sim) {
  /**
   * Spreads and evaporates the pheromone field by one tick.
   *
   * @param {object} sim The simulation.
   * @returns {void}
   *
   * Structure:
   * A separable 3x3 box blur with clamped edges: a horizontal pass into tmp, then a
   * vertical pass mixed with the old value by DIFF and multiplied by DECAY.
   * While the anteater walks, the field also fades by EATER_FADE.
   */
  const { gw, gh, T, tmp, p } = sim;
  const k = sim.eater ? p.DECAY * p.EATER_FADE : p.DECAY;
  for (let j = 0; j < gh; j++) {
    const row = j * gw;
    for (let i = 0; i < gw; i++) {
      const l = i > 0 ? i - 1 : i;
      const r = i < gw - 1 ? i + 1 : i;
      tmp[row + i] = (T[row + l] + T[row + i] + T[row + r]) / 3;
    }
  }
  for (let j = 0; j < gh; j++) {
    const row = j * gw;
    const up = j > 0 ? row - gw : row;
    const dn = j < gh - 1 ? row + gw : row;
    for (let i = 0; i < gw; i++) {
      const c = row + i;
      T[c] = k * ((1 - p.DIFF) * T[c] + (p.DIFF * (tmp[up + i] + tmp[c] + tmp[dn + i])) / 3);
    }
  }
}

export function scatter(sim, cx, cy, r) {
  /**
   * Scares the ants near the anteater's snout and licks up the trail there.
   *
   * @param {object} sim The simulation.
   * @param {number} cx Snout x in cells.
   * @param {number} cy Snout y in cells.
   * @param {number} r Scare radius in cells.
   * @returns {number} How many ants were newly scared.
   *
   * Structure:
   * Each calm ant within r becomes scared, hungry and goal-less, with a random destination on
   * its own side of the snout (up to 6 tries), so it never runs through the anteater.
   * Then every cell within r of the snout is multiplied by LICK.
   */
  const { p, x, y, rng } = sim;
  const r2 = r * r;
  let hit = 0;
  for (let i = 0; i < sim.n; i++) {
    const ex = x[i] - cx;
    const ey = y[i] - cy;
    if (sim.scare[i] > 0 || ex * ex + ey * ey >= r2) continue;
    let qx = 0;
    let qy = 0;
    for (let t = 0; t < 6; t++) {
      qx = rng() * sim.gw;
      qy = rng() * sim.gh;
      if ((qx - cx) * ex + (qy - cy) * ey >= 0) break;
    }
    sim.dx[i] = qx;
    sim.dy[i] = qy;
    sim.scare[i] = p.SCARE_STEPS;
    sim.fed[i] = 0;
    sim.goal[i] = -1;
    hit++;
  }
  const j0 = Math.max(0, Math.floor(cy - r));
  const j1 = Math.min(sim.gh - 1, Math.floor(cy + r));
  const i0 = Math.max(0, Math.floor(cx - r));
  const i1 = Math.min(sim.gw - 1, Math.floor(cx + r));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const ex = i + 0.5 - cx;
      const ey = j + 0.5 - cy;
      if (ex * ex + ey * ey < r2) sim.T[j * sim.gw + i] *= p.LICK;
    }
  }
  return hit;
}

export function tick(sim) {
  /**
   * Advances the whole simulation by one tick.
   *
   * @param {object} sim The simulation.
   * @returns {object} The same simulation, for chaining.
   *
   * Structure:
   * Counts idle time. While an anteater walks, it scatters ants and the scent stays off.
   * When it leaves, the fixed food is recast at new random spots (the cursor food stays),
   * the leftover trail is cleared, every ant forgets its goal, the idle count restarts,
   * and (on desktop) it waits for new input. Otherwise the scent ramps up, and once the visitor has been idle long enough an
   * anteater is spawned; it walks through the cursor food if placed, else a random
   * fixed one. Then the cursor food, ants and field are stepped.
   */
  const p = sim.p;
  sim.quiet++;
  if (sim.eater) {
    const pose = stepAnteater(sim.eater);
    sim.pose = pose;
    scatter(sim, pose.snoutX, pose.snoutY, p.EATER_R * Math.min(sim.gw, sim.gh));
    if (pose.done) {
      sim.fx.length = 1;
      sim.fy.length = 1;
      placeFood(sim);
      sim.T.fill(0);
      sim.goal.fill(-1);
      sim.eater = null;
      sim.pose = null;
      sim.quiet = 0;
      sim.armed = sim.touch;
    }
  } else {
    sim.gain = Math.min(1, sim.gain + 1 / p.RAMP);
    if (sim.armed && sim.gain === 1 && sim.quiet > p.IDLE) {
      const j = sim.cursor ? 0 : 1 + Math.floor(sim.rng() * (sim.fx.length - 1));
      const [ax, ay] = j < sim.fx.length ? [sim.fx[j], sim.fy[j]] : [sim.gw / 2, sim.gh / 2];
      sim.eater = spawnAnteater(sim.gw, sim.gh, ax, ay, sim.rng, p, sim.bodyCells);
      sim.gain = 0;
    }
  }
  stepSource(sim);
  stepAnts(sim);
  stepField(sim);
  return sim;
}

function fitInside(v, f, size) {
  /**
   * Scales one coordinate and keeps it inside the grid.
   *
   * @param {number} v Coordinate in cells.
   * @param {number} f Scale factor (new size / old size).
   * @param {number} size New grid size on this axis, in cells.
   * @returns {number} v * f, clamped to [0, size - 0.01].
   *
   * Structure:
   * Multiplies, then clamps.
   */
  return Math.min(Math.max(v * f, 0), size - 0.01);
}

export function rescale(sim, gw, gh) {
  /**
   * Fits an existing simulation to a new grid size, keeping the ants.
   *
   * @param {object} sim The simulation.
   * @param {number} gw New grid width in cells (at least 1).
   * @param {number} gh New grid height in cells (at least 1).
   * @returns {object} The same simulation.
   *
   * Structure:
   * Scales every position (ants, destinations, target, food sources) by the size ratio and
   * clamps it inside, reallocates a cleared field, and drops any anteater.
   */
  if (!(gw >= 1) || !(gh >= 1)) throw new RangeError('rescale: need gw >= 1, gh >= 1');
  gw = Math.floor(gw);
  gh = Math.floor(gh);
  const fx = gw / sim.gw;
  const fy = gh / sim.gh;
  for (let i = 0; i < sim.cap; i++) {
    sim.x[i] = fitInside(sim.x[i], fx, gw);
    sim.y[i] = fitInside(sim.y[i], fy, gh);
    sim.dx[i] = fitInside(sim.dx[i], fx, gw);
    sim.dy[i] = fitInside(sim.dy[i], fy, gh);
  }
  sim.tx = fitInside(sim.tx, fx, gw);
  sim.ty = fitInside(sim.ty, fy, gh);
  sim.fx = sim.fx.map((v) => fitInside(v, fx, gw));
  sim.fy = sim.fy.map((v) => fitInside(v, fy, gh));
  sim.gw = gw;
  sim.gh = gh;
  sim.T = new Float32Array(gw * gh);
  sim.tmp = new Float32Array(gw * gh);
  sim.bodyCells = 0.22 * Math.min(gw, gh);
  sim.eater = null;
  sim.pose = null;
  return sim;
}
