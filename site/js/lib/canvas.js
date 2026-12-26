//keeps a canvas sharp and sized to its css box; makes hidden canvases for pixel work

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

  function resized(entries) {
    /**
     * Handles one ResizeObserver report.
     *
     * @param {ResizeObserverEntry[]} entries The report; only the first entry is used.
     * @returns {void}
     *
     * Structure:
     * Rounds the box to whole pixels, skips unchanged sizes, resizes the backing
     * store, rescales the context and calls onResize.
     */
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
  }

  const ro = new ResizeObserver(resized);
  ro.observe(canvas);
  return () => ro.disconnect();
}

export function offscreen(w, h) {
  /**
   * Makes a canvas that is never shown.
   *
   * @param {number} w Width in pixels.
   * @param {number} h Height in pixels.
   * @returns {OffscreenCanvas|HTMLCanvasElement} The canvas, sized w by h.
   *
   * Structure:
   * Uses OffscreenCanvas when the browser has it, otherwise a detached canvas element.
   */
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function pixelLayer(w, h) {
  /**
   * Makes a hidden canvas with one reusable pixel buffer, for images written by hand.
   *
   * @param {number} w Width in pixels.
   * @param {number} h Height in pixels.
   * @returns {{canvas: OffscreenCanvas|HTMLCanvasElement, ctx: CanvasRenderingContext2D,
   *   img: ImageData, u32: Uint32Array}} The canvas, its context, one ImageData and a
   *   32-bit view of its pixels (one entry per pixel).
   *
   * Structure:
   * Creates the canvas and a single ImageData, so nothing is allocated per frame.
   * Callers fill u32, then call ctx.putImageData(img, 0, 0).
   */
  const canvas = offscreen(w, h);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  return { canvas, ctx, img, u32: new Uint32Array(img.data.buffer) };
}
