//fire agency: a wildfire spreads, is detected, gets an instant dispatch plan and is contained
import { mulberry32 } from '../lib/rng.js';
import { pixelLayer } from '../lib/canvas.js';
import { BG, INK, hexToRgb } from '../lib/colour.js';

const GW = 60; //grid size in cells (4:3, like the card)
const GH = 45;
const BARE = 0, FUEL = 1, BURN = 2, BURNT = 3, WET = 4;
const TICK = 0.1; //the fire grid updates at 10 hz
const DETECT = 28; //burning cells needed before the fire is detected
const SPEED = 9; //unit speed in cells per second
const STATIONS = [[4, 40], [55, 5], [55, 40]];
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
//one colour per cell state, then the second flicker colour for burning cells
const COLOURS = [BG, '#c9d3b8', '#e8562a', '#6b5257', '#9fb3c8', '#f2a33a'];
//the same colours packed as little-endian rgba pixels, for the grid image
const PAL = Uint32Array.from(COLOURS, (c) => {
  const [r, g, b] = hexToRgb(c);
  return 0xff000000 | (b << 16) | (g << 8) | r;
});
export const STILL_STEPS = 330;

export function initGrid(w, h, rng, fuel = 0.85) {
  /**
   * Creates a vegetation grid.
   *
   * @param {number} w Width in cells.
   * @param {number} h Height in cells.
   * @param {() => number} rng Uniform [0, 1) generator.
   * @param {number} [fuel=0.85] Chance that a cell holds fuel; the rest are bare.
   * @returns {{w: number, h: number, cells: Uint8Array, timer: Uint8Array, next: Uint8Array}}
   *   Cell states, burn timers and a scratch array for new ignitions.
   *
   * Structure:
   * One rng draw per cell decides fuel or bare.
   */
  const cells = Uint8Array.from({ length: w * h }, () => (rng() < fuel ? FUEL : BARE));
  return { w, h, cells, timer: new Uint8Array(w * h), next: new Uint8Array(w * h) };
}

function fuelAround(g, x, y) {
  /**
   * Counts the fuel cells beside a cell.
   *
   * @param {object} g The grid.
   * @param {number} x Cell x.
   * @param {number} y Cell y.
   * @returns {number} Fuel cells among the four neighbours (0 to 4).
   *
   * Structure:
   * Checks each of the four directions, skipping those off the grid.
   */
  let n = 0;
  for (const [dx, dy] of DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < g.w && ny < g.h && g.cells[ny * g.w + nx] === FUEL) n++;
  }
  return n;
}

export function ignite(g, rng, count, avoid = [], minDist = 10) {
  /**
   * Sets fuel cells alight at random, away from the given points.
   *
   * @param {object} g The grid (mutated).
   * @param {() => number} rng Uniform [0, 1) generator.
   * @param {number} count Fires to start.
   * @param {Array<[number, number]>} [avoid=[]] Cells to keep clear of (the stations).
   * @param {number} [minDist=10] Least distance in cells from every avoided point.
   * @returns {number} Fires actually started (fewer if no valid cell was found).
   *
   * Structure:
   * Tries random cells up to 300 times. A cell is lit when it and all four neighbours
   * hold fuel (so the fire rarely fizzles) and it is far enough from every avoided point.
   */
  let lit = 0;
  for (let t = 0; t < 300 && lit < count; t++) {
    const x = Math.floor(rng() * g.w);
    const y = Math.floor(rng() * g.h);
    const i = y * g.w + x;
    if (g.cells[i] !== FUEL || fuelAround(g, x, y) < 4) continue;
    if (avoid.some(([ax, ay]) => Math.hypot(x - ax, y - ay) < minDist)) continue;
    g.cells[i] = BURN;
    g.timer[i] = 5;
    lit++;
  }
  return lit;
}

export function stepFire(g, wind, rng, pBase = 0.16, pWind = 0.16) {
  /**
   * Runs one fire tick: spread to neighbours, then burn out.
   *
   * @param {object} g The grid (mutated).
   * @param {{x: number, y: number}} wind Unit wind vector; downwind neighbours catch more easily.
   * @param {() => number} rng Uniform [0, 1) generator.
   * @param {number} [pBase=0.16] Base chance a burning cell lights a fuel neighbour each tick.
   * @param {number} [pWind=0.16] Extra chance, scaled by how downwind the neighbour lies.
   * @returns {number} Cells burning after the tick.
   *
   * Structure:
   * Each burning cell marks fuel neighbours to ignite in a scratch array, then counts
   * down its timer and becomes burnt at zero. Marked cells are lit afterwards, so a
   * fire spreads at most one cell per tick.
   */
  const { w, h, cells, timer, next } = g;
  next.fill(0);
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== BURN) continue;
    const x = i % w;
    const y = (i - x) / w;
    for (const [dx, dy] of DIRS) {
      const j = (y + dy) * w + x + dx;
      if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h || cells[j] !== FUEL) continue;
      if (rng() < pBase + pWind * Math.max(0, dx * wind.x + dy * wind.y)) next[j] = 1;
    }
    if (--timer[i] === 0) cells[i] = BURNT;
  }
  let burning = 0;
  for (let i = 0; i < cells.length; i++) {
    if (next[i]) [cells[i], timer[i]] = [BURN, 5];
    if (cells[i] === BURN) burning++;
  }
  return burning;
}

