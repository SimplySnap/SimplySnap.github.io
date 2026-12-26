//shared page colours and colour ramps (the css tokens in style.css hold the same values)

export const BG = '#f7e6e8';
export const INK = '#3b2a33';

export function hexToRgb(hex) {
  /**
   * Reads a '#rrggbb' colour.
   *
   * @param {string} hex Colour in '#rrggbb' form.
   * @returns {number[]} [r, g, b], each 0 to 255.
   *
   * Structure:
   * Parses the six hex digits as one number, then splits it into bytes.
   */
  const v = parseInt(hex.slice(1), 16);
  return [v >> 16, (v >> 8) & 255, v & 255];
}

export function colourRamp(stops, at = (i) => i / 255) {
  /**
   * Builds a 256-entry RGBA colour ramp from a few stops.
   *
   * @param {Array<[number, string, number?]>} stops Sorted [position in 0..1, '#rrggbb', alpha 0..255]
   *   rows. Alpha defaults to 255.
   * @param {(i: number) => number} [at] Position of entry i; defaults to even spacing.
   * @returns {Uint8ClampedArray} 1024 bytes: 256 RGBA colours. Its buffer can be read as
   *   Uint32 pixels for a little-endian ImageData view.
   *
   * Structure:
   * For each entry, finds the two stops around its position and blends their
   * channels linearly, rounding to whole values.
   */
  const rows = stops.map(([t, hex, a = 255]) => [t, ...hexToRgb(hex), a]);
  const lut = new Uint8ClampedArray(1024);
  for (let i = 0; i < 256; i++) {
    const t = at(i);
    let k = 0;
    while (k < rows.length - 2 && t > rows[k + 1][0]) k++;
    const [t0, ...c0] = rows[k];
    const [t1, ...c1] = rows[k + 1];
    const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0 || 1)));
    for (let j = 0; j < 4; j++) lut[i * 4 + j] = Math.round(c0[j] + (c1[j] - c0[j]) * f);
  }
  return lut;
}
