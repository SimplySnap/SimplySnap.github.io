//strange attractor art: a clifford map piles points into a slowly morphing density image
import { mulberry32 } from '../lib/rng.js';
import { pixelLayer } from '../lib/canvas.js';
import { BG, colourRamp } from '../lib/colour.js';

const PERIOD = 900;     //steps to morph from one keyframe to the next (15 s)
const POINTS = 4000;    //map iterations per step
const DECAY = 0.983;    //per-step fade of the density buffer
const PIX = 4;          //css pixels per density cell: big, crisp pixels on purpose
const MAX_W = 160;      //density buffer is capped at this size, so huge canvases get bigger pixels
const MAX_H = 120;
const FILL = 40000;     //points plotted at init, each weighted to match the steady-state density
const RUN = 1000;       //points per short orbit before a fresh random start
const NUDGE = 0.5;      //largest change of each parameter between keyframes
const INK = 40;         //darkest colour at this many times the average density
const LIMITS = { a: 2, b: 2, c: 1.5, d: 1.5 };   //keyframe parameters stay within +-these
const FALLBACK = { a: -1.4, b: 1.6, c: 1.0, d: 0.7 };
//tone ramp stops: [position, colour, alpha]
const LUT = colourRamp([[0, BG, 0], [0.25, '#e8a0b4', 170], [0.55, '#c2185b', 235],
  [0.85, '#5a1e3a', 252], [1, '#2b1420', 255]]);
export const STILL_STEPS = 120;   //smooths the grainy quick fill from init

export function clifford(x, y, p, out = [0, 0]) {
  /**
   * Applies one step of the Clifford map.
   *
   * @param {number} x Current x.
   * @param {number} y Current y.
   * @param {{a: number, b: number, c: number, d: number}} p Map parameters.
   * @param {number[]} [out] Array to write into, so hot loops do not allocate.
   * @returns {number[]} [x', y'], with |x'| <= 1 + |c| and |y'| <= 1 + |d|.
   *
   * Structure:
   * x' = sin(a y) + c cos(a x), y' = sin(b x) + d cos(b y).
   */
  out[0] = Math.sin(p.a * y) + p.c * Math.cos(p.a * x);
  out[1] = Math.sin(p.b * x) + p.d * Math.cos(p.b * y);
  return out;
}

export function chaosBox(p, n = 1000) {
  /**
   * Checks that a parameter set draws a spread-out chaotic attractor, and measures it.
   *
   * @param {{a: number, b: number, c: number, d: number}} p Map parameters.
   * @param {number} [n=1000] Orbit steps to measure.
   * @returns {{x0: number, x1: number, y0: number, y1: number}|null} The orbit's
   *   bounding box when it is chaotic and spread out, otherwise null.
   *
   * Structure:
   * Iterates an orbit and a twin 1e-7 away, renormalising the gap each step, and
   * averages the log growth (the Lyapunov exponent). It also tracks the bounding
   * box. Requires an exponent above 0.05 and a box covering over 25% of the
   * theoretical bounds on both axes.
   */
  const D = 1e-7;
  const o = [0, 0];
  const q = [0, 0];
  let x = 0.1, y = 0.1, ex = 1, ey = 0, sum = 0;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n + 100; i++) {
    clifford(x, y, p, o);
    clifford(x + ex * D, y + ey * D, p, q);
    const dx = q[0] - o[0], dy = q[1] - o[1];
    const d = Math.sqrt(dx * dx + dy * dy) || 1e-300;
    ex = dx / d;
    ey = dy / d;
    x = o[0];
    y = o[1];
    if (i < 100) continue;
    sum += Math.log(d / D);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const ok = sum / n > 0.05 && x1 - x0 > 0.5 * (1 + Math.abs(p.c)) && y1 - y0 > 0.5 * (1 + Math.abs(p.d));
  return ok ? { x0, x1, y0, y1 } : null;
}

export function smoothstep(u) {
  /**
   * Eases a blend fraction so motion starts and ends gently.
   *
   * @param {number} u Blend fraction (clamped to [0, 1]).
   * @returns {number} 3u^2 - 2u^3.
   *
   * Structure:
   * Clamps u, then applies the cubic.
   */
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
}

export function lerpParams(p0, p1, s) {
  /**
   * Blends two keyframes (map parameters, plus bounding boxes when present).
   *
   * @param {object} p0 Start keyframe, e.g. {a, b, c, d, x0, x1, y0, y1}.
   * @param {object} p1 End keyframe with the same keys.
   * @param {number} s Blend amount, 0 gives p0 and 1 gives p1.
   * @returns {object} The blended keyframe.
   *
   * Structure:
   * Linear interpolation of every key of p0.
   */
  return Object.fromEntries(Object.keys(p0).map((k) => [k, p0[k] + (p1[k] - p0[k]) * s]));
}