export function frontCells(g) {
  /**
   * Lists the fire front: burning cells that still touch fuel.
   *
   * @param {object} g The grid.
   * @returns {Array<{x: number, y: number}>} Front cells (empty when nothing can spread).
   *
   * Structure:
   * Scans every cell and keeps the burning ones with at least one fuel neighbour.
   */
  const out = [];
  for (let i = 0; i < g.cells.length; i++) {
    const x = i % g.w;
    const y = (i - x) / g.w;
    if (g.cells[i] === BURN && fuelAround(g, x, y) > 0) out.push({ x, y });
  }
  return out;
}

export function pickTargets(front, k, wind = { x: 0, y: 0 }) {
  /**
   * Chooses up to k spread-out points on the fire front to send units to.
   *
   * @param {Array<{x: number, y: number}>} front Front cells.
   * @param {number} k Most targets wanted.
   * @param {{x: number, y: number}} [wind] Wind vector; the first target is the most downwind cell.
   * @returns {Array<{x: number, y: number}>} min(k, front.length) targets.
   *
   * Structure:
   * Farthest-point sampling: start at the head of the fire, then repeatedly add the
   * front cell farthest from every target picked so far.
   */
  if (!front.length || !(k > 0)) return [];
  const picked = [front.reduce((a, p) => (p.x * wind.x + p.y * wind.y > a.x * wind.x + a.y * wind.y ? p : a))];
  const gap = front.map(() => Infinity);
  while (picked.length < Math.min(k, front.length)) {
    const b = picked[picked.length - 1];
    let best = 0;
    front.forEach((p, i) => {
      gap[i] = Math.min(gap[i], Math.hypot(p.x - b.x, p.y - b.y));
      if (gap[i] > gap[best]) best = i;
    });
    picked.push(front[best]);
  }
  return picked;
}

export function assignUnits(units, targets) {
  /**
   * Matches units to targets, closest pairs first.
   *
   * @param {Array<{x: number, y: number}>} units Unit positions.
   * @param {Array<{x: number, y: number}>} targets Target cells.
   * @returns {Int8Array} For each unit, the index of its target, or -1 for none.
   *
   * Structure:
   * Builds every unit-target pair, sorts by distance, and takes a pair whenever both
   * sides are still free. No target is ever given to two units.
   */
  const out = new Int8Array(units.length).fill(-1);
  const taken = new Uint8Array(targets.length);
  const pairs = [];
  units.forEach((u, i) => targets.forEach((t, j) => pairs.push([Math.hypot(u.x - t.x, u.y - t.y), i, j])));
  pairs.sort((a, b) => a[0] - b[0]);
  for (const [, i, j] of pairs) {
    if (out[i] !== -1 || taken[j]) continue;
    out[i] = j;
    taken[j] = 1;
  }
  return out;
}

export function moveUnit(u, gx, gy, dt, speed = SPEED) {
  /**
   * Drives one unit toward a goal at a fixed speed.
   *
   * @param {{x: number, y: number, a: number}} u The unit (mutated; a is its heading).
   * @param {number} gx Goal x in cells.
   * @param {number} gy Goal y in cells.
   * @param {number} dt Seconds. Non-positive or NaN leaves the unit where it is.
   * @param {number} [speed] Cells per second.
   * @returns {number} Distance left to the goal.
   *
   * Structure:
   * Moves along the straight line by speed * dt, stopping exactly on the goal.
   */
  const d = Math.hypot(gx - u.x, gy - u.y);
  if (!(dt > 0) || d < 1e-9) return d;
  const f = Math.min(1, (speed * dt) / d);
  u.a = Math.atan2(gy - u.y, gx - u.x);
  u.x += (gx - u.x) * f;
  u.y += (gy - u.y) * f;
  return d * (1 - f);
}

