//hero controller: sizes the sim to the screen, feeds it the cursor, runs and draws it
import { createSim, setTarget, tick, rescale } from './antsim.js';
import { makeLut, drawField, drawAnts, drawFood, drawAnteater } from './render.js';
import { createLoop } from '../lib/loop.js';
import { fitCanvas, pixelLayer } from '../lib/canvas.js';
import { BG } from '../lib/colour.js';

const STOPS = [[0, BG], [0.5, '#d98ca0'], [1, '#6d2443']];
const STILL_TICKS = 240;

export function gridFor(cssW, cssH, coarse) {
  /**
   * Chooses the grid, ant count and anteater size for a screen size.
   *
   * @param {number} cssW Canvas width in CSS pixels.
   * @param {number} cssH Canvas height in CSS pixels.
   * @param {boolean} coarse True on touch screens (fewer ants).
   * @returns {{cell: number, gw: number, gh: number, n: number, body: number}}
   *   Cell size in px, grid size in cells, ant count, and anteater length in px.
   *
   * Structure:
   * Cells are at least 5 px and grow so the grid stays near 60k cells. Ants are 7% of
   * the cells, clamped to 600..4000 (1500 on touch). The anteater is 22% of the short side.
   */
  const cell = Math.max(5, Math.sqrt((cssW * cssH) / 60000));
  const gw = Math.max(1, Math.ceil(cssW / cell));
  const gh = Math.max(1, Math.ceil(cssH / cell));
  const n = Math.min(Math.max(Math.round(gw * gh * 0.07), 600), coarse ? 1500 : 4000);
  const body = Math.min(Math.max(0.22 * Math.min(cssW, cssH), 90), 220);
  return { cell, gw, gh, n, body };
}

