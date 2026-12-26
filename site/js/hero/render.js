//hero drawing: pheromone field through a colour table, ants as dashes, food ring, anteater
import { colourRamp } from '../lib/colour.js';

export function makeLut(stops) {
  /**
   * Builds a 256-entry colour table for the pheromone field.
   *
   * @param {Array<[number, string]>} stops Sorted [position in 0..1, '#rrggbb'] pairs,
   *   starting at 0 and ending at 1.
   * @returns {Uint32Array} 256 opaque pixels, packed for a little-endian ImageData view.
   *
   * Structure:
   * Entry j sits at t = (1 - exp(-j/60)), rescaled so entry 255 is exactly 1. This spends
   * most of the table on faint trails. colourRamp blends the two stops around t, and its
   * bytes are read as packed pixels.
   */
  const top = 1 - Math.exp(-255 / 60);
  return new Uint32Array(colourRamp(stops, (j) => (1 - Math.exp(-j / 60)) / top).buffer);
}

export function fillField(buf32, T, lut) {
  /**
   * Converts pheromone values into pixels.
   *
   * @param {Uint32Array} buf32 Pixel buffer, one entry per cell.
   * @param {Float32Array} T Pheromone field (0 to about 10).
   * @param {Uint32Array} lut Colour table from makeLut.
   * @returns {void}
   *
   * Structure:
   * Scales each value by 25.5 into a table index, capped at 255.
   */
  for (let i = 0; i < T.length; i++) buf32[i] = lut[Math.min(255, T[i] * 25.5) | 0];
}

export function drawField(ctx, layer, sim, lut, cellPx) {
  /**
   * Paints the pheromone field over the whole canvas.
   *
   * @param {CanvasRenderingContext2D} ctx Visible canvas context, in CSS pixels.
   * @param {object} layer The field layer from pixelLayer (lib/canvas.js).
   * @param {object} sim The simulation.
   * @param {Uint32Array} lut Colour table.
   * @param {number} cellPx Cell size in CSS pixels.
   * @returns {void}
   *
   * Structure:
   * Fills the pixels, uploads them, then stretches the small canvas over the big one
   * with smoothing. The table is opaque, so this also clears the previous frame.
   */
  fillField(layer.u32, sim.T, lut);
  layer.ctx.putImageData(layer.img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = 1;
  ctx.drawImage(layer.canvas, 0, 0, sim.gw * cellPx, sim.gh * cellPx);
}

export function drawAnts(ctx, sim, cellPx) {
  /**
   * Draws every active ant as a short dash along its heading.
   *
   * @param {CanvasRenderingContext2D} ctx Canvas context, in CSS pixels.
   * @param {object} sim The simulation.
   * @param {number} cellPx Cell size in CSS pixels.
   * @returns {void}
   *
   * Structure:
   * Builds two paths in one pass (hungry or fleeing ants, and fed ants), then strokes
   * each once, so the cost is two draw calls whatever the ant count.
   */
  const hungry = new Path2D();
  const fed = new Path2D();
  for (let i = 0; i < sim.n; i++) {
    const path = sim.fed[i] > 0 ? fed : hungry;
    const x = sim.x[i] * cellPx;
    const y = sim.y[i] * cellPx;
    const c = Math.cos(sim.h[i]) * 1.6;
    const s = Math.sin(sim.h[i]) * 1.6;
    path.moveTo(x - c, y - s);
    path.lineTo(x + c, y + s);
  }
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'butt';
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = '#3d2430';
  ctx.stroke(hungry);
  ctx.strokeStyle = '#1f6f68';
  ctx.stroke(fed);
  ctx.globalAlpha = 1;
}

export function drawFood(ctx, sim, cellPx, t, touch) {
  /**
   * Draws the pulsing ring that marks the food.
   *
   * @param {CanvasRenderingContext2D} ctx Canvas context, in CSS pixels.
   * @param {object} sim The simulation (uses the food position sx, sy).
   * @param {number} cellPx Cell size in CSS pixels.
   * @param {number} t Time in any unit; drives the pulse.
   * @param {boolean} touch True on touch screens, which adds a centre dot.
   * @returns {void}
   *
   * Structure:
   * One ring of radius FOOD_R cells with a slowly pulsing opacity, plus a dot on touch.
   */
  const x = sim.sx * cellPx;
  const y = sim.sy * cellPx;
  ctx.globalAlpha = 0.5 + 0.2 * Math.sin(t);
  ctx.strokeStyle = '#1f6f68';
  ctx.fillStyle = '#1f6f68';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, sim.p.FOOD_R * cellPx, 0, 2 * Math.PI);
  ctx.stroke();
  if (touch) ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  ctx.globalAlpha = 1;
}

