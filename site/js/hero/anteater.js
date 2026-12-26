//pure anteater path: a gentle s-curve across the screen that passes through the target

export function spawnAnteater(gw, gh, tx, ty, rng, p, len) {
  /**
   * Plans one anteater crossing through the target.
   *
   * @param {number} gw Grid width in cells.
   * @param {number} gh Grid height in cells.
   * @param {number} tx Target x in cells (the path passes through it).
   * @param {number} ty Target y in cells.
   * @param {() => number} rng Uniform [0, 1) generator.
   * @param {{EATER_SPEED: number}} p Parameters; EATER_SPEED is in screen diagonals per second.
   * @param {number} len Body length in cells.
   * @returns {object} The anteater: end points, side vector, wobble size, step size and progress.
   *
   * Structure:
   * Picks a random direction. Finds how far the target is from leaving the grid
   * (grown by a margin of len + 10) in both directions, and uses the larger distance
   * on both sides, so the path starts and ends off screen and is centred on the target.
   */
  const a = rng() * 2 * Math.PI;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const m = len + 10;
  const D = Math.max(exitDist(tx + m, ty + m, ux, uy, gw + 2 * m, gh + 2 * m),
    exitDist(tx + m, ty + m, -ux, -uy, gw + 2 * m, gh + 2 * m));
  const diag = Math.hypot(gw, gh);
  return {
    ax: tx - ux * D, ay: ty - uy * D, bx: tx + ux * D, by: ty + uy * D,
    nx: -uy, ny: ux, amp: 0.04 * diag, du: (p.EATER_SPEED * diag) / 60 / (2 * D),
    u: 0, legPhase: 0, len,
  };
}

function exitDist(px, py, ux, uy, w, h) {
  /**
   * Measures how far a ray travels before leaving a box.
   *
   * @param {number} px Start x, inside the box [0, w] x [0, h].
   * @param {number} py Start y.
   * @param {number} ux Unit direction x.
   * @param {number} uy Unit direction y.
   * @param {number} w Box width.
   * @param {number} h Box height.
   * @returns {number} Distance to the first wall hit.
   *
   * Structure:
   * Takes the distance to the wall it heads for on each axis and returns the smaller.
   */
  const t1 = ux > 0 ? (w - px) / ux : ux < 0 ? -px / ux : Infinity;
  const t2 = uy > 0 ? (h - py) / uy : uy < 0 ? -py / uy : Infinity;
  return Math.min(t1, t2);
}

export function poseAt(e, u) {
  /**
   * Gives the anteater's position and heading at a point along its path.
   *
   * @param {object} e The anteater from spawnAnteater.
   * @param {number} u Progress along the path, 0 at the start and 1 at the end.
   * @returns {{x: number, y: number, ang: number, snoutX: number, snoutY: number,
   *   legPhase: number, len: number, done: boolean}} The pose, in cells and radians.
   *
   * Structure:
   * Position is the straight line plus a sideways sine of two full waves, which is
   * zero at u = 0, 0.5 and 1. Heading points at the position slightly further on.
   * The snout sits 0.55 body lengths ahead of the centre.
   */
  function at(v) {
    /**
     * Gives the path position at one point of progress.
     *
     * @param {number} v Progress along the path (may run slightly past 1).
     * @returns {number[]} [x, y] in cells.
     *
     * Structure:
     * The straight line from start to end, pushed sideways along the normal by the sine wave.
     */
    const w = Math.sin(4 * Math.PI * v) * e.amp;
    return [e.ax + (e.bx - e.ax) * v + e.nx * w, e.ay + (e.by - e.ay) * v + e.ny * w];
  }
  const [x, y] = at(u);
  const [x2, y2] = at(u + 0.01);
  const ang = Math.atan2(y2 - y, x2 - x);
  const s = 0.55 * e.len;
  return {
    x, y, ang, snoutX: x + Math.cos(ang) * s, snoutY: y + Math.sin(ang) * s,
    legPhase: e.legPhase, len: e.len, done: u >= 1,
  };
}

export function stepAnteater(e) {
  /**
   * Walks the anteater one tick along its path.
   *
   * @param {object} e The anteater from spawnAnteater (changed in place).
   * @returns {object} The new pose (see poseAt).
   *
   * Structure:
   * Advances progress by the fixed step, swings the legs, and returns the pose.
   */
  e.u = Math.min(1, e.u + e.du);
  e.legPhase += 0.25;
  return poseAt(e, e.u);
}
