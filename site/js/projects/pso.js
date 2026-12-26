//parallel pso: four swarms (one per mpi rank) search a cost landscape and swap their best points
import { mulberry32 } from '../lib/rng.js';
import { offscreen, pixelLayer } from '../lib/canvas.js';
import { BG, INK, colourRamp } from '../lib/colour.js';

const TOPOLOGIES = ['ring', 'star', 'full'];
const COLOURS = ['#2e6f8e', '#e0a526', '#3f8f6b', '#f2f2f2'];
const SWARMS = 4;
const PARTICLES = 10;
const MIGRATE_EVERY = 120; //frames between best-point exchanges
const EPISODE = 900; //most frames per landscape and topology
const EVERY = 4; //frames per pso iteration; drawing glides between iterations
const CALM = 90; //frames all swarms must agree before the episode ends early
const PACKET_SPEED = 1 / 40;
const TRAIL = 6;

export const STILL_STEPS = 180;

export function makeLandscape(rng, n = 6, ripple = 0.04) {
  /**
   * Builds a random cost landscape with several wells on the unit square.
   *
   * @param {() => number} rng Uniform random generator.
   * @param {number} [n=6] Number of shallow (local) wells.
   * @param {number} [ripple=0.04] Height of the small sine ripple.
   * @returns {{wells: {x: number, y: number, a: number, s: number}[], f: (x: number, y: number) => number}}
   *   The wells (wells[0] is the deep, global one) and the cost function.
   *
   * Structure:
   * Draws one deep well and n shallow ones with random centres, depths and widths.
   * The cost is 1 minus a sum of Gaussian bumps, plus a ripple for extra local minima.
   */
  const wells = [{ x: 0.1 + 0.8 * rng(), y: 0.1 + 0.8 * rng(), a: 1.2, s: 0.07 }];
  for (let k = 0; k < n; k++) {
    wells.push({ x: 0.1 + 0.8 * rng(), y: 0.1 + 0.8 * rng(), a: 0.4 + 0.5 * rng(), s: 0.05 + 0.07 * rng() });
  }
  function f(x, y) {
    /**
     * Gives the cost at one point of this landscape.
     *
     * @param {number} x Position in [0, 1].
     * @param {number} y Position in [0, 1].
     * @returns {number} The cost; lower is better.
     *
     * Structure:
     * Starts at 1 plus the ripple, then subtracts one Gaussian bump per well.
     */
    let v = 1 + ripple * Math.sin(18 * x) * Math.sin(18 * y);
    for (const q of wells) v -= q.a * Math.exp(-((x - q.x) ** 2 + (y - q.y) ** 2) / (2 * q.s * q.s));
    return v;
  }

  return { wells, f };
}

export function renderBands(f, gw = 80, gh = 60, bands = 8) {
  /**
   * Samples the cost on a grid and sorts each sample into a contour band.
   *
   * @param {(x: number, y: number) => number} f Cost function on the unit square.
   * @param {number} [gw=80] Grid columns.
   * @param {number} [gh=60] Grid rows.
   * @param {number} [bands=8] Number of bands.
   * @returns {Uint8Array} Band per cell, row by row: 0 is the highest cost, bands-1 the lowest.
   *
   * Structure:
   * Evaluates f at every cell centre, finds the range, then maps each value onto
   * the bands on a square-root scale, so shallow ground still shows contours.
   * A flat or broken landscape gives band 0 everywhere.
   */
  const vals = new Float64Array(gw * gh);
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const v = f((i + 0.5) / gw, (j + 0.5) / gh);
      vals[j * gw + i] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  const out = new Uint8Array(gw * gh);
  if (!(hi > lo)) return out;
  for (let k = 0; k < out.length; k++) {
    out[k] = Math.min(bands - 1, Math.floor(Math.sqrt((hi - vals[k]) / (hi - lo)) * bands)) || 0;
  }
  return out;
}

function cost(f, x, y) {
  /**
   * Evaluates the cost, treating a broken (NaN) value as infinitely bad.
   *
   * @param {(x: number, y: number) => number} f Cost function.
   * @param {number} x Position along x.
   * @param {number} y Position along y.
   * @returns {number} f(x, y), or Infinity when that is NaN.
   *
   * Structure:
   * NaN is the only value not equal to itself, so one comparison catches it.
   */
  const v = f(x, y);
  return v === v ? v : Infinity;
}

