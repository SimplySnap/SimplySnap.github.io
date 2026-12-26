//gnca card: a graph cellular automaton (fill) and a model learning its rule (rings)
import { mulberry32 } from '../lib/rng.js';
import { BG, INK } from '../lib/colour.js';

const N = 40; //nodes
const K = 3; //nearest neighbours per node (before symmetrising)
const P_LIVE = 0.4; //starting live fraction
const TRUE = { a: 0.29, b: 0.635 }; //hidden rule: live when a < neighbour mean < b
const START = { a: 0.05, b: 0.95 }; //the model's first, wrong guess
const SHARP = 60; //steepness of the model's smooth bump
const TAU = 5; //learning time constant, in epochs
const FLIP = 0.02; //chance a node is nudged before each tick, so the state never freezes
const PERIOD = 45; //frames per tick
const TRAVEL = 20; //frames the messages take to cross an edge
const EPOCHS = 24;
const HOLD = 60;
const HIST = 24; //loss points kept for the sparkline

export const STILL_STEPS = PERIOD * 18;

function sig(z) {
  /**
   * The logistic sigmoid.
   *
   * @param {number} z Any number.
   * @returns {number} 1 / (1 + e^-z), in [0, 1].
   *
   * Structure:
   * One exponential.
   */
  return 1 / (1 + Math.exp(-z));
}

function dist2(x, y, i, j) {
  /**
   * Gives the squared distance between two nodes.
   *
   * @param {Float32Array} x Node x positions.
   * @param {Float32Array} y Node y positions.
   * @param {number} i First node.
   * @param {number} j Second node.
   * @returns {number} (x_i - x_j)^2 + (y_i - y_j)^2.
   *
   * Structure:
   * Squares and adds the two coordinate gaps (no square root is needed to compare).
   */
  return (x[i] - x[j]) ** 2 + (y[i] - y[j]) ** 2;
}

export function makeGraph(n, k, rng) {
  /**
   * Builds a random spatial graph: spread-out points joined to their nearest neighbours.
   *
   * @param {number} n Number of nodes (at least 1).
   * @param {number} k Neighbours per node; clamped to n - 1.
   * @param {() => number} rng A uniform [0, 1) generator.
   * @returns {{x: Float32Array, y: Float32Array, nbr: number[][]}} Positions in [0, 1]^2 and
   *   symmetric neighbour lists (no self-loops).
   *
   * Structure:
   * Places each point by rejection sampling: up to 30 tries to land at least
   * 0.7 / sqrt(n) from every earlier point, else the last try is kept. Each node then
   * links to its k nearest nodes, and every link is added in both directions.
   */
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const min2 = 0.49 / n;
  for (let i = 0; i < n; i++) {
    for (let t = 0; t < 30; t++) {
      x[i] = rng();
      y[i] = rng();
      let ok = true;
      for (let j = 0; j < i && ok; j++) ok = dist2(x, y, i, j) >= min2;
      if (ok) break;
    }
  }
  const sets = Array.from({ length: n }, () => new Set());
  const kk = Math.max(0, Math.min(k, n - 1));
  for (let i = 0; i < n; i++) {
    const near = [...Array(n).keys()].filter((j) => j !== i).sort((p, q) => dist2(x, y, i, p) - dist2(x, y, i, q));
    for (const j of near.slice(0, kk)) {
      sets[i].add(j);
      sets[j].add(i);
    }
  }
  return { x, y, nbr: sets.map((s) => [...s]) };
}

export function neighbourMean(s, nbr) {
  /**
   * Averages each node's neighbour states (the message-passing step of a graph network).
   *
   * @param {Float32Array} s Node states in [0, 1].
   * @param {number[][]} nbr Neighbour lists.
   * @returns {Float32Array} Mean neighbour state per node; 0 for a node with no neighbours.
   *
   * Structure:
   * Sums the neighbours' states and divides by the degree.
   */
  const m = new Float32Array(s.length);
  nbr.forEach((list, i) => {
    let sum = 0;
    for (const j of list) sum += s[j];
    m[i] = list.length ? sum / list.length : 0;
  });
  return m;
}

export function trueRule(m, a, b) {
  /**
   * The hidden automaton rule, a graph version of the Game of Life's "just enough" band.
   *
   * @param {number} m Mean neighbour state.
   * @param {number} a Lower edge of the live band.
   * @param {number} b Upper edge of the live band.
   * @returns {0 | 1} 1 when a < m < b, else 0.
   *
   * Structure:
   * A hard threshold on both sides.
   */
  return m > a && m < b ? 1 : 0;
}

