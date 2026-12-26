//spatial rock-paper-scissors (may-leonard): three species form spirals; a strip plots boundary entropy
import { mulberry32 } from '../lib/rng.js';
import { pixelLayer } from '../lib/canvas.js';
import { BG, INK } from '../lib/colour.js';

const BASE = '#d9bcc2';
//abgr words for ImageData: empty, crimson #b23a48, teal #2e6f8e, ochre #e0a526
const PALETTE = new Uint32Array([0xffe8e6f7, 0xff483ab2, 0xff8e6f2e, 0xff26a5e0]);
const GW = 128; //most lattice columns (and rows); rows follow the canvas aspect
const STRIP = 36; //sparkline height in CSS px
const SWEEPS = 2; //monte carlo sweeps per frame
const RATES = { sigma: 1, mu: 1, eps: 0.8 }; //tuned so spirals fit the small lattice
const SAMPLE_EVERY = 10; //frames between entropy samples
const HISTORY = 120;
const HOLD = 60; //frames shown after an extinction before reseeding
const MAX_FRAMES = 7200; //forced reseed every 120 s

export const STILL_STEPS = 120;

export function beats(a, b) {
  /**
   * Says whether species a eats species b in the cycle 1 > 2 > 3 > 1.
   *
   * @param {number} a Species 1, 2 or 3 (0 is empty).
   * @param {number} b Species 1, 2 or 3 (0 is empty).
   * @returns {boolean} True when a beats b.
   *
   * Structure:
   * Species i beats (i mod 3) + 1. Empty cells never win or lose.
   */
  return a > 0 && b === (a % 3) + 1;
}

export function initGame(w, h, rng, empty = 0.1) {
  /**
   * Fills a w by h lattice with random species and some empty cells.
   *
   * @param {number} w Lattice columns (at least 1).
   * @param {number} h Lattice rows (at least 1).
   * @param {() => number} rng Uniform random generator.
   * @param {number} [empty=0.1] Chance that a cell starts empty.
   * @returns {{w: number, h: number, cells: Uint8Array, counts: number[]}}
   *   The lattice (0 empty, 1-3 species) and how many cells hold each value.
   *
   * Structure:
   * Each cell is empty with probability `empty`, otherwise a uniform species.
   * Counts are tallied while filling.
   */
  const cells = new Uint8Array(w * h);
  const counts = [0, 0, 0, 0];
  for (let k = 0; k < cells.length; k++) {
    cells[k] = rng() < empty ? 0 : 1 + Math.floor(rng() * 3);
    counts[cells[k]]++;
  }
  return { w, h, cells, counts };
}

export function stepGame(g, rng, events, { sigma = 1, mu = 1, eps = 0.4 } = {}) {
  /**
   * Runs random predation, reproduction and swap events on the lattice.
   *
   * @param {object} g Lattice from initGame.
   * @param {() => number} rng Uniform random generator.
   * @param {number} events Number of events (w * h is one Monte Carlo sweep).
   * @param {object} [rates] Rates of predation sigma, reproduction mu and swapping eps.
   * @returns {object} The same lattice, updated in place.
   * @throws {RangeError} When a rate is negative or not a number.
   *
   * Structure:
   * Each event picks a random cell and one of its four neighbours (edges wrap).
   * A second draw picks the event in proportion to the rates: the cell eats a
   * neighbour it beats, breeds into an empty neighbour, or swaps with it.
   * Counts are kept up to date as cells change. The draws come from an inline
   * xorshift seeded once per call from rng, because a function call per draw
   * costs more than the event itself.
   */
  if (!(sigma >= 0 && mu >= 0 && eps >= 0)) throw new RangeError('rates must be >= 0');
  const total = sigma + mu + eps;
  if (!(total > 0)) return g;
  const { w, h, cells, counts } = g;
  const n = w * h;
  let z = Math.floor(rng() * 4294967296) || 1; //seeds a fast inline xorshift from rng
  for (let e = 0; e < events; e++) {
    z ^= z << 13; z ^= z >>> 17; z ^= z << 5;
    const k = Math.floor(((z >>> 0) / 4294967296) * 4 * n);
    z ^= z << 13; z ^= z >>> 17; z ^= z << 5;
    const u = ((z >>> 0) / 4294967296) * total;
    const s = k >> 2;
    const d = k & 3;
    const x = s % w;
    const y = (s - x) / w;
    const nb = d === 0 ? y * w + (x + 1 === w ? 0 : x + 1)
      : d === 1 ? y * w + (x === 0 ? w - 1 : x - 1)
        : d === 2 ? (y + 1 === h ? 0 : y + 1) * w + x
          : (y === 0 ? h - 1 : y - 1) * w + x;
    const a = cells[s];
    const b = cells[nb];
    if (u < sigma) {
      if (beats(a, b)) { cells[nb] = 0; counts[b]--; counts[0]++; }
    } else if (u < sigma + mu) {
      if (b === 0 && a !== 0) { cells[nb] = a; counts[0]--; counts[a]++; }
    } else {
      cells[s] = b;
      cells[nb] = a;
    }
  }
  return g;
}

