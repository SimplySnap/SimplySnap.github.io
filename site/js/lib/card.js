//generic controller for one project card animation
import { createLoop } from './loop.js';
import { fitCanvas } from './canvas.js';

export function mountCard(canvas, mod, seed, reduced) {
  /**
   * Connects one project animation module to its canvas.
   *
   * @param {HTMLCanvasElement} canvas The card's canvas.
   * @param {{init: Function, step: Function, draw: Function, STILL_STEPS?: number}} mod
   *   A project module: init(w, h, seed) -> state, step(state, dt), draw(ctx, state).
   * @param {number} seed Random seed for this card.
   * @param {boolean} reduced True when the visitor prefers reduced motion.
   * @returns {{setActive: (on: boolean) => void}} Turns the animation on or off.
   *
   * Structure:
   * fitCanvas reports sizes. The first builds the state at once; later ones redraw the
   * old state and rebuild after 200 ms of quiet, so dragging the window stays smooth.
   * While inactive, one frame is drawn so the card is never blank. With reduced motion,
   * the state is pre-stepped (mod.STILL_STEPS, default 240) in short slices that never
   * block the page, then drawn once, and the loop never runs.
   */
  let state = null;
  let ctx = null;
  let wanted = false;
  let timer = 0;
  let job = 0;
  const loop = createLoop({
    step: (dt) => mod.step(state, dt),
    draw: () => mod.draw(ctx, state),
  });

  function build(w, h) {
    /**
     * Makes a fresh state for the canvas size and shows it.
     *
     * @param {number} w Canvas width in CSS pixels.
     * @param {number} h Canvas height in CSS pixels.
     * @returns {void}
     *
     * Structure:
     * Calls mod.init. With reduced motion, starts the pre-steps; otherwise draws one
     * frame unless the loop will draw anyway. Then starts or stops the loop.
     */
    state = mod.init(w, h, seed);
    if (reduced) settle(++job, mod.STILL_STEPS ?? 240);
    else if (!loop.running()) mod.draw(ctx, state);
    apply();
  }

  function settle(id, left) {
    /**
     * Runs reduced-motion pre-steps in slices of about 8 ms, then draws once.
     *
     * @param {number} id Job number; a newer build makes older jobs stop.
     * @param {number} left Steps still to run.
     * @returns {void}
     *
     * Structure:
     * Steps until the slice's time is used up, then hands the rest to a new timer,
     * so no single task blocks the page. Draws when no steps are left.
     */
    if (id !== job) return;
    const end = performance.now() + 8;
    while (left > 0 && performance.now() < end) {
      mod.step(state, 1 / 60);
      left--;
    }
    if (left > 0) setTimeout(() => settle(id, left), 0);
    else mod.draw(ctx, state);
  }

  function apply() {
    /**
     * Starts or stops the loop to match the wanted state.
     *
     * @returns {void}
     *
     * Structure:
     * Runs only when the card is wanted, motion is allowed and the state exists.
     */
    if (wanted && !reduced && state) loop.start();
    else loop.stop();
  }

  fitCanvas(canvas, 2, (w, h, c) => {
    ctx = c;
    clearTimeout(timer);
    if (!state) return build(w, h);
    mod.draw(ctx, state);
    timer = setTimeout(() => build(w, h), 200);
  });

  return {
    setActive(on) {
      /**
       * Turns this card's animation on or off.
       *
       * @param {boolean} on True to animate (when motion is allowed).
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