export function learnedRule(m, a, b, k = SHARP) {
  /**
   * The model's smooth guess at the rule: a soft bump between a and b.
   *
   * @param {number} m Mean neighbour state.
   * @param {number} a Learned lower edge.
   * @param {number} b Learned upper edge.
   * @param {number} [k=SHARP] Steepness of the edges.
   * @returns {number} Predicted chance of being live, in (0, 1).
   *
   * Structure:
   * Multiplies a rising sigmoid at a by a falling sigmoid at b.
   */
  return sig(k * (m - a)) * sig(k * (b - m));
}

export function paramsAt(epoch, from, to, tau = TAU) {
  /**
   * Gives the model's parameters after some epochs of training.
   *
   * @param {number} epoch Epochs trained (negative counts as 0).
   * @param {{a: number, b: number}} from Starting parameters.
   * @param {{a: number, b: number}} to True parameters.
   * @param {number} [tau=TAU] Learning time constant.
   * @returns {{a: number, b: number}} Parameters partway from `from` to `to`.
   *
   * Structure:
   * A learning curve: moves a fraction 1 - exp(-epoch / tau) of the way to the target.
   */
  const f = 1 - Math.exp(-Math.max(0, epoch) / tau);
  return { a: from.a + f * (to.a - from.a), b: from.b + f * (to.b - from.b) };
}

export function mse(p, q) {
  /**
   * Mean squared error between two arrays.
   *
   * @param {ArrayLike<number>} p Predictions.
   * @param {ArrayLike<number>} q Targets (same length).
   * @returns {number} The mean of (p - q)^2; 0 for empty arrays.
   *
   * Structure:
   * One loop summing squared differences.
   */
  let e = 0;
  for (let i = 0; i < p.length; i++) e += (p[i] - q[i]) ** 2;
  return p.length ? e / p.length : 0;
}

function randomState(n, rng) {
  /**
   * Draws a fresh random node state.
   *
   * @param {number} n Number of nodes.
   * @param {() => number} rng A uniform [0, 1) generator.
   * @returns {Float32Array} Each node live (1) with chance P_LIVE, else 0.
   *
   * Structure:
   * One uniform draw per node.
   */
  return Float32Array.from({ length: n }, () => (rng() < P_LIVE ? 1 : 0));
}

export function init(w, h, seed) {
  /**
   * Builds a new scene: a graph, a random state and an untrained model.
   *
   * @param {number} w Canvas width in CSS pixels.
   * @param {number} h Canvas height in CSS pixels.
   * @param {number} seed Integer seed.
   * @returns {object} The scene state.
   *
   * Structure:
   * Seeds the generator, builds the graph and state, and zeroes the counters.
   */
  const rng = mulberry32(seed);
  const g = makeGraph(N, K, rng);
  return { w, h, seed, rng, g, s: randomState(N, rng), pred: new Float32Array(N), epoch: 0, f: 0, hold: 0, loss: [] };
}

export function tick(st) {
  /**
   * Runs one automaton tick and one training epoch.
   *
   * @param {object} st Scene state (mutated).
   * @returns {void}
   *
   * Structure:
   * Nudges a few random nodes, passes messages (neighbour means), then the true rule
   * gives the next state and the model predicts it. The loss is logged and the epoch
   * advances. A nearly dead or nearly full graph is reseeded so the scene never stalls.
   */
  const { s, rng } = st;
  for (let i = 0; i < s.length; i++) if (rng() < FLIP) s[i] = 1 - s[i];
  const m = neighbourMean(s, st.g.nbr);
  const p = paramsAt(st.epoch, START, TRUE);
  st.pred = m.map((v) => learnedRule(v, p.a, p.b));
  let next = m.map((v) => trueRule(v, TRUE.a, TRUE.b));
  st.loss.push(mse(st.pred, next));
  if (st.loss.length > HIST) st.loss.shift();
  const live = next.reduce((u, v) => u + v, 0) / Math.max(1, next.length);
  if (live < 0.08 || live > 0.92) next = randomState(s.length, rng);
  st.s = next;
  st.epoch++;
}