export function initSwarms(S, P, rng, f) {
  /**
   * Places S swarms of P particles, each swarm in its own quadrant.
   *
   * @param {number} S Number of swarms.
   * @param {number} P Particles per swarm.
   * @param {() => number} rng Uniform random generator.
   * @param {(x: number, y: number) => number} f Cost function.
   * @returns {{ps: object[], bx: number, by: number, bf: number}[]} Swarms with particles
   *   {x, y, vx, vy, bx, by, bf, trail} and the swarm best point and cost.
   *
   * Structure:
   * Swarm s uses quadrant (s mod 2, s div 2 mod 2). Particles start uniformly there
   * with small random velocities; each particle best is its start, and the swarm
   * best is the lowest of those. px, py hold the last position, for drawing.
   */
  const swarms = [];
  for (let s = 0; s < S; s++) {
    const ox = (s % 2) * 0.5;
    const oy = (Math.floor(s / 2) % 2) * 0.5;
    const sw = { ps: [], bx: ox + 0.25, by: oy + 0.25, bf: Infinity };
    for (let k = 0; k < P; k++) {
      const x = ox + 0.5 * rng();
      const y = oy + 0.5 * rng();
      const p = { x, y, px: x, py: y, vx: 0.02 * rng() - 0.01, vy: 0.02 * rng() - 0.01, bx: x, by: y, bf: cost(f, x, y), trail: [] };
      if (p.bf < sw.bf) Object.assign(sw, { bx: x, by: y, bf: p.bf });
      sw.ps.push(p);
    }
    swarms.push(sw);
  }
  return swarms;
}

function move(x, v) {
  /**
   * Moves one coordinate and bounces it off the walls of [0, 1].
   *
   * @param {number} x Current coordinate.
   * @param {number} v Velocity along this axis.
   * @returns {number[]} The new coordinate and velocity, [x, v].
   *
   * Structure:
   * Adds v, mirrors any overshoot back inside and flips v, then clamps
   * so even huge velocities cannot leave the square.
   */
  x += v;
  if (x < 0) { x = -x; v = -v; }
  if (x > 1) { x = 2 - x; v = -v; }
  return [Math.min(1, Math.max(0, x)), v];
}

export function stepSwarm(sw, f, rng, { w = 0.72, c1 = 1.0, c2 = 2.0, vmax = 0.015 } = {}) {
  /**
   * Runs one standard PSO update for every particle of one swarm.
   *
   * @param {object} sw A swarm from initSwarms.
   * @param {(x: number, y: number) => number} f Cost function.
   * @param {() => number} rng Uniform random generator.
   * @param {object} [opts] Inertia w, pull to own best c1, pull to swarm best c2, speed cap vmax.
   * @returns {object} The same swarm, updated in place.
   *
   * Structure:
   * Velocity is inertia plus random pulls toward the particle and swarm bests,
   * clamped per axis. The particle moves and bounces off the walls. Lower costs
   * replace the bests; a NaN cost counts as infinitely bad, so it is never stored.
   */
  for (const p of sw.ps) {
    p.trail.push(p.x, p.y);
    if (p.trail.length > 2 * TRAIL) p.trail.splice(0, 2);
    p.px = p.x;
    p.py = p.y;
    p.vx = w * p.vx + c1 * rng() * (p.bx - p.x) + c2 * rng() * (sw.bx - p.x);
    p.vy = w * p.vy + c1 * rng() * (p.by - p.y) + c2 * rng() * (sw.by - p.y);
    p.vx = Math.min(vmax, Math.max(-vmax, p.vx));
    p.vy = Math.min(vmax, Math.max(-vmax, p.vy));
    [p.x, p.vx] = move(p.x, p.vx);
    [p.y, p.vy] = move(p.y, p.vy);
    const v = cost(f, p.x, p.y);
    if (v < p.bf) Object.assign(p, { bx: p.x, by: p.y, bf: v });
    if (v < sw.bf) Object.assign(sw, { bx: p.x, by: p.y, bf: v });
  }
  return sw;
}

export function links(topology, S) {
  /**
   * Lists who sends their best point to whom for a communication topology.
   *
   * @param {string} topology 'ring', 'star' or 'full'.
   * @param {number} S Number of swarms.
   * @returns {number[][]} Pairs [from, to] with from !== to. Unknown names give [].
   *
   * Structure:
   * ring links each swarm to the next; star links every swarm to and from swarm 0;
   * full links every ordered pair. Fewer than two swarms gives no links.
   */
  const out = [];
  for (let a = 0; a < S && S > 1; a++) {
    if (topology === 'ring') out.push([a, (a + 1) % S]);
    if (topology === 'star' && a > 0) out.push([a, 0], [0, a]);
    if (topology === 'full') for (let b = 0; b < S; b++) if (b !== a) out.push([a, b]);
  }
  return out;
}

