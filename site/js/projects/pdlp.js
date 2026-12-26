//pdlp card: fishnet casting picks a start point, then pdhg spirals into the optimal corner of a 2d lp
import { mulberry32, gauss } from '../lib/rng.js';
import { BG, INK } from '../lib/colour.js';

const M = 5; //number of constraints
const ETA = 0.3; //solve step scale (tau = sigma = ETA / ||A||_F)
const GENS = 3; //fishnet generations
const ROWS = 3; //fishnet grid
const COLS = 4;
const KEEP = 4; //survivors per generation
const GEN_FRAMES = 45; //frames per generation
const GLIDE = 25; //frames the net takes to glide into place
const MAX_IT = 900; //solve gives up here (never hit in tests)
const TOL = 2e-3; //solve is done this close to the optimum
const TRAIL = 240; //trail points kept
const HOLD = 90; //frames to show the answer
const FADE = 30; //frames to fade out before the next program
const TEAL = '#2a7f7a';
const ROSE = '#c2185b';
const GOLD = '#d9a441';
const HUES = ['#c2185b', '#2a7f7a', '#d9a441', '#6a4c93', '#3b7dd8'];

export const STILL_STEPS = GENS * GEN_FRAMES + 160;

function clip01(v) {
  /**
   * Clamps a number to the unit interval.
   *
   * @param {number} v Any number.
   * @returns {number} v limited to [0, 1].
   *
   * Structure:
   * A min and a max.
   */
  return Math.min(1, Math.max(0, v));
}

function dot(a, x) {
  /**
   * Dot product of two 2D vectors.
   *
   * @param {number[]} a First vector.
   * @param {number[]} x Second vector.
   * @returns {number} a . x.
   *
   * Structure:
   * Sums the two products.
   */
  return a[0] * x[0] + a[1] * x[1];
}

export function makeLP(rng, m = M) {
  /**
   * Builds a random two-variable linear program: minimise c.x subject to Ax <= b, 0 <= x <= 1.
   *
   * @param {() => number} rng A uniform [0, 1) generator.
   * @param {number} [m=5] Number of constraints.
   * @returns {{A: number[][], b: number[], c: number[]}} Unit-length constraint normals, bounds and a unit cost.
   *
   * Structure:
   * Normals are spread evenly around the circle with a little jitter. Each bound sits
   * 0.18 to 0.30 beyond the centre (0.5, 0.5), so the centre is always feasible.
   * The cost direction is a random unit vector.
   */
  const A = [];
  const b = [];
  for (let i = 0; i < m; i++) {
    const t = (2 * Math.PI * i) / m + (rng() - 0.5) * 0.6;
    A.push([Math.cos(t), Math.sin(t)]);
    b.push(dot(A[i], [0.5, 0.5]) + 0.18 + 0.12 * rng());
  }
  const phi = 2 * Math.PI * rng();
  return { A, b, c: [Math.cos(phi), Math.sin(phi)] };
}

export function clipPolygon(A, b) {
  /**
   * Finds the feasible region: the unit box cut by every half-plane a.x <= b.
   *
   * @param {number[][]} A Constraint normals.
   * @param {number[]} b Constraint bounds.
   * @returns {number[][]} Polygon vertices in order; empty when the program is infeasible.
   *
   * Structure:
   * Sutherland-Hodgman clipping. For each half-plane, walks the polygon edges, keeps
   * inside vertices and adds the crossing point wherever an edge changes side.
   */
  let poly = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let i = 0; i < A.length && poly.length; i++) {
    const out = [];
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k];
      const q = poly[(k + 1) % poly.length];
      const fp = dot(A[i], p) - b[i];
      const fq = dot(A[i], q) - b[i];
      if (fp <= 0) out.push(p);
      if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
        const t = fp / (fp - fq);
        out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
    poly = out;
  }
  return poly;
}

