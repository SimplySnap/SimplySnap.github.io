//keeps a canvas sharp and sized to its css box

export function fitCanvas(canvas, maxDpr, onResize) {
  /**
   * Sizes a canvas to its CSS box and keeps it sized when the box changes.
   *
   * @param {HTMLCanvasElement} canvas The canvas to manage. Its CSS sets its size.
   * @param {number} maxDpr Highest device pixel ratio to use (caps memory and work).
   * @param {(w: number, h: number, ctx: CanvasRenderingContext2D) => void} onResize
   *   Called with the new size in CSS pixels and a context already scaled to CSS pixels.
   * @returns {() => void} A function that stops watching the canvas.
   *
   * Structure:
   * A ResizeObserver reports the CSS box. The backing store is set to that size
   * times the capped pixel ratio, the context is scaled back to CSS pixels, and
   * onResize is called. Unchanged sizes are skipped, so the observer cannot loop.
   */
  const ctx = canvas.getContext('2d');
  let lastW = 0;
  let lastH = 0;
  const ro = new ResizeObserver((entries) => {
    const box = entries[0].contentRect;
    const w = Math.max(1, Math.round(box.width));
    const h = Math.max(1, Math.round(box.height));
    if (w === lastW && h === lastH) return;
    lastW = w;
    lastH = h;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    onResize(w, h, ctx);
  });
  ro.observe(canvas);
  return () => ro.disconnect();
}