export function initHero(section, canvas, { reduced }) {
  /**
   * Starts the hero animation on a canvas.
   *
   * @param {HTMLElement} section The hero section (receives pointer events).
   * @param {HTMLCanvasElement} canvas The hero canvas.
   * @param {{reduced: boolean}} opts reduced is true when the visitor prefers reduced motion.
   * @returns {{setVisible: (on: boolean) => void}} Runs the animation only while visible.
   *
   * Structure:
   * fitCanvas reports sizes; the first builds the sim at once, later ones are debounced
   * (on touch, small height-only changes from the address bar are ignored). Mouse moves
   * steer the food; taps move it. The loop ticks the sim and draws it, and halves the ant
   * count (at most twice) if the real frame rate stays low. With reduced motion there is no loop and
   * no input: a fixed sim is pre-run in small chunks and drawn once.
   */
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const lut = makeLut(STOPS);
  let sim = null;
  let g = null;
  let layer = null;
  let ctx = null;
  let size = [0, 0];
  let built = [0, 0];
  let wanted = false;
  let timer = 0;
  let job = 0;
  let last = 0;
  let avg = 0;
  let slow = 0;
  let cuts = 0;
  const every = coarse ? 2 : 1;
  const gap = (every * 1000) / 60; //expected ms between loop draws

  const loop = createLoop({ step: () => tick(sim), draw, every });

  function render() {
    /**
     * Draws the current state once.
     *
     * @returns {void}
     *
     * Structure:
     * Field (which also clears), ants, food ring, then the anteater if one is walking.
     */
    drawField(ctx, layer, sim, lut, g.cell);
    drawAnts(ctx, sim, g.cell);
    drawFood(ctx, sim, g.cell, performance.now() / 400, coarse);
    if (sim.pose) drawAnteater(ctx, sim.pose, g.cell);
  }

  function draw() {
    /**
     * Draws a loop frame and watches the real frame rate.
     *
     * @returns {void}
     *
     * Structure:
     * Keeps a moving average of the time between loop draws. That time includes the
     * browser's painting, which a timer around the JavaScript alone would miss. If the
     * average stays above 1.5 times the expected gap for 60 draws, the active ant count
     * is halved (never below 400, at most twice).
     */
    const t = performance.now();
    if (last) avg += (Math.min(t - last, 250) - avg) * 0.05;
    last = t;
    render();
    slow = avg > 1.5 * gap ? slow + 1 : 0;
    if (slow >= 60 && cuts < 2) {
      sim.n = Math.max(Math.min(400, sim.n), sim.n >> 1);
      cuts++;
      slow = 0;
      avg = 0;
    }
  }

  function build() {
    /**
     * Makes (or refits) the sim for the current canvas size.
     *
     * @returns {void}
     *
     * Structure:
     * Works out the grid. Keeps the existing ants with rescale when the ant count is
     * unchanged; otherwise starts fresh. Reduced motion always starts fresh from seed 1
     * and pre-runs; otherwise one frame is drawn and the loop is started if wanted.
     */
    built = size;
    g = gridFor(size[0], size[1], coarse);
    if (reduced || !sim || sim.cap !== g.n) sim = createSim({ gw: g.gw, gh: g.gh, n: g.n, seed: 1, touch: coarse });
    else rescale(sim, g.gw, g.gh);
    sim.bodyCells = g.body / g.cell;
    layer = pixelLayer(g.gw, g.gh);
    if (reduced) prewarm();
    else render();
    apply();
  }

  function prewarm() {
    /**
     * Pre-runs the reduced-motion sim without blocking the page, then draws it.
     *
     * @returns {void}
     *
     * Structure:
     * Turns the scent fully on and the anteater off, then runs 8 ticks per setTimeout
     * until STILL_TICKS are done. A newer build cancels an older one through job.
     */
    const id = ++job;
    let left = STILL_TICKS;
    sim.gain = 1;
    sim.armed = false;

    function chunk() {
      /**
       * Runs one short batch of ticks, then queues the next or draws.
       *
       * @returns {void}
       *
       * Structure:
       * Stops if a newer build started. Each batch is small enough to stay well
       * under a long task.
       */
      if (id !== job) return;
      for (let i = 0; i < 8 && left > 0; i++, left--) tick(sim);
      if (left > 0) setTimeout(chunk, 0);
      else render();
    }

    chunk();
  }

  function apply() {
    /**
     * Starts or stops the loop to match visibility.
     *
     * @returns {void}
     *
     * Structure:
     * Runs only when wanted, motion is allowed and a sim exists; stop() cancels the frame.
     * Stopping also forgets the last draw time, so a pause never counts as a slow frame.
     */
    if (wanted && !reduced && sim) loop.start();
    else {
      loop.stop();
      last = 0;
    }
  }

  function aim(e) {
    /**
     * Points the food at a pointer position.
     *
     * @param {PointerEvent|MouseEvent} e The pointer or click event.
     * @returns {void}
     *
     * Structure:
     * Converts client coordinates to cells using the canvas box. Never prevents default.
     */
    if (!sim) return;
    const r = canvas.getBoundingClientRect();
    setTarget(sim, (e.clientX - r.left) / g.cell, (e.clientY - r.top) / g.cell);
  }

  fitCanvas(canvas, coarse ? 1.5 : 2, (w, h, c) => {
    ctx = c;
    size = [w, h];
    const minor = coarse && w === built[0] && Math.abs(h - built[1]) < 120;
    clearTimeout(timer);
    if (!sim) build();
    else if (minor) render();
    else {
      render();
      timer = setTimeout(build, 200);
    }
  });

  if (!reduced) {
    section.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && aim(e), { passive: true });
    section.addEventListener('click', aim);
  }

  return {
    setVisible(on) {
      /**
       * Runs the hero while it can be seen and pauses it otherwise.
       *
       * @param {boolean} on True when the hero is on screen and the tab is open.
       * @returns {void}
       *
       * Structure:
       * Records the wish and lets apply start or stop the loop.
       */
      wanted = on;
      apply();
    },
  };
}
