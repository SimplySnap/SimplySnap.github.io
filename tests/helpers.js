//shared test helpers: a stand-in canvas context and a deep finite-number check
import assert from 'node:assert/strict';

export function fakeCtx() {
  /**
   * Builds a stand-in 2D context that records every method call.
   *
   * @returns {{ctx: object, calls: Array<[string, any[]]>}} The context and its call log.
   *
   * Structure:
   * A Proxy stores property writes and reads them back. measureText, createImageData
   * and getTransform return small working stand-ins (and are not logged); any other
   * name is a function that logs [name, args], so drawing code runs without a browser.
   */
  const calls = [];
  const special = {
    measureText: () => ({ width: 10 }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }),
    getTransform: () => ({ a: 1 }),
  };
  const ctx = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : special[k] || ((...a) => calls.push([k, a]))),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  return { ctx, calls };
}

function FakeCanvas(w, h) {
  /**
   * Stands in for OffscreenCanvas, which node does not have.
   *
   * @param {number} w Width in pixels.
   * @param {number} h Height in pixels.
   * @returns {void} Used with new; the object gets width, height and getContext.
   *
   * Structure:
   * Stores the size; getContext hands out a fresh fake context whose calls are not kept.
   */
  this.width = w;
  this.height = h;
  this.getContext = () => fakeCtx().ctx;
}
globalThis.OffscreenCanvas ??= FakeCanvas;

export function assertFinite(v, path = 'state', seen = new Set()) {
  /**
   * Fails if any number inside a value is NaN or infinite.
   *
   * @param {*} v Value to check (numbers, arrays, typed arrays, plain objects).
   * @param {string} [path='state'] Where v sits, for the failure message.
   * @param {Set<object>} [seen] Objects already checked, so shared or circular parts are visited once.
   * @returns {void}
   *
   * Structure:
   * Checks numbers directly; scans typed arrays in one loop; walks objects recursively
   * and skips functions.
   */
  if (typeof v === 'number') assert.ok(Number.isFinite(v), path);
  else if (ArrayBuffer.isView(v)) {
    for (let i = 0; i < v.length; i++) if (!Number.isFinite(v[i])) assert.fail(`${path}[${i}]`);
  } else if (v && typeof v === 'object' && !seen.has(v)) {
    seen.add(v);
    for (const [k, x] of Object.entries(v)) assertFinite(x, `${path}.${k}`, seen);
  }
}
