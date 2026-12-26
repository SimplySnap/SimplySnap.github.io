//seeded random numbers, so animations and tests are repeatable

export function mulberry32(seed) {
  /**
   * Creates a seeded pseudo-random number generator.
   *
   * @param {number} seed Integer seed. The same seed gives the same sequence.
   * @returns {() => number} A function returning floats in [0, 1).
   *
   * Structure:
   * Keeps one 32-bit integer state. Each call advances it and scrambles it
   * with shifts and multiplies (the mulberry32 recipe), then scales to [0, 1).
   */
  let s = seed >>> 0;
  return function rand() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gauss(rng) {
  /**
   * Draws one standard normal sample.
   *
   * @param {() => number} rng A uniform [0, 1) generator.
   * @returns {number} A sample from N(0, 1).
   *
   * Structure:
   * Uses the Box-Muller transform on two uniform draws. The first draw is
   * kept away from zero so the logarithm stays finite.
   */
  const u = Math.max(rng(), 1e-12);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