export function lpOptimum(lp, poly) {
  /**
   * Gives the exact optimum: the polygon vertex with the lowest cost.
   *
   * @param {{c: number[]}} lp The program (only the cost is used).
   * @param {number[][]} poly Feasible polygon vertices (non-empty).
   * @returns {{x: number[], val: number}} The best vertex and its cost.
   *
   * Structure:
   * A linear cost over a convex polygon is lowest at a vertex, so it checks each one.
   */
  let best = poly[0];
  for (const v of poly) if (dot(lp.c, v) < dot(lp.c, best)) best = v;
  return { x: best, val: dot(lp.c, best) };
}

export function stepSizes(A, eta = ETA) {
  /**
   * Picks the primal and dual step sizes.
   *
   * @param {number[][]} A Constraint normals.
   * @param {number} [eta=ETA] Step scale, below 1.
   * @returns {{tau: number, sigma: number}} Equal steps with tau * sigma * ||A||^2 < 1.
   *
   * Structure:
   * The Frobenius norm bounds the spectral norm, so eta / ||A||_F is safe for eta < 1.
   */
  let f = 0;
  for (const a of A) f += a[0] * a[0] + a[1] * a[1];
  const s = eta / Math.sqrt(Math.max(f, 1e-12));
  return { tau: s, sigma: s };
}

export function pdhgStep(lp, x, y, tau, sigma) {
  /**
   * Runs one Primal Dual Hybrid Gradient iteration.
   *
   * @param {{A: number[][], b: number[], c: number[]}} lp The program.
   * @param {number[]} x Primal point (length 2).
   * @param {number[]} y Dual values, one per constraint.
   * @param {number} tau Primal step size.
   * @param {number} sigma Dual step size.
   * @returns {{x: number[], y: number[]}} The new primal and dual iterates.
   *
   * Structure:
   * Primal: x moves against c + A^T y and is clipped to the box. Dual: y moves along
   * the constraint violation at the extrapolated point 2x_new - x and is clipped at zero.
   */
  const { A, b, c } = lp;
  let g0 = c[0];
  let g1 = c[1];
  for (let i = 0; i < A.length; i++) {
    g0 += A[i][0] * y[i];
    g1 += A[i][1] * y[i];
  }
  const xn = [clip01(x[0] - tau * g0), clip01(x[1] - tau * g1)];
  const xe = [2 * xn[0] - x[0], 2 * xn[1] - x[1]];
  return { x: xn, y: A.map((a, i) => Math.max(0, y[i] + sigma * (dot(a, xe) - b[i]))) };
}

export function fitness(lp, x) {
  /**
   * Scores a start point for fishnet selection (lower is better).
   *
   * @param {{A: number[][], b: number[], c: number[]}} lp The program.
   * @param {number[]} x Point to score.
   * @returns {number} Cost plus 10 times the total constraint violation.
   *
   * Structure:
   * Sums the positive parts of Ax - b, weights them by 10 and adds c.x.
   */
  let v = 0;
  for (let i = 0; i < lp.A.length; i++) v += Math.max(0, dot(lp.A[i], x) - lp.b[i]);
  return dot(lp.c, x) + 10 * v;
}

export function castNet(rows, cols, lo, hi) {
  /**
   * Casts the first fishnet: a grid of start points thrown out from the box centre.
   *
   * @param {number} rows Grid rows.
   * @param {number} cols Grid columns.
   * @param {number} lo Lowest coordinate.
   * @param {number} hi Highest coordinate.
   * @returns {{x: number[], from: number[]}[]} Points in row-major order; from is where each glides in from.
   *
   * Structure:
   * Spaces points evenly between lo and hi on both axes (one row or column sits at lo).
   */
  const pop = [];
  const dx = (hi - lo) / Math.max(1, cols - 1);
  const dy = (hi - lo) / Math.max(1, rows - 1);
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) pop.push({ x: [lo + k * dx, lo + r * dy], from: [0.5, 0.5] });
  }
  return pop;
}