export function pickParams(rng, prev = null, maxTries = 300) {
  /**
   * Picks a random chaotic keyframe, optionally one that morphs well from prev.
   *
   * @param {() => number} rng Seeded uniform generator.
   * @param {object|null} [prev=null] Previous keyframe. If given, the blend towards it must stay chaotic.
   * @param {number} [maxTries=300] Attempts before giving up.
   * @returns {object|null} {a, b, c, d, x0, x1, y0, y1}, or null if none was found.
   *
   * Structure:
   * Without prev, samples a, b in (-2, 2) and c, d in (-1.5, 1.5). With prev, nudges
   * each of prev's values by up to NUDGE (kept in range), so shapes change gradually.
   * A candidate must pass chaosBox, and with prev so must the blends at 0.2, 0.4,
   * 0.6 and 0.8, so the morph does not collapse into dots on the way. The measured
   * box is stored with the parameters so the drawing can be framed to fit.
   */
  for (let i = 0; i < maxTries; i++) {
    const p = {};
    for (const [k, lim] of Object.entries(LIMITS)) {
      p[k] = prev ? Math.max(-lim, Math.min(lim, prev[k] + NUDGE * (2 * rng() - 1))) : lim * (2 * rng() - 1);
    }
    const box = chaosBox(p);
    if (box && (!prev || [0.2, 0.4, 0.6, 0.8].every((s) => chaosBox(lerpParams(prev, p, s))))) return { ...p, ...box };
  }
  return null;
}

export function accumulate(st, p, n, weight = 1) {
  /**
   * Runs the map for n points and adds each one to the density buffer.
   *
   * @param {{hist: Float32Array, bw: number, bh: number, rng: () => number}} st Buffer and generator.
   * @param {{a: number, b: number, c: number, d: number, x0: number, x1: number, y0: number, y1: number}} p
   *   Map parameters and the bounding box to frame.
   * @param {number} n Number of points to add.
   * @param {number} [weight=1] Amount each point adds to its cell.
   * @returns {void}
   *
   * Structure:
   * Ignores non-finite parameters. Splits the work into short orbits of up to RUN
   * points, each from a random start with 20 unplotted warm-up steps, so the picture
   * never gets stuck on a side loop when the map has several attractors. Each point
   * is mapped from the box into the buffer with a 10% margin and weight is added
   * to its cell; anything outside is skipped.
   */
  if (!Object.values(p).every(Number.isFinite)) return;
  const { hist, bw, bh } = st;
  const sx = 0.8 * bw / Math.max(p.x1 - p.x0, 1e-6), sy = 0.8 * bh / Math.max(p.y1 - p.y0, 1e-6);
  const ox = bw / 2 - sx * (p.x0 + p.x1) / 2, oy = bh / 2 - sy * (p.y0 + p.y1) / 2;
  for (let done = 0; done < n; done += RUN) {
    let x = 2 * st.rng() - 1, y = 2 * st.rng() - 1;
    for (let i = -20; i < Math.min(RUN, n - done); i++) {
      const nx = Math.sin(p.a * y) + p.c * Math.cos(p.a * x);
      y = Math.sin(p.b * x) + p.d * Math.cos(p.b * y);
      x = nx;
      const ix = (x * sx + ox) | 0, iy = (y * sy + oy) | 0;
      if (i < 0 || ix < 0 || iy < 0 || ix >= bw || iy >= bh) continue;
      hist[ix + iy * bw] += weight;
    }
  }
}

export function toneMap(hist, max, lut, out, gain = 1) {
  /**
   * Turns densities into RGBA pixels on a log scale.
   *
   * @param {Float32Array} hist Density buffer, holding densities times gain.
   * @param {number} max Density that maps to the darkest colour (values below 1 count as 1).
   * @param {Uint8ClampedArray} lut 256-entry RGBA ramp from colourRamp.
   * @param {Uint8ClampedArray} out RGBA pixels, 4 per buffer cell.
   * @param {number} [gain=1] Factor the stored values carry (see step).
   * @returns {void}
   *
   * Structure:
   * Calling log per pixel is slow, so a 1024-entry colour table is built first,
   * indexed by sqrt(stored value) (fine steps where the log curve is steep). Entry i
   * holds the ramp colour for v = log(1 + h) / log(1 + max), with h the true density.
   * Each pixel is then one square root and one 32-bit copy; near-empty cells
   * become transparent.
   */
  const m = Math.max(max, 1);
  const s = (TAB.length - 1) / Math.sqrt(m * gain);
  const k = 255 / Math.log1p(m);
  for (let i = 0; i < TAB.length; i++) {
    const v = Math.min(255, (Math.log1p((i / s) ** 2 / gain) * k) | 0) * 4;
    TAB8[i * 4] = lut[v]; TAB8[i * 4 + 1] = lut[v + 1]; TAB8[i * 4 + 2] = lut[v + 2]; TAB8[i * 4 + 3] = lut[v + 3];
  }
  const out32 = new Uint32Array(out.buffer, out.byteOffset, hist.length);
  const cut = 0.05 * gain;
  for (let i = 0; i < hist.length; i++) {
    const h = hist[i];
    out32[i] = h < cut ? 0 : TAB[Math.min(TAB.length - 1, (Math.sqrt(h) * s) | 0)];
  }
}
const TAB = new Uint32Array(1024);
const TAB8 = new Uint8Array(TAB.buffer);