export function suppress(g, x, y, r = 2) {
  /**
   * Puts out fire and wets fuel around a point, making a firebreak.
   *
   * @param {object} g The grid (mutated).
   * @param {number} x Centre x in cells.
   * @param {number} y Centre y in cells.
   * @param {number} [r=2] Radius in cells.
   * @returns {number} Cells changed to wet.
   *
   * Structure:
   * Visits the square around the point and turns burning or fuel cells inside the radius wet.
   */
  let n = 0;
  for (let cy = Math.max(0, Math.floor(y - r)); cy <= Math.min(g.h - 1, y + r); cy++) {
    for (let cx = Math.max(0, Math.floor(x - r)); cx <= Math.min(g.w - 1, x + r); cx++) {
      const i = cy * g.w + cx;
      if (Math.hypot(cx - x, cy - y) > r || (g.cells[i] !== BURN && g.cells[i] !== FUEL)) continue;
      g.cells[i] = WET;
      n++;
    }
  }
  return n;
}

export function regrow(g, rng, p = 0.005, pEdge = 0.04) {
  /**
   * Lets burnt and wet ground grow back into fuel, mostly from the scar's edges inward.
   *
   * @param {object} g The grid (mutated).
   * @param {() => number} rng Uniform [0, 1) generator.
   * @param {number} [p=0.005] Base chance per cell per tick.
   * @param {number} [pEdge=0.04] Extra chance for each neighbour that already holds fuel.
   * @returns {object} The same grid.
   *
   * Structure:
   * Each burnt or wet cell turns to fuel with chance p + pEdge * (fuel neighbours).
   * Cells beside living plants recover first, so scars shrink instead of speckling.
   */
  for (let i = 0; i < g.cells.length; i++) {
    if (g.cells[i] !== BURNT && g.cells[i] !== WET) continue;
    const x = i % g.w;
    if (rng() < p + pEdge * fuelAround(g, x, (i - x) / g.w)) g.cells[i] = FUEL;
  }
  return g;
}

function newFire(s) {
  /**
   * Starts the next fire cycle.
   *
   * @param {object} s The module state (mutated).
   * @returns {void}
   *
   * Structure:
   * Draws a fresh wind, lights one or two fires away from the stations and resets the cycle clocks.
   */
  const a = s.rng() * 2 * Math.PI;
  s.wind = { x: Math.cos(a), y: Math.sin(a) };
  s.burning = ignite(s.g, s.rng, s.rng() < 0.3 ? 2 : 1, STATIONS);
  Object.assign(s, { detected: false, seen: false, age: 0, out: 0, targets: [] });
}

function fireTick(s) {
  /**
   * Runs one 10 Hz tick of the fire and the agency's response.
   *
   * @param {object} s The module state (mutated).
   * @returns {void}
   *
   * Structure:
   * Spreads the fire. The first time enough cells burn, it is detected and a plan
   * (spread-out front targets matched to units) is made in the same tick; the plan is
   * redone twice a second. A fire burning over 60 s is put out. Once nothing burns,
   * units head home, the ground regrows and a new fire starts 5 s later (0.5 s if
   * the last one fizzled out unseen).
   */
  s.tick++;
  s.burning = stepFire(s.g, s.wind, s.rng);
  if (s.burning === 0) {
    s.detected = false;
    regrow(s.g, s.rng);
    s.out += TICK;
    if (s.out >= (s.seen ? 5 : 0.5)) newFire(s);
    return;
  }
  s.age += TICK;
  const first = !s.detected && s.burning >= DETECT;
  if (first || (s.detected && s.tick % 5 === 0)) {
    const front = frontCells(s.g);
    s.targets = pickTargets(front, s.units.length, s.wind);
    s.assign = assignUnits(s.units, s.targets);
    if (first) {
      //the detection ring is centred on the middle of the front
      const sum = front.reduce((m, p) => ({ x: m.x + p.x, y: m.y + p.y }), { x: 0, y: 0 });
      const spot = { x: sum.x / front.length, y: sum.y / front.length };
      Object.assign(s, { detected: true, seen: true, ring: 0, spot });
    }
  }
  if (s.age > 60) s.g.cells.forEach((c, i) => { if (c === BURN) s.g.cells[i] = BURNT; });
}

export function init(w, h, seed) {
  /**
   * Creates the fire animation state.
   *
   * @param {number} w Canvas width in CSS px.
   * @param {number} h Canvas height in CSS px.
   * @param {number} seed Integer seed.
   * @returns {object} State: rng, grid, wind, units, plan and clocks.
   *
   * Structure:
   * Builds the grid, parks two units beside each station and lights the first fire.
   */
  const rng = mulberry32(seed);
  const units = STATIONS.flatMap(([x, y]) => [x - 1.5, x + 1.5].map((hx) => ({ x: hx, y, hx, hy: y, a: -Math.PI / 2 })));
  const s = { w, h, rng, g: initGrid(GW, GH, rng), units, assign: new Int8Array(units.length).fill(-1) };
  Object.assign(s, { tick: 0, acc: 0, ring: 9, spot: { x: 0, y: 0 } });
  newFire(s);
  return s;
}