export function migrate(swarms, pairs) {
  /**
   * Sends swarm bests along the given links; receivers adopt better ones.
   *
   * @param {object[]} swarms Swarms from initSwarms.
   * @param {number[][]} pairs Links [from, to] from links().
   * @returns {number} How many receivers adopted a better point.
   *
   * Structure:
   * Copies every sender's best first, so the order of pairs does not matter.
   * A receiver with a worse best takes the migrant and moves its worst particle
   * (highest personal best) onto the migrant's position.
   */
  const sent = swarms.map((s) => ({ bx: s.bx, by: s.by, bf: s.bf }));
  let n = 0;
  for (const [a, b] of pairs) {
    const m = sent[a];
    const r = swarms[b];
    if (!(m.bf < r.bf)) continue;
    Object.assign(r, m);
    const worst = r.ps.reduce((q, p) => (p.bf > q.bf ? p : q), r.ps[0]);
    if (worst) Object.assign(worst, { x: m.bx, y: m.by, bx: m.bx, by: m.by, bf: m.bf, trail: [] });
    n++;
  }
  return n;
}

export function spread(sw) {
  /**
   * Measures how tightly a swarm has gathered.
   *
   * @param {object} sw A swarm from initSwarms.
   * @returns {number} Mean distance of the particles from their centroid (0 for no particles).
   *
   * Structure:
   * Averages the positions, then averages each particle's distance from that point.
   */
  const n = sw.ps.length;
  if (!n) return 0;
  const cx = sw.ps.reduce((t, p) => t + p.x, 0) / n;
  const cy = sw.ps.reduce((t, p) => t + p.y, 0) / n;
  return sw.ps.reduce((t, p) => t + Math.hypot(p.x - cx, p.y - cy), 0) / n;
}

function newEpisode(state) {
  /**
   * Starts a fresh landscape, swarms and topology.
   *
   * @param {object} state Module state.
   * @returns {void}
   *
   * Structure:
   * Draws a new landscape, re-seats the swarms in their quadrants, moves to the
   * next topology and clears packets. The heatmap is rebuilt lazily in draw.
   */
  state.land = makeLandscape(state.rng);
  state.swarms = initSwarms(SWARMS, PARTICLES, state.rng, state.land.f);
  state.topology = TOPOLOGIES[state.episode % TOPOLOGIES.length];
  state.packets = [];
  state.t = 0;
  state.calm = 0;
}

export function init(w, h, seed) {
  /**
   * Creates the animation state for a canvas.
   *
   * @param {number} w Canvas width in CSS pixels.
   * @param {number} h Canvas height in CSS pixels.
   * @param {number} seed Integer random seed.
   * @returns {object} State: size, rng, episode, landscape, swarms, topology, packets.
   *
   * Structure:
   * Stores the size and a seeded generator, then starts episode 0.
   */
  const state = { w, h, rng: mulberry32(seed), episode: 0 };
  newEpisode(state);
  return state;
}

export function step(state, dt) {
  /**
   * Advances the simulation by one frame.
   *
   * @param {object} state State from init.
   * @param {number} dt Step in seconds. Zero or bad values do nothing; any positive value is one frame.
   * @returns {void}
   *
   * Structure:
   * Runs a PSO iteration every EVERY frames and exchanges bests every
   * MIGRATE_EVERY frames (spawning one packet per link), then moves packets along.
   * A new episode starts when time is up, or once every swarm has held the same
   * best point, tightly gathered, for CALM frames.
   */
  if (!(dt > 0)) return;
  const { swarms } = state;
  if (state.t % EVERY === 0) for (const sw of swarms) stepSwarm(sw, state.land.f, state.rng);
  state.t++;
  if (state.t % MIGRATE_EVERY === 0) {
    const pairs = links(state.topology, SWARMS);
    for (const [a, b] of pairs) state.packets.push({ a, b, t: 0 });
    migrate(swarms, pairs);
  }
  for (const p of state.packets) p.t += PACKET_SPEED;
  state.packets = state.packets.filter((p) => p.t < 1);
  const agreed = swarms.every((s) => s.bf === swarms[0].bf && spread(s) < 0.02);
  state.calm = agreed ? state.calm + 1 : 0;
  if (state.t >= EPISODE || state.calm > CALM) {
    state.episode++;
    newEpisode(state);
  }
}