export function init(w, h, seed) {
  /**
   * Creates the attractor state and pre-fills it so the first frame has a picture.
   *
   * @param {number} w Canvas width in CSS pixels.
   * @param {number} h Canvas height in CSS pixels.
   * @param {number} seed Integer seed.
   * @returns {object} State: size, cell size, buffer size, density buffer, generator, keyframes, blend progress, ink level.
   *
   * Structure:
   * Gives each buffer cell PIX css pixels (more if the buffer would pass 160x120),
   * picks two linked keyframes (falling back to a known good set), then accumulates
   * FILL points of the first so the card is never blank. Each weighs as much as the steady state would, so the
   * picture has its final darkness at once and step() smooths out the grain. The ink
   * level (density drawn darkest) is INK times the average steady-state density, so
   * spread-out and tight shapes both read well.
   */
  const pix = Math.max(PIX, w / MAX_W, h / MAX_H);
  const bw = Math.max(1, Math.ceil(w / pix)), bh = Math.max(1, Math.ceil(h / pix));
  const rng = mulberry32(seed);
  const k0 = pickParams(rng) ?? { ...FALLBACK, ...chaosBox(FALLBACK) };
  const st = { w, h, pix, bw, bh, rng, k0, k1: pickParams(rng, k0) ?? k0, next: null, u: 0,
    hist: new Float32Array(bw * bh), gain: 1, ink: INK * POINTS / (1 - DECAY) / (bw * bh) };
  accumulate(st, k0, FILL, POINTS / (1 - DECAY) / FILL);
  return st;
}

export function step(st, dt) {
  /**
   * Advances the art by one frame.
   *
   * @param {object} st State from init (mutated).
   * @param {number} dt Seconds per step. Ignored: each call is one frame, so any dt is safe.
   * @returns {void}
   *
   * Structure:
   * Tests one candidate for the next keyframe per frame until one is found, so the
   * search never causes a slow frame. The blend u runs from k0 to k1 over PERIOD
   * frames with smoothstep; when it ends and a next keyframe is ready, the keys
   * shift along. Then the picture fades and new points are added. Fading every
   * cell each frame is slow, so instead new points weigh 1/DECAY more each frame
   * (gain), which is the same thing; the buffer is rescaled once gain passes 1000.
   */
  if (!st.next) st.next = pickParams(st.rng, st.k1, 1);
  st.u = Math.min(1, st.u + 1 / PERIOD);
  if (st.u >= 1 && st.next) {
    st.k0 = st.k1;
    st.k1 = st.next;
    st.next = null;
    st.u = 0;
  }
  const p = lerpParams(st.k0, st.k1, smoothstep(st.u));
  st.gain /= DECAY;
  if (st.gain > 1000) {
    for (let i = 0; i < st.hist.length; i++) st.hist[i] /= st.gain;
    st.gain = 1;
  }
  accumulate(st, p, POINTS, st.gain);
}

export function draw(ctx, st) {
  /**
   * Paints the density image over the background, scaled to the canvas.
   *
   * @param {CanvasRenderingContext2D} ctx Context scaled to CSS pixels.
   * @param {object} st State from init.
   * @returns {void}
   *
   * Structure:
   * Lazily makes a hidden pixel layer at buffer size. Tone-maps the buffer into it,
   * fills the background, then draws it scaled up without smoothing, so each density
   * cell shows as one crisp square of pix css pixels (the last row and column may be cut off).
   */
  st.layer ??= pixelLayer(st.bw, st.bh);
  const { canvas, ctx: cx, img } = st.layer;
  toneMap(st.hist, st.ink, LUT, img.data, st.gain);
  cx.putImageData(img, 0, 0);
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, st.w, st.h);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, 0, 0, st.bw * st.pix, st.bh * st.pix);
}
