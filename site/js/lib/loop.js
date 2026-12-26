//a start/stop animation loop with a fixed simulation step

export function createLoop({ step, draw, hz = 60, maxSteps = 3, every = 1, raf, caf, now }) {
  /**
   * Creates an animation loop that can be started and stopped at will.
   *
   * @param {object} opts Loop options.
   * @param {(dt: number) => void} opts.step Advances the simulation by dt seconds.
   * @param {() => void} opts.draw Draws the current state.
   * @param {number} [opts.hz=60] Simulation steps per second.
   * @param {number} [opts.maxSteps=3] Most steps run in one frame (stops spiralling after a stall).
   * @param {number} [opts.every=1] Only do work on every n-th frame (2 gives 30 fps).
   * @param {Function} [opts.raf] Frame scheduler; defaults to requestAnimationFrame. Tests inject a fake.
   * @param {Function} [opts.caf] Frame canceller; defaults to cancelAnimationFrame.
   * @param {() => number} [opts.now] Clock in milliseconds; defaults to performance.now.
   * @returns {{start: () => void, stop: () => void, running: () => boolean}} The loop controller.
   *
   * Structure:
   * Each frame adds the elapsed time (clamped to 0.1 s) to an accumulator, then
   * runs fixed steps of 1/hz while time remains, up to maxSteps, then draws.
   * Leftover time beyond one step is dropped. stop() cancels the pending frame,
   * so a stopped loop costs nothing. start() resets the clock, so the first
   * frame after a pause never jumps.
   */
  raf = raf || ((f) => requestAnimationFrame(f));
  caf = caf || ((id) => cancelAnimationFrame(id));
  now = now || (() => performance.now());
  const dt = 1 / hz;
  let id = null;
  let last = 0;
  let acc = 0;
  let frames = 0;

  function frame() {
    id = raf(frame);
    const t = now();
    acc += Math.min(Math.max(t - last, 0) / 1000, 0.1);
    last = t;
    frames++;
    if (frames % every !== 0) return;
    let n = 0;
    while (acc >= dt - 1e-9 && n < maxSteps) {
      step(dt);
      acc -= dt;
      n++;
    }
    acc = Math.min(acc, dt);
    draw();
  }

  return {
    start() {
      if (id !== null) return;
      last = now();
      acc = 0;
      id = raf(frame);
    },
    stop() {
      if (id === null) return;
      caf(id);
      id = null;
    },
    running() {
      return id !== null;
    },
  };
}