export function step(s, dt) {
  /**
   * Advances the animation by dt seconds.
   *
   * @param {object} s The state from init (mutated).
   * @param {number} dt Seconds. Non-positive or NaN does nothing; large values are capped at 1 s.
   * @returns {void}
   *
   * Structure:
   * Runs fire ticks at 10 Hz through an accumulator, then moves every unit: to its
   * target while the fire is detected, home otherwise. A unit that reaches its
   * target puts out the fire around it.
   */
  if (!(dt > 0)) return;
  dt = Math.min(dt, 1);
  s.ring += dt;
  for (s.acc += dt; s.acc >= TICK; s.acc -= TICK) fireTick(s);
  s.units.forEach((u, i) => {
    const t = s.detected ? s.targets[s.assign[i]] : null;
    if (!t) moveUnit(u, u.hx, u.hy, dt);
    else if (moveUnit(u, t.x, t.y, dt) < 1.5) suppress(s.g, u.x, u.y, 2);
  });
}

function caption(s) {
  /**
   * Gives the caption for the current phase of the cycle.
   *
   * @param {object} s The state.
   * @returns {string} A short lower-case caption.
   *
   * Structure:
   * Checks, in order: no fire, detected in the last 1.5 s, detected, spreading.
   */
  if (s.burning === 0) return 'fire out: regrowing';
  if (s.detected) return s.ring < 1.5 ? 'detected: plan made instantly' : 'units containing the fire';
  return 'fire spreading';
}

export function draw(ctx, s) {
  /**
   * Paints the grid, the dispatch plan, stations, units and the caption.
   *
   * @param {CanvasRenderingContext2D} ctx Context scaled to CSS px.
   * @param {object} s The state.
   * @returns {void}
   *
   * Structure:
   * Writes the cell colours into a 60x45 image (created once, cached on the state;
   * burning cells flicker between two oranges) and stretches it over the whole
   * canvas without smoothing, which also clears the old frame. On top go dashed
   * plan lines, station squares, unit triangles turned to their heading, the
   * detection ring and the caption.
   */
  const { w, h, g } = s;
  const sx = w / GW;
  const sy = h / GH;
  s.layer ??= pixelLayer(GW, GH);
  const { u32 } = s.layer;
  g.cells.forEach((v, i) => { u32[i] = PAL[v === BURN && (s.tick + i * 7) & 2 ? 5 : v]; });
  s.layer.ctx.putImageData(s.layer.img, 0, 0);
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(s.layer.canvas, 0, 0, w, h);
  ctx.strokeStyle = ctx.fillStyle = INK;
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  s.units.forEach((u, i) => {
    const t = s.detected ? s.targets[s.assign[i]] : null;
    if (!t) return;
    ctx.moveTo(u.x * sx, u.y * sy);
    ctx.lineTo((t.x + 0.5) * sx, (t.y + 0.5) * sy);
  });
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  for (const [x, y] of STATIONS) ctx.fillRect(x * sx - 4, y * sy - 4, 8, 8);
  ctx.beginPath();
  for (const u of s.units) {
    //a triangle pointing along the heading: tip 6 px ahead, base 4 px behind
    const [c, n, x, y] = [Math.cos(u.a), Math.sin(u.a), u.x * sx, u.y * sy];
    ctx.moveTo(x + 6 * c, y + 6 * n);
    ctx.lineTo(x - 4 * c - 4 * n, y - 4 * n + 4 * c);
    ctx.lineTo(x - 4 * c + 4 * n, y - 4 * n - 4 * c);
    ctx.closePath();
  }
  ctx.fill();
  if (s.ring < 0.8 && Number.isFinite(s.spot.x)) {
    ctx.globalAlpha = 1 - s.ring / 0.8;
    ctx.strokeStyle = COLOURS[BURN];
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc((s.spot.x + 0.5) * sx, (s.spot.y + 0.5) * sy, 6 + 50 * (s.ring / 0.8), 0, 2 * Math.PI);
    ctx.stroke();
  }
  const text = caption(s);
  ctx.font = '12px system-ui';
  ctx.textBaseline = 'middle';
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = COLOURS[BARE];
  ctx.fillRect(4, h - 22, ctx.measureText(text).width + 12, 18);
  ctx.globalAlpha = 1;
  ctx.fillStyle = INK;
  ctx.fillText(text, 10, h - 13);
}
