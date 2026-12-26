//hero drawing: ants as grid squares, food as pixel blocks, and the anteater
import { BG } from '../lib/colour.js';

const HUNGRY = '#3d2430';
const FED = '#1f6f68';
const FOOD = '#c2185b';

export function drawBackground(ctx, sim, cellPx) {
  /**
   * Clears the frame to the page colour.
   *
   * @param {CanvasRenderingContext2D} ctx Canvas context, in CSS pixels.
   * @param {object} sim The simulation (for the grid size).
   * @param {number} cellPx Cell size in CSS pixels.
   * @returns {void}
   *
   * Structure:
   * One fillRect over the whole grid.
   */
  ctx.globalAlpha = 1;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, sim.gw * cellPx, sim.gh * cellPx);
}

export function drawAnts(ctx, sim, cellPx) {
  /**
   * Draws every active ant as one square filling the cell it stands on.
   *
   * @param {CanvasRenderingContext2D} ctx Canvas context, in CSS pixels.
   * @param {object} sim The simulation.
   * @param {number} cellPx Cell size in CSS pixels (a whole number keeps edges crisp).
   * @returns {void}
   *
   * Structure:
   * Snaps each ant to its cell and adds a square, one pixel smaller than the cell so the
   * grid shows, to one of two paths (hungry or just fed). Each path is filled once,
   * so the cost is two draw calls whatever the ant count.
   */
  const hungry = new Path2D();
  const fed = new Path2D();
  const side = Math.max(1, cellPx - 1);
  for (let i = 0; i < sim.n; i++) {
    (sim.fed[i] > 0 ? fed : hungry).rect((sim.x[i] | 0) * cellPx, (sim.y[i] | 0) * cellPx, side, side);
  }
  ctx.fillStyle = HUNGRY;
  ctx.fill(hungry);
  ctx.fillStyle = FED;
  ctx.fill(fed);
}

export function drawFood(ctx, sim, cellPx, t) {
  /**
   * Draws each food source on the field as a gently pulsing 3x3 block of cells.
   *
   * @param {CanvasRenderingContext2D} ctx Canvas context, in CSS pixels.
   * @param {object} sim The simulation (food in fx, fy; index 0 only once placed).
   * @param {number} cellPx Cell size in CSS pixels.
   * @param {number} t Time in any unit; drives the pulse.
   * @returns {void}
   *
   * Structure:
   * Builds one path of nine squares per source, centred on the source's cell, and fills it.
   */
  const path = new Path2D();
  const side = Math.max(1, cellPx - 1);
  for (let j = sim.cursor ? 0 : 1; j < sim.fx.length; j++) {
    const cx = sim.fx[j] | 0;
    const cy = sim.fy[j] | 0;
    for (let k = 0; k < 9; k++) path.rect((cx + (k % 3) - 1) * cellPx, (cy + ((k / 3) | 0) - 1) * cellPx, side, side);
  }
  ctx.globalAlpha = 0.8 + 0.2 * Math.sin(t);
  ctx.fillStyle = FOOD;
  ctx.fill(path);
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