export function step(st, dt) {
  /**
   * Advances the scene by one frame.
   *
   * @param {object} st Scene state (mutated).
   * @param {number} dt Step length in seconds (unused: the scene is frame-based, so any dt is safe).
   * @returns {void}
   *
   * Structure:
   * Messages travel for TRAVEL frames, then the tick lands; one tick every PERIOD frames.
   * After EPOCHS epochs the trained model is shown for HOLD frames, then a new graph starts.
   */
  st.f = (st.f + 1) % PERIOD;
  if (st.f === TRAVEL) tick(st);
  if (st.epoch >= EPOCHS && ++st.hold > HOLD) Object.assign(st, init(st.w, st.h, st.seed + 1));
}

function sparkline(ctx, loss, x, y, w, h) {
  /**
   * Draws the loss history as a small line chart.
   *
   * @param {CanvasRenderingContext2D} ctx Drawing context.
   * @param {number[]} loss Loss values, oldest first.
   * @param {number} x Left edge.
   * @param {number} y Top edge.
   * @param {number} w Width.
   * @param {number} h Height.
   * @returns {void}
   *
   * Structure:
   * Scales by the largest loss (at least 0.05), spaces points over HIST slots, and
   * marks the newest point with a rose dot.
   */
  if (!loss.length) return;
  const top = Math.max(0.05, ...loss);
  const pts = loss.map((v, i) => [x + (w * i) / (HIST - 1), y + h - (h * v) / top]);
  ctx.strokeStyle = '#8a6f76';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  pts.forEach((p) => ctx.lineTo(...p));
  ctx.stroke();
  const [px, py] = pts[pts.length - 1];
  ctx.fillStyle = '#c2185b';
  ctx.fillRect(px - 2, py - 2, 4, 4);
}

export function draw(ctx, st) {
  /**
   * Paints the graph, travelling messages, true states, model rings and the loss chart.
   *
   * @param {CanvasRenderingContext2D} ctx Context scaled to CSS pixels.
   * @param {object} st Scene state.
   * @returns {void}
   *
   * Structure:
   * Fills the background and maps node positions between a caption line and a bottom strip.
   * Draws faint edges, then gold dots moving out of live nodes while messages travel,
   * then each node: a rose disc for the true state and a teal ring for the prediction.
   * The strip holds a caption, the epoch and the loss sparkline.
   */
  const { w, h, g } = st;
  ctx.globalAlpha = 1;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, w, h);
  const mx = Math.min(24, w / 6);
  const top = h > 120 ? 34 : h / 6;
  const bottom = h > 120 ? 44 : h / 6;
  //node positions on screen
  const X = Array.from(g.x, (v) => mx + v * (w - 2 * mx));
  const Y = Array.from(g.y, (v) => top + v * (h - top - bottom));

  ctx.strokeStyle = 'rgba(58,42,48,0.15)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  g.nbr.forEach((list, i) => list.forEach((j) => {
    if (j < i) return;
    ctx.moveTo(X[i], Y[i]);
    ctx.lineTo(X[j], Y[j]);
  }));
  ctx.stroke();

  if (st.f < TRAVEL) {
    const t = st.f / TRAVEL;
    ctx.fillStyle = '#d9a441';
    g.nbr.forEach((list, i) => {
      if (st.s[i] < 0.5) return;
      for (const j of list) ctx.fillRect(X[i] + t * (X[j] - X[i]) - 1.5, Y[i] + t * (Y[j] - Y[i]) - 1.5, 3, 3);
    });
  }

  //per node: rose disc for the true state, teal ring whose opacity is the predicted chance
  ctx.lineWidth = 1.5;
  ctx.fillStyle = '#c2185b';
  ctx.strokeStyle = '#2a7f7a';
  for (let i = 0; i < st.s.length; i++) {
    ctx.globalAlpha = 0.12 + 0.88 * st.s[i];
    ctx.beginPath();
    ctx.arc(X[i], Y[i], 5, 0, 2 * Math.PI);
    ctx.fill();
    ctx.globalAlpha = st.pred[i];
    ctx.beginPath();
    ctx.arc(X[i], Y[i], 8, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  ctx.fillStyle = INK;
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('fill: true rule   ring: learned prediction', 10, 16);
  ctx.fillText(`epoch ${Math.min(st.epoch, EPOCHS)}/${EPOCHS}`, 10, h - 10);
  ctx.fillText('loss', w - 122, h - 10);
  sparkline(ctx, st.loss, w - 92, h - 30, 80, 22);
}