export function evolve(pop, lp, rng, keep = KEEP, sd = 0.08) {
  /**
   * Re-casts the fishnet with selection, crossover and mutation.
   *
   * @param {{x: number[]}[]} pop Current points.
   * @param {object} lp The program, used for fitness.
   * @param {() => number} rng A uniform [0, 1) generator.
   * @param {number} [keep=KEEP] Number of best points kept unchanged.
   * @param {number} [sd=0.08] Mutation size.
   * @returns {{x: number[], from: number[]}[]} A new population of the same length, best first.
   *
   * Structure:
   * Sorts by fitness and keeps the best few (elitism). Each other slot is the midpoint
   * of two random survivors plus Gaussian jitter, clipped to the box. Each point records
   * where it came from (its old spot, or its parents' midpoint) so the net can glide.
   */
  const elite = pop.slice().sort((p, q) => fitness(lp, p.x) - fitness(lp, q.x)).slice(0, Math.max(1, keep));
  const out = elite.map((p) => ({ x: p.x, from: p.x }));
  while (out.length < pop.length) {
    const p = elite[Math.floor(rng() * elite.length)];
    const q = elite[Math.floor(rng() * elite.length)];
    const mid = [(p.x[0] + q.x[0]) / 2, (p.x[1] + q.x[1]) / 2];
    out.push({ x: mid.map((v) => clip01(v + sd * gauss(rng))), from: mid });
  }
  return out;
}

export function init(w, h, seed) {
  /**
   * Builds a new scene: a random program and a freshly cast fishnet.
   *
   * @param {number} w Canvas width in CSS pixels.
   * @param {number} h Canvas height in CSS pixels.
   * @param {number} seed Integer seed.
   * @returns {object} The scene state.
   *
   * Structure:
   * Draws programs until one is feasible (always the first, by construction), then
   * finds its exact optimum, the step sizes and a 4 x 3 net over [0.1, 0.9]^2.
   */
  const rng = mulberry32(seed);
  let lp;
  let poly;
  do {
    lp = makeLP(rng);
    poly = clipPolygon(lp.A, lp.b);
  } while (poly.length < 3);
  const pop = castNet(ROWS, COLS, 0.1, 0.9);
  return {
    w, h, seed, rng, lp, poly, opt: lpOptimum(lp, poly), ...stepSizes(lp.A),
    f: 0, gen: 0, pop, cur: null, trail: [], it: 0, hold: 0,
  };
}

export function step(s, dt) {
  /**
   * Advances the scene by one frame.
   *
   * @param {object} s Scene state from init (mutated).
   * @param {number} dt Step length in seconds (unused: the scene is frame-based, so any dt is safe).
   * @returns {void}
   *
   * Structure:
   * Fishnet act: every GEN_FRAMES the net is evolved; after the last generation the
   * fittest point starts the solve with zero duals.
   * Solve act: one PDHG step per frame, recorded in the trail, until the iterate is
   * within TOL of the optimum or MAX_IT is reached. Then it holds, fades and reseeds.
   */
  s.f++;
  if (s.pop) {
    if (s.f % GEN_FRAMES) return;
    if (++s.gen < GENS) s.pop = evolve(s.pop, s.lp, s.rng);
    else {
      s.cur = { x: evolve(s.pop, s.lp, s.rng)[0].x, y: new Array(s.lp.A.length).fill(0) };
      s.trail = [s.cur.x];
      s.pop = null;
    }
  } else if (!s.hold) {
    s.cur = pdhgStep(s.lp, s.cur.x, s.cur.y, s.tau, s.sigma);
    s.trail.push(s.cur.x);
    if (s.trail.length > TRAIL) s.trail.shift();
    s.it++;
    if (Math.hypot(s.cur.x[0] - s.opt.x[0], s.cur.x[1] - s.opt.x[1]) < TOL || s.it >= MAX_IT) s.hold = 1;
  } else if (++s.hold > HOLD + FADE) Object.assign(s, init(s.w, s.h, s.seed + 1));
}

function view(w, h) {
  /**
   * Places the unit box as a centred square on the canvas.
   *
   * @param {number} w Canvas width.
   * @param {number} h Canvas height.
   * @returns {{ox: number, oy: number, side: number}} The square's left, top and side, in px.
   *
   * Structure:
   * The square fills the shorter side less a small margin.
   */
  const side = Math.max(1, Math.min(w, h) - 2 * Math.min(24, Math.min(w, h) * 0.1));
  return { ox: (w - side) / 2, oy: (h - side) / 2, side };
}

