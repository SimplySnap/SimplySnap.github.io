//xy synchrony: coloured oscillators on a small graph slowly pull each other into step
import { mulberry32, gauss } from '../lib/rng.js';
import { BG, INK } from '../lib/colour.js';

const TAU = 2 * Math.PI;
const N = 14;
const CHORDS = [8, 5, 11]; //long-range edges per episode, cycled
const NOISE = 0.02; //xy-model temperature
export const STILL_STEPS = 900;

export function buildGraph(n, chords, rng) {
  /**
   * Builds a ring graph with a few random long-range chords.
   *
   * @param {number} n Number of nodes.
   * @param {number} chords Chords to add. Capped at the number of free node pairs.
   * @param {() => number} rng Uniform [0, 1) generator.
   * @returns {{n: number, A: Float32Array, deg: Uint16Array, edges: Array<[number, number, boolean]>}}
   *   The adjacency matrix, node degrees and edge list (third entry marks a chord).
   *
   * Structure:
   * Links each node to the next one around the ring, then adds random chords.
   * Self-loops and repeated edges are refused, and a try limit keeps the loop finite.
   */
  const A = new Float32Array(n * n);
  const deg = new Uint16Array(n);
  const edges = [];
  function add(i, j, chord) {
    /**
     * Adds one undirected edge unless it is a self-loop or already present.
     *
     * @param {number} i First node.
     * @param {number} j Second node.
     * @param {boolean} chord True for a long-range chord.
     * @returns {boolean} True when the edge was added.
     *
     * Structure:
     * Checks the matrix, then sets both entries, bumps both degrees and records the edge.
     */
    if (i === j || A[i * n + j]) return false;
    A[i * n + j] = A[j * n + i] = 1;
    deg[i]++;
    deg[j]++;
    edges.push([i, j, chord]);
    return true;
  }
  for (let i = 0; i < n && n > 1; i++) add(i, (i + 1) % n, false);
  const free = (n * (n - 1)) / 2 - edges.length;
  let left = Math.min(Math.max(0, chords | 0), free);
  for (let t = 0; left > 0 && t < 5000; t++) {
    if (add(Math.floor(rng() * n), Math.floor(rng() * n), true)) left--;
  }
  return { n, A, deg, edges };
}

export function initPhases(n, rng, spread = 0.2, omega0 = 0.8) {
  /**
   * Draws random starting phases and natural frequencies.
   *
   * @param {number} n Number of oscillators.
   * @param {() => number} rng Uniform [0, 1) generator.
   * @param {number} [spread=0.2] Half-width of the frequency spread (rad/s).
   * @param {number} [omega0=0.8] Mean frequency (rad/s), so colours keep cycling after sync.
   * @returns {{theta: Float64Array, omega: Float64Array}} Phases in [0, 2pi) and frequencies.
   *
   * Structure:
   * Phases are uniform on the circle. Frequencies are uniform in omega0 +/- spread.
   */
  const theta = new Float64Array(n);
  const omega = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    theta[i] = rng() * TAU;
    omega[i] = omega0 + (2 * rng() - 1) * spread;
  }
  return { theta, omega };
}

