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
   * fitCanvas rebuilds the state whenever the canvas size changes. While inactive,
   * one frame is drawn so the card is never blank. With reduced motion, the state is
   * pre-stepped (mod.STILL_STEPS, default 240) and drawn once, and the loop never runs.
   */
  let state = null;
  let ctx = null;
  let wanted = false;
  const loop = createLoop({
    step: (dt) => mod.step(state, dt),
    draw: () => mod.draw(ctx, state),
  });

  function still() {
    /**
     * Draws one frame without animating.
     *
     * @returns {void}
     *
     * Structure:
     * With reduced motion, runs the pre-steps first so the frame looks settled.
     */
    if (reduced) {
      const n = mod.STILL_STEPS ?? 240;
      for (let i = 0; i < n; i++) mod.step(state, 1 / 60);
    }
    mod.draw(ctx, state);
  }

  fitCanvas(canvas, 2, (w, h, c) => {
    ctx = c;
    state = mod.init(w, h, seed);
    if (!loop.running()) still();
    apply();
  });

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

  return {
    setActive(on) {
      wanted = on;
      apply();
    },
  };
}