export function boundaryEntropy(g) {
  /**
   * Scores how mixed the lattice is, from 0 (one species) to 1 (fully mixed).
   *
   * STAND-IN: this is a placeholder measure. Replace the body with the owner's
   * own boundary-entropy definition from the project.
   *
   * @param {object} g Lattice from initGame.
   * @returns {number} Normalised Shannon entropy in [0, 1].
   *
   * Structure:
   * Cuts the lattice into 2x2 blocks. Each block's signature is the set of
   * species it contains (3 bits, so 8 classes). Returns the Shannon entropy of
   * the class frequencies divided by its maximum, 3 bits.
   */
  const { w, h, cells } = g;
  const hist = new Array(8).fill(0);
  let total = 0;
  for (let y = 0; y + 1 < h; y += 2) {
    for (let x = 0; x + 1 < w; x += 2) {
      const k = y * w + x;
      const m = (1 << cells[k]) | (1 << cells[k + 1]) | (1 << cells[k + w]) | (1 << cells[k + w + 1]);
      hist[m >> 1]++;
      total++;
    }
  }
  let H = 0;
  for (const c of hist) if (c) H -= (c / total) * Math.log2(c / total);
  return H / 3;
}

export function extinct(g, frac = 0.005) {
  /**
   * Says whether any species has (almost) died out.
   *
   * @param {object} g Lattice from initGame.
   * @param {number} [frac=0.005] Share of the lattice below which a species counts as gone.
   * @returns {boolean} True when some species is below the threshold.
   *
   * Structure:
   * Compares each species count with frac times the number of cells.
   */
  const lim = frac * g.w * g.h;
  return g.counts[1] < lim || g.counts[2] < lim || g.counts[3] < lim;
}

function reseed(state) {
  /**
   * Starts a fresh random lattice and clears the entropy history.
   *
   * @param {object} state Module state.
   * @returns {void}
   *
   * Structure:
   * Replaces the lattice from the shared generator and resets the frame and hold counters.
   */
  state.game = initGame(state.gw, state.gh, state.rng);
  state.history = [boundaryEntropy(state.game)];
  state.frame = 0;
  state.hold = 0;
}

export function init(w, h, seed) {
  /**
   * Creates the animation state for a canvas.
   *
   * @param {number} w Canvas width in CSS pixels.
   * @param {number} h Canvas height in CSS pixels.
   * @param {number} seed Integer random seed.
   * @returns {object} State: canvas size, strip height, lattice size, rng, lattice and history.
   *
   * Structure:
   * Keeps the strip only when the canvas is tall enough. The lattice has one column
   * per 3 CSS px, at most GW, with rows chosen to match the aspect of the area
   * above the strip (also at most GW), so tiny or huge canvases stay cheap.
   */
  const strip = h >= 120 ? STRIP : 0;
  const gw = Math.min(GW, Math.max(2, Math.round(w / 3)));
  const gh = Math.min(GW, Math.max(2, Math.round((gw * Math.max(1, h - strip)) / Math.max(1, w))));
  const state = { w, h, strip, gw, gh, rng: mulberry32(seed) };
  reseed(state);
  return state;
}

export function step(state, dt) {
  /**
   * Advances the game by one frame.
   *
   * @param {object} state State from init.
   * @param {number} dt Step in seconds. Zero or bad values do nothing; any positive value is one frame.
   * @returns {void}
   *
   * Structure:
   * Runs SWEEPS sweeps and samples the entropy every SAMPLE_EVERY frames. After an
   * extinction the picture holds for HOLD frames, then the lattice reseeds; it
   * also reseeds after MAX_FRAMES so the layout never settles.
   */
  if (!(dt > 0)) return;
  const g = state.game;
  if (extinct(g) || state.frame >= MAX_FRAMES) {
    if (++state.hold > HOLD) reseed(state);
    return;
  }
  stepGame(g, state.rng, SWEEPS * g.w * g.h, RATES);
  if (++state.frame % SAMPLE_EVERY === 0) {
    state.history.push(boundaryEntropy(g));
    if (state.history.length > HISTORY) state.history.shift();
  }
}

export function draw(ctx, state) {
  /**
   * Paints the lattice and the entropy sparkline.
   *
   * @param {CanvasRenderingContext2D} ctx Context scaled to CSS pixels.
   * @param {object} state State from init.
   * @returns {void}
   *
   * Structure:
   * Writes the lattice into a small cached image through a 32-bit view and scales
   * it up without smoothing. Below it, a baseline, the entropy curve and its latest
   * value. The curve's vertical range fits the history (at least 0.1 tall), so
   * small changes stay visible.
   */
  const { w, h, strip, gw, gh, history } = state;
  state.layer ??= pixelLayer(gw, gh);
  const { canvas, ctx: cx, img, u32 } = state.layer;
  const cells = state.game.cells;
  for (let k = 0; k < cells.length; k++) u32[k] = PALETTE[cells[k]];
  cx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, 0, 0, w, h - strip);
  if (!strip) return;
  ctx.fillStyle = BG;
  ctx.fillRect(0, h - strip, w, strip);
  const top = h - strip + 6;
  const bot = h - 6;
  const x1 = w - 70;
  ctx.fillStyle = BASE;
  ctx.fillRect(8, bot, x1 - 8, 1);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  const lo = Math.min(...history);
  const hi = Math.max(lo + 0.1, ...history);
  ctx.beginPath();
  history.forEach((v, i) => {
    const x = 8 + ((x1 - 8) * i) / (HISTORY - 1);
    ctx[i ? 'lineTo' : 'moveTo'](x, bot - ((bot - top) * (v - lo)) / (hi - lo));
  });
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = '12px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(`H_b ${history[history.length - 1].toFixed(2)}`, x1 + 10, (top + bot) / 2);
}