export function stepXY(theta, omega, g, K, T, dt, rng) {
  /**
   * Advances every phase by one step of the noisy graph XY (Kuramoto) model.
   *
   * @param {Float64Array} theta Phases, updated in place.
   * @param {Float64Array} omega Natural frequencies.
   * @param {{n: number, A: Float32Array, edges: Array}} g The graph.
   * @param {number} K Coupling strength. Negative values push neighbours apart.
   * @param {number} T Noise temperature (0 for none).
   * @param {number} dt Time step in seconds. Non-positive or NaN does nothing; large values are clamped.
   * @param {() => number} rng Uniform [0, 1) generator for the noise.
   * @returns {Float64Array} The same theta array.
   *
   * Structure:
   * Computes every pull from the old phases first: K / meanDegree times the sum of
   * sin(theta_j - theta_i) over neighbours. Then applies drift, pull and Gaussian
   * noise in one Euler step and wraps the result into [0, 2pi).
   */
  if (!(dt > 0)) return theta;
  dt = Math.min(dt, 0.1);
  const n = g.n;
  const k = K / Math.max(1, (2 * g.edges.length) / n);
  const pull = g.tmp || (g.tmp = new Float64Array(n));
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) if (g.A[i * n + j]) s += Math.sin(theta[j] - theta[i]);
    pull[i] = k * s;
  }
  const amp = T > 0 ? Math.sqrt(2 * T * dt) : 0;
  for (let i = 0; i < n; i++) {
    const x = theta[i] + dt * (omega[i] + pull[i]) + (amp ? amp * gauss(rng) : 0);
    theta[i] = ((x % TAU) + TAU) % TAU;
  }
  return theta;
}

export function orderParam(theta) {
  /**
   * Measures how synchronised the phases are.
   *
   * @param {ArrayLike<number>} theta Phases in radians.
   * @returns {number} r in [0, 1]: 1 when all phases agree, near 0 when spread evenly.
   *
   * Structure:
   * Averages the unit vectors (cos, sin) of all phases and returns the length. Empty gives 0.
   */
  const n = theta.length;
  if (!n) return 0;
  let c = 0;
  let s = 0;
  for (let i = 0; i < n; i++) {
    c += Math.cos(theta[i]);
    s += Math.sin(theta[i]);
  }
  return Math.min(1, Math.hypot(c, s) / n);
}

export function fiedler(g, iters = 300) {
  /**
   * Estimates the spectral gap lambda2 of the graph Laplacian.
   *
   * @param {{n: number, A: Float32Array, deg: Uint16Array}} g The graph.
   * @param {number} [iters=300] Power iterations.
   * @returns {number} lambda2 (0 when the graph is disconnected or has under 2 nodes).
   *
   * Structure:
   * Runs power iteration on M = cI - L with c = 2 * maxDegree + 1, so the top
   * eigenvector of M is the bottom one of L. The all-ones direction is removed every
   * round. lambda2 is c minus the final Rayleigh quotient.
   */
  const n = g.n;
  if (n < 2) return 0;
  let c = 1;
  for (let i = 0; i < n; i++) c = Math.max(c, 2 * g.deg[i] + 1);
  let v = Float64Array.from({ length: n }, (_, i) => i - (n - 1) / 2 + 0.3 * Math.sin(i));
  let q = 0;
  for (let t = 0; t < iters; t++) {
    const mean = v.reduce((a, b) => a + b, 0) / n;
    for (let i = 0; i < n; i++) v[i] -= mean;
    const len = Math.hypot(...v) || 1;
    const u = new Float64Array(n);
    q = 0;
    for (let i = 0; i < n; i++) {
      let lv = g.deg[i] * v[i];
      for (let j = 0; j < n; j++) if (g.A[i * n + j]) lv -= v[j];
      u[i] = (c * v[i] - lv) / len;
      q += (u[i] * v[i]) / len;
    }
    v = u;
  }
  return Math.max(0, c - q);
}

export function couplingAt(t, rate = 0.25, kMax = 3) {
  /**
   * Gives the coupling strength at a time in the episode.
   *
   * @param {number} t Seconds since the episode began.
   * @param {number} [rate=0.25] Growth per second.
   * @param {number} [kMax=3] Ceiling.
   * @returns {number} K in [0, kMax].
   *
   * Structure:
   * A linear ramp clamped to [0, kMax], so the graph starts free and is pulled together.
   */
  return Math.min(kMax, Math.max(0, rate * t));
}

function newEpisode(s) {
  /**
   * Starts a fresh desync-to-sync run on a new graph.
   *
   * @param {object} s The module state (mutated).
   * @returns {void}
   *
   * Structure:
   * Picks the next chord count, builds the graph, draws new phases, resets the
   * clock and recomputes lambda2.
   */
  s.g = buildGraph(N, CHORDS[s.episode++ % CHORDS.length], s.rng);
  Object.assign(s, initPhases(N, s.rng), { t: 0, syncFor: 0, end: 0, lambda2: fiedler(s.g) });
  s.r = orderParam(s.theta);
}