function toScreen(v, p) {
  /**
   * Maps a point in box units to canvas pixels.
   *
   * @param {{ox: number, oy: number, side: number}} v View from view().
   * @param {number[]} p Point [x, y] in [0, 1]^2.
   * @returns {number[]} [x, y] in canvas pixels.
   *
   * Structure:
   * Scales into the square and flips y, so up is up.
   */
  return [v.ox + p[0] * v.side, v.oy + (1 - p[1]) * v.side];
}

function tracePath(ctx, v, pts, close) {
  /**
   * Starts a new path through points given in box units.
   *
   * @param {CanvasRenderingContext2D} ctx Drawing context.
   * @param {object} v View from view().
   * @param {number[][]} pts Points [x, y] in box units.
   * @param {boolean} [close] True to close the shape.
   * @returns {void}
   *
   * Structure:
   * Begins a path, adds a line to each mapped point, and closes it if asked.
   * The caller strokes or fills it.
   */
  ctx.beginPath();
  for (const p of pts) ctx.lineTo(...toScreen(v, p));
  if (close) ctx.closePath();
}

function drawLP(ctx, v, lp, poly) {
  /**
   * Draws the program: box, feasible polygon, constraint lines and cost arrow.
   *
   * @param {CanvasRenderingContext2D} ctx Drawing context.
   * @param {object} v View from view().
   * @param {{A: number[][], b: number[], c: number[]}} lp The program.
   * @param {number[][]} poly Feasible polygon.
   * @returns {void}
   *
   * Structure:
   * Outlines the box, fills and strokes the polygon, draws each constraint as a long
   * dashed line clipped to the box, then a gold arrow along -c (downhill) in the right margin.
   */
  ctx.strokeStyle = 'rgba(58,42,48,0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(v.ox, v.oy, v.side, v.side);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = TEAL;
  ctx.fillStyle = 'rgba(42,127,122,0.16)';
  tracePath(ctx, v, poly, true);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.rect(v.ox, v.oy, v.side, v.side);
  ctx.clip();
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.6;
  lp.A.forEach((a, i) => {
    const p = [a[0] * lp.b[i], a[1] * lp.b[i]];
    ctx.strokeStyle = HUES[i % HUES.length];
    tracePath(ctx, v, [[p[0] - 2 * a[1], p[1] + 2 * a[0]], [p[0] + 2 * a[1], p[1] - 2 * a[0]]]);
    ctx.stroke();
  });
  ctx.restore();

  //cost arrow in the right margin, pointing downhill (along -c)
  const cx = v.ox * 1.5 + v.side;
  const cy = v.oy + 28;
  const d = [-lp.c[0], lp.c[1]];
  const tip = [cx + 14 * d[0], cy + 14 * d[1]];
  const ang = Math.atan2(d[1], d[0]);
  ctx.strokeStyle = GOLD;
  ctx.fillStyle = GOLD;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 14 * d[0], cy - 14 * d[1]);
  ctx.lineTo(tip[0], tip[1]);
  ctx.stroke();
  ctx.beginPath();
  for (const a of [0, 2.6, -2.6]) ctx.lineTo(tip[0] + 7 * Math.cos(ang + a), tip[1] + 7 * Math.sin(ang + a));
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('cost', cx - 11, cy + 32);
}