function heatmap(state, dpr) {
  /**
   * Returns an image of this episode's banded contour map at full canvas resolution.
   *
   * @param {object} state State from init.
   * @param {number} dpr Device pixels per CSS pixel of the target context.
   * @returns {HTMLCanvasElement|OffscreenCanvas} The map, sized w*dpr by h*dpr.
   *
   * Structure:
   * When the episode changes, colours the bands from renderBands from pale (high
   * cost) to plum (low cost) in an 80x60 image, then scales it smoothly once into a
   * full-size cache. Every frame then blits the cache 1:1, which is cheap even
   * without a GPU.
   */
  const gw = 80;
  const gh = 60;
  if (state.heat && state.heat.episode === state.episode) return state.heat.c;
  const small = pixelLayer(gw, gh);
  const big = offscreen(Math.max(1, Math.round(state.w * dpr)), Math.max(1, Math.round(state.h * dpr)));
  const ramp = new Uint32Array(colourRamp([[0, BG], [1, '#5a2a3f']], (i) => i / 7).buffer);
  renderBands(state.land.f, gw, gh, 8).forEach((b, k) => { small.u32[k] = ramp[b]; });
  small.ctx.putImageData(small.img, 0, 0);
  big.getContext('2d').drawImage(small.canvas, 0, 0, big.width, big.height);
  state.heat = { c: big, episode: state.episode };
  return big;
}

export function draw(ctx, state) {
  /**
   * Paints the contour map, links, packets, trails, particles and label.
   *
   * @param {CanvasRenderingContext2D} ctx Context scaled to CSS pixels.
   * @param {object} state State from init.
   * @returns {void}
   *
   * Structure:
   * Blits the opaque heatmap over the full canvas, draws dashed links between swarm
   * bests with packets riding them, then each swarm's trails, dots and best
   * cross, then the topology label. Particles are drawn part way between their
   * last two PSO positions, so motion stays smooth between iterations.
   */
  const { w, h, swarms } = state;
  const mix = (state.t % EVERY) / EVERY;
  //each particle's screen position, part way between its last two pso positions
  const at = swarms.map((sw) => sw.ps.map((p) => [(p.px + (p.x - p.px) * mix) * w, (p.py + (p.y - p.py) * mix) * h]));
  ctx.drawImage(heatmap(state, ctx.getTransform ? ctx.getTransform().a : 1), 0, 0, w, h);
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.35;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  for (const [a, b] of links(state.topology, SWARMS)) {
    ctx.moveTo(swarms[a].bx * w, swarms[a].by * h);
    ctx.lineTo(swarms[b].bx * w, swarms[b].by * h);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  for (const p of state.packets) {
    const A = swarms[p.a];
    const B = swarms[p.b];
    ctx.beginPath();
    ctx.arc((A.bx + (B.bx - A.bx) * p.t) * w, (A.by + (B.by - A.by) * p.t) * h, 3, 0, 2 * Math.PI);
    ctx.fill();
  }
  swarms.forEach((sw, s) => {
    ctx.strokeStyle = COLOURS[s];
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    sw.ps.forEach((p, i) => {
      ctx.moveTo(...at[s][i]);
      for (let k = p.trail.length - 2; k >= 0; k -= 2) ctx.lineTo(p.trail[k] * w, p.trail[k + 1] * h);
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLOURS[s];
    ctx.strokeStyle = s === 3 ? INK : BG;
    ctx.beginPath();
    for (const [x, y] of at[s]) {
      ctx.moveTo(x + 2.5, y);
      ctx.arc(x, y, 2.5, 0, 2 * Math.PI);
    }
    ctx.fill();
    ctx.stroke();
    const x = sw.bx * w;
    const y = sw.by * h;
    ctx.lineWidth = 3;
    ctx.strokeStyle = s === 3 ? INK : BG;
    ctx.beginPath();
    ctx.moveTo(x - 5, y - 5); ctx.lineTo(x + 5, y + 5);
    ctx.moveTo(x + 5, y - 5); ctx.lineTo(x - 5, y + 5);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = COLOURS[s];
    ctx.stroke();
    ctx.lineWidth = 1;
  });
  ctx.font = '12px system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.lineWidth = 3;
  ctx.strokeStyle = BG;
  ctx.fillStyle = INK;
  const label = `${state.topology} \u00b7 ${SWARMS} swarms \u00d7 ${PARTICLES}`;
  ctx.strokeText(label, 8, 8);
  ctx.fillText(label, 8, 8);
  ctx.lineWidth = 1;
}