export function init(w, h, seed) {
  /**
   * Creates the XY animation state.
   *
   * @param {number} w Canvas width in CSS px.
   * @param {number} h Canvas height in CSS px.
   * @param {number} seed Integer seed.
   * @returns {object} State: rng, graph, phases, node positions and the episode clock.
   *
   * Structure:
   * Lays the nodes on a circle centred in the canvas, then starts the first episode.
   */
  const R = 0.38 * Math.min(w, h);
  const pos = Array.from({ length: N }, (_, i) => {
    const a = (i / N) * TAU - Math.PI / 2;
    return { x: w / 2 + R * Math.cos(a), y: h / 2 + R * Math.sin(a) };
  });
  const s = { w, h, pos, rng: mulberry32(seed), episode: 0 };
  newEpisode(s);
  return s;
}

export function step(s, dt) {
  /**
   * Advances the animation by one step.
   *
   * @param {object} s The state from init (mutated).
   * @param {number} dt Seconds to advance. Non-positive or NaN does nothing.
   * @returns {void}
   *
   * Structure:
   * Ramps the coupling, steps the phases and updates r. Once r stays above 0.98
   * for 3 s, or after 30 s, a 0.4 s fade-out runs and a new episode begins.
   */
  if (!(dt > 0)) return;
  dt = Math.min(dt, 0.1);
  s.t += dt;
  stepXY(s.theta, s.omega, s.g, couplingAt(s.t), NOISE, dt, s.rng);
  s.r = orderParam(s.theta);
  s.syncFor = s.r > 0.98 ? s.syncFor + dt : 0;
  if (s.end > 0 || s.syncFor > 3 || s.t > 30) s.end += dt;
  if (s.end >= 0.4) newEpisode(s);
}

export function draw(ctx, s) {
  /**
   * Paints the graph, the sync readout and any episode fade.
   *
   * @param {CanvasRenderingContext2D} ctx Context scaled to CSS px.
   * @param {object} s The state.
   * @returns {void}
   *
   * Structure:
   * Fills the background. Each edge gets darker as its two phases agree; chords curve
   * toward the centre. Nodes are coloured by phase (hue = theta). Bottom-left, an arc
   * filled in proportion to r sits beside the r and lambda2 values. A background-coloured veil fades
   * episodes out and in.
   */
  const { w, h, pos, theta } = s;
  ctx.globalAlpha = 1;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  for (const [i, j, chord] of s.g.edges) {
    const a = pos[i];
    const b = pos[j];
    ctx.globalAlpha = 0.1 + 0.65 * ((1 + Math.cos(theta[i] - theta[j])) / 2) ** 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    if (chord) ctx.quadraticCurveTo((a.x + b.x) / 4 + w / 4, (a.y + b.y) / 4 + h / 4, b.x, b.y);
    else ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const nr = Math.max(1, Math.min(9, Math.min(w, h) / 30));
  for (let i = 0; i < N; i++) {
    ctx.fillStyle = `hsl(${(theta[i] * 180) / Math.PI}, 60%, 55%)`;
    ctx.beginPath();
    ctx.arc(pos[i].x, pos[i].y, nr, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(18, h - 18, 8, -Math.PI / 2, -Math.PI / 2 + TAU * s.r);
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = '12px system-ui';
  ctx.textBaseline = 'middle';
  ctx.fillText(`sync r ${s.r.toFixed(2)}   \u03bb\u2082 ${s.lambda2.toFixed(2)}`, 34, h - 18);
  const veil = Math.max(s.end / 0.4, 1 - s.t / 0.4);
  if (veil > 0) {
    ctx.globalAlpha = Math.min(1, veil);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }
}