function drawNet(ctx, v, s) {
  /**
   * Draws the fishnet mesh as it glides into place, then marks the survivors.
   *
   * @param {CanvasRenderingContext2D} ctx Drawing context.
   * @param {object} v View from view().
   * @param {object} s Scene state (fishnet act).
   * @returns {void}
   *
   * Structure:
   * Each point eases from its origin to its spot over GLIDE frames. Mesh lines join
   * grid neighbours by index. Once settled, the points selection will keep turn rose.
   */
  const k = s.f % GEN_FRAMES;
  const e = 1 - (1 - Math.min(1, k / GLIDE)) ** 3;
  const at = s.pop.map((p) => toScreen(v, [p.from[0] + e * (p.x[0] - p.from[0]), p.from[1] + e * (p.x[1] - p.from[1])]));
  const fit = s.pop.map((p) => fitness(s.lp, p.x));
  const cut = fit.slice().sort((p, q) => p - q)[KEEP - 1];
  ctx.strokeStyle = 'rgba(58,42,48,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  at.forEach((p, i) => {
    for (const j of [i % COLS < COLS - 1 ? i + 1 : -1, i + COLS]) {
      if (j < 0 || j >= at.length) continue;
      ctx.moveTo(...p);
      ctx.lineTo(...at[j]);
    }
  });
  ctx.stroke();
  at.forEach((p, i) => {
    const kept = k >= GLIDE && fit[i] <= cut;
    const r = kept ? 2.5 : 1.5;
    ctx.fillStyle = kept ? ROSE : INK;
    ctx.fillRect(p[0] - r, p[1] - r, 2 * r, 2 * r);
  });
}

function drawSolve(ctx, v, s) {
  /**
   * Draws the PDHG trail, the current iterate and, once solved, a gold ring on the optimum.
   *
   * @param {CanvasRenderingContext2D} ctx Drawing context.
   * @param {object} v View from view().
   * @param {object} s Scene state (solve act).
   * @returns {void}
   *
   * Structure:
   * Strokes the trail in eight pieces with opacity rising from old to new, then a dot at the
   * iterate and a gold ring around the exact optimum while holding.
   */
  const t = s.trail;
  ctx.strokeStyle = ROSE;
  ctx.lineWidth = 1.5;
  for (let c = 0; c < 8; c++) {
    const a = Math.floor((c * (t.length - 1)) / 8);
    const b = Math.floor(((c + 1) * (t.length - 1)) / 8);
    if (b <= a) continue;
    ctx.globalAlpha = 0.15 + (0.85 * (c + 1)) / 8;
    tracePath(ctx, v, t.slice(a, b + 1));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = ROSE;
  ctx.beginPath();
  ctx.arc(...toScreen(v, s.cur.x), 3, 0, 2 * Math.PI);
  ctx.fill();
  if (!s.hold) return;
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(...toScreen(v, s.opt.x), 8, 0, 2 * Math.PI);
  ctx.stroke();
}

export function draw(ctx, s) {
  /**
   * Paints the whole card: program, fishnet or PDHG trail, dual bars and caption.
   *
   * @param {CanvasRenderingContext2D} ctx Context scaled to CSS pixels.
   * @param {object} s Scene state.
   * @returns {void}
   *
   * Structure:
   * Fills the background, draws the program, then the act in progress. Adds one bar
   * per dual value (in its constraint's colour) at the bottom left, a caption at the
   * top left, and a background-coloured veil during the end fade.
   */
  const { w, h, lp } = s;
  const v = view(w, h);
  ctx.globalAlpha = 1;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, w, h);
  drawLP(ctx, v, lp, s.poly);
  if (s.pop) drawNet(ctx, v, s);
  else drawSolve(ctx, v, s);

  const y = s.cur ? s.cur.y : lp.b.map(() => 0);
  ctx.globalAlpha = 0.8;
  y.forEach((val, i) => {
    const bh = Math.max(1, Math.min(30, 30 * val));
    ctx.fillStyle = HUES[i % HUES.length];
    ctx.fillRect(10 + i * 8, h - 10 - bh, 6, bh);
  });
  ctx.globalAlpha = 1;
  ctx.fillStyle = INK;
  ctx.fillText('duals y', 10, h - 46);
  const cap = s.pop ? `fishnet casting: generation ${s.gen + 1}/${GENS}` : `PDHG iteration ${s.it}`;
  ctx.fillText(s.hold ? `${cap}: optimal corner` : cap, 10, 18);
  if (s.hold > HOLD) {
    ctx.globalAlpha = (s.hold - HOLD) / FADE;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }
}
