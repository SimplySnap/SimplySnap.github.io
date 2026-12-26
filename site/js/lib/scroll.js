//scroll helpers: hero fade amount, which project card is on top

export function heroFade(scrollY, h) {
  /**
   * Gives the hero opacity for a scroll position.
   *
   * @param {number} scrollY Pixels scrolled from the top of the page.
   * @param {number} h Hero height in pixels.
   * @returns {number} Opacity in [0, 1]: 1 at the top, 0 once 80% of the hero is scrolled past.
   *
   * Structure:
   * Linear ramp from 1 to 0 over 0.8 * h, clamped. A zero or bad height returns 1,
   * so the hero is never hidden by mistake.
   */
  if (!(h > 0)) return 1;
  const f = 1 - scrollY / (0.8 * h);
  return Math.min(1, Math.max(0, f));
}

export function pickActive(ratios, threshold = 0.5) {
  /**
   * Picks the one project card that should animate.
   *
   * @param {number[]} ratios Visible fraction of each card's canvas, in page order.
   * @param {number} [threshold=0.5] Least visible fraction that counts as on screen.
   * @returns {number} Index of the active card, or -1 if none qualifies.
   *
   * Structure:
   * Stacked sticky cards overlap, and the browser still reports covered cards as
   * visible. A later card is always drawn on top, so the answer is the highest
   * index whose ratio reaches the threshold.
   */
  for (let i = ratios.length - 1; i >= 0; i--) {
    if (ratios[i] >= threshold) return i;
  }
  return -1;
}

export function onScroll(fn) {
  /**
   * Calls fn at most once per frame while the page scrolls.
   *
   * @param {() => void} fn Work to do after a scroll (reads scrollY, writes styles).
   * @returns {void}
   *
   * Structure:
   * A passive scroll listener schedules one requestAnimationFrame. Further scroll
   * events in the same frame are ignored, so fn never runs more than once a frame.
   */
  let queued = false;
  window.addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn();
    });
  }, { passive: true });
}