export function drawAnteater(ctx, pose, cellPx) {
  /**
   * Draws the anteater seen from above.
   *
   * @param {CanvasRenderingContext2D} ctx Canvas context, in CSS pixels.
   * @param {{x: number, y: number, ang: number, legPhase: number, len: number}} pose
   *   Pose in cells and radians, from the anteater module.
   * @param {number} cellPx Cell size in CSS pixels.
   * @returns {void}
   *
   * Structure:
   * Moves to the pose and turns to its heading, then works in units of one body length,
   * nose pointing along +x. Draws stubby swinging legs (pale in front), a bushy fringed
   * tail, the body, ears, the long snout, the dark and cream shoulder stripe, and a
   * flicking tongue.
   */
  const L = pose.len * cellPx;
  const ph = pose.legPhase;
  const sway = 0.08 * Math.sin(ph * 0.5);
  ctx.save();
  ctx.translate(pose.x * cellPx, pose.y * cellPx);
  ctx.rotate(pose.ang);
  ctx.scale(L, L);
  ctx.lineCap = 'round';
  //legs: short stubby paws, diagonal pairs swing together, pale front legs
  ctx.lineWidth = 0.075;
  for (let k = 0; k < 4; k++) {
    const fx = k < 2 ? 0.15 : -0.15;
    const side = k % 2 ? 1 : -1;
    const swing = 0.06 * Math.sin(ph + (k === 0 || k === 3 ? 0 : Math.PI));
    ctx.strokeStyle = k < 2 ? '#d9cbc4' : '#3a2b32';
    ctx.beginPath();
    ctx.moveTo(fx, side * 0.08);
    ctx.lineTo(fx + (k < 2 ? 0.04 : -0.04) + swing, side * 0.19);
    ctx.stroke();
  }
  //bushy tail: a wide plume that sways, fringed with hair strokes
  ctx.fillStyle = '#6b5560';
  ctx.strokeStyle = '#6b5560';
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  ctx.moveTo(-0.2, -0.08);
  ctx.quadraticCurveTo(-0.5, -0.22 + sway, -0.8, sway);
  ctx.quadraticCurveTo(-0.5, 0.22 + sway, -0.2, 0.08);
  ctx.fill();
  ctx.beginPath();
  for (let k = 1; k < 8; k++) {
    const u = k / 8;
    const x = -0.22 - 0.55 * u;
    const w = 0.15 * Math.sin(Math.PI * Math.min(1, u * 1.15)) + 0.02;
    ctx.moveTo(x, sway * u - w * 0.6);
    ctx.lineTo(x - 0.06, sway * u - w - 0.03);
    ctx.moveTo(x, sway * u + w * 0.6);
    ctx.lineTo(x - 0.06, sway * u + w + 0.03);
  }
  ctx.stroke();
  //body, then head tapering into the long snout
  ctx.fillStyle = '#5b4650';
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.28, 0.13, 0, 0, 2 * Math.PI);
  ctx.moveTo(0.2, -0.075);
  ctx.quadraticCurveTo(0.36, -0.06, 0.62, -0.012);
  ctx.lineTo(0.62, 0.012);
  ctx.quadraticCurveTo(0.36, 0.06, 0.2, 0.075);
  ctx.closePath();
  ctx.fill();
  //ears
  ctx.beginPath();
  ctx.arc(0.25, -0.065, 0.025, 0, 2 * Math.PI);
  ctx.moveTo(0.275, 0.065);
  ctx.arc(0.25, 0.065, 0.025, 0, 2 * Math.PI);
  ctx.fill();
  //shoulder stripe: a dark v pointing back, edged in cream
  ctx.lineWidth = 0.04;
  for (const [dx, colour] of [[0.035, '#efe4dc'], [0, '#2a1f24']]) {
    ctx.strokeStyle = colour;
    ctx.beginPath();
    ctx.moveTo(0.17 + dx, -0.105);
    ctx.lineTo(-0.02 + dx, 0);
    ctx.lineTo(0.17 + dx, 0.105);
    ctx.stroke();
  }
  //tongue flicks in and out
  ctx.strokeStyle = '#c2577a';
  ctx.lineWidth = 1.5 / L;
  ctx.beginPath();
  ctx.moveTo(0.62, 0);
  ctx.lineTo(0.64 + 0.1 * Math.max(0, Math.sin(2.3 * ph)), 0);
  ctx.stroke();
  ctx.restore();
}

