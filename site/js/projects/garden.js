//native plant restoration: a garden year of blooms, pollinators, invading sumac and its removal
import { mulberry32 } from '../lib/rng.js';
import { BG, INK } from '../lib/colour.js';

export const YEAR = 2400;   //steps per garden year (40 s)
const NATIVE = ['milkweed', 'poppy', 'sage'];
const TALL = { milkweed: 115, poppy: 75, sage: 130, sumac: 140 };   //full height in plant units
const PHASES = [[0.2, 'grow'], [0.6, 'bloom'], [0.8, 'invade'], [0.95, 'remove'], [1, 'dormant']];
const LABEL = { grow: 'spring: natives grow', bloom: 'summer: monarchs and a hummingbird visit',
  invade: 'autumn: invasive sumac spreads', remove: 'winter: sumac pulled, natives replanted', dormant: 'winter' };
const C = { bg: BG, text: INK, stem: '#4f7a3a', stem2: '#7a9a5a', sageLeaf: '#93a88a',
  milkweed: '#d97aa0', poppy: '#f28c28', sage: '#7b5ea7', sumac: '#a2412c', sumac2: '#c2603e',
  wing: '#e07b1f', ink: '#2b1b17', bird: '#2a7f7a', throat: '#c2185b' };
export const STILL_STEPS = 900;   //mid-summer, so the still frame shows blooms and visitors

export function seasonAt(frame) {
  /**
   * Gives the position in the garden year and its phase.
   *
   * @param {number} frame Step count since the start (any integer, wraps every YEAR).
   * @returns {{t: number, phase: string}} t in [0, 1) and one of grow, bloom, invade, remove, dormant.
   *
   * Structure:
   * Wraps the frame into one year, then finds the first phase whose end is past t.
   */
  const t = (((frame % YEAR) + YEAR) % YEAR) / YEAR;
  return { t, phase: PHASES.find(([end]) => t < end)[1] };
}

export function bloomAt(t) {
  /**
   * Gives how open the flowers are at a point in the year.
   *
   * @param {number} t Year fraction in [0, 1).
   * @returns {number} 0 (closed) to 1 (fully open).
   *
   * Structure:
   * Opens linearly over t 0.2-0.26 and closes over 0.54-0.6.
   */
  return Math.max(0, Math.min(1, (t - 0.2) / 0.06, (0.6 - t) / 0.06));
}

export function spreadSumac(slots, rng, p) {
  /**
   * Lets sumac take over neighbouring slots.
   *
   * @param {{kind: string, g: number}[]} slots Garden slots, left to right (mutated).
   * @param {() => number} rng Seeded uniform generator.
   * @param {number} p Chance that each slot next to sumac is taken this round.
   * @returns {{kind: string, g: number}[]} The same slots.
   *
   * Structure:
   * Decides every slot from the state before the round, so sumac moves at most one
   * slot per round. A taken slot becomes a young sumac (g = 0.3).
   */
  const hit = slots.map((s, i) => s.kind !== 'sumac'
    && [slots[i - 1], slots[i + 1]].some((n) => n && n.kind === 'sumac') && rng() < p);
  hit.forEach((h, i) => { if (h) slots[i] = { kind: 'sumac', g: 0.3, out: 0 }; });
  return slots;
}

export function replant(slots, rng, minMilkweed = 4) {
  /**
   * Plants natives in every empty slot, favouring milkweed for monarchs.
   *
   * @param {{kind: string, g: number}[]} slots Garden slots (mutated).
   * @param {() => number} rng Seeded uniform generator.
   * @param {number} [minMilkweed=4] Milkweed count to reach before other natives are chosen.
   * @returns {{kind: string, g: number}[]} The same slots.
   *
   * Structure:
   * Each empty slot gets milkweed while the garden has fewer than minMilkweed,
   * otherwise a random native. New plants start as seedlings (g = 0.15).
   */
  for (const s of slots.filter((o) => o.kind === 'empty')) {
    const milk = slots.filter((o) => o.kind === 'milkweed').length;
    Object.assign(s, { kind: milk < minMilkweed ? 'milkweed' : NATIVE[(rng() * 3) | 0], g: 0.15 });
  }
  return slots;
}

export function flowers(slots, kinds, t) {
  /**
   * Lists the slots with open flowers of the given kinds.
   *
   * @param {{kind: string, g: number}[]} slots Garden slots.
   * @param {string[]} kinds Plant kinds to accept (sumac never flowers here).
   * @param {number} t Year fraction.
   * @returns {number[]} Indices of grown plants of those kinds while flowers are open.
   *
   * Structure:
   * Empty unless bloomAt(t) is over a half; otherwise filters by kind and growth.
   */
  if (bloomAt(t) < 0.5) return [];
  return slots.flatMap((s, i) => (kinds.includes(s.kind) && NATIVE.includes(s.kind) && s.g > 0.7 ? [i] : []));
}

function geom(st, i) {
  /**
   * Gives where a slot sits and how tall its plant is drawn.
   *
   * @param {object} st Garden state.
   * @param {number} i Slot index.
   * @returns {{x: number, top: number}} Slot centre x, and y of the plant's top (kept inside the card).
   *
   * Structure:
   * Slots are evenly spaced with half a gap at each end; height is TALL * g * scale.
   */
  const s = st.slots[i];
  return { x: st.w * (i + 0.5) / st.slots.length, top: Math.max(0, st.ground - (TALL[s.kind] || 0) * s.g * st.sc) };
}

export function init(w, h, seed, nSlots = 10) {
  /**
   * Creates a garden in late winter, with stems ready to regrow.
   *
   * @param {number} w Canvas width in CSS pixels.
   * @param {number} h Canvas height in CSS pixels.
   * @param {number} seed Integer seed.
   * @param {number} [nSlots=10] Number of planting slots.
   * @returns {object} State: size, scale, ground line, seed, rng, frame, year, slots, agents.
   *
   * Structure:
   * Picks random natives, then converts random slots until at least three (or all)
   * are milkweed. Plants start at g = 0.35, the same as after every winter.
   */
  const rng = mulberry32(seed);
  const slots = Array.from({ length: nSlots }, () => ({ kind: NATIVE[(rng() * 3) | 0], g: 0.35 }));
  while (slots.filter((s) => s.kind === 'milkweed').length < Math.min(3, nSlots)) slots[(rng() * nSlots) | 0].kind = 'milkweed';
  return { w, h, sc: Math.max(0.3, 1.3 * Math.min(w / 480, h / 360)), ground: h * 0.84, seed, rng,
    frame: 0, year: 0, slots, agents: [] };
}

function stepPlants(st, phase, f) {
  /**
   * Grows, invades, removes and replants for one step.
   *
   * @param {object} st Garden state (mutated).
   * @param {string} phase Current phase name.
   * @param {number} f Step within the year.
   * @returns {void}
   *
   * Structure:
   * Natives grow in spring and summer and die back to winter stems (g 0.35) later;
   * sumac grows except while pulled. Autumn starts with sumac at one edge and
   * spreads it every 50 steps. In the removal phase one sumac at a time leans over
   * and shrinks, and its slot is replanted. Any sumac left by winter is cleared.
   */
  for (const s of st.slots) {
    if (s.kind === 'sumac') s.g = Math.min(1, s.g + 0.004);
    else if (phase === 'grow' || phase === 'bloom') s.g = Math.min(1, s.g + 0.0025);
    else if (phase !== 'invade' && s.g > 0.35) s.g = Math.max(0.35, s.g - 0.002);
  }
  if (f === YEAR * 0.6) st.slots[st.rng() < 0.5 ? 0 : st.slots.length - 1] = { kind: 'sumac', g: 0.3, out: 0 };
  if (phase === 'invade' && f % 50 === 0) spreadSumac(st.slots, st.rng, 0.3);
  const pulled = phase === 'remove' ? st.slots.find((s) => s.kind === 'sumac') : null;
  if (pulled) pulled.out += 0.02;
  for (const s of st.slots) if (s.kind === 'sumac' && (s.out >= 1 || phase === 'dormant')) s.kind = 'empty';
  replant(st.slots, st.rng);
}

function retarget(a, st, t) {
  /**
   * Sends a pollinator to a new flower, or to a random spot if none are open.
   *
   * @param {object} a The pollinator (mutated).
   * @param {object} st Garden state.
   * @param {number} t Year fraction.
   * @returns {void}
   *
   * Structure:
   * Monarchs choose open milkweed (any flower if none); the hummingbird chooses any
   * open native, preferring a different one from its last. Monarchs land on top,
   * the hummingbird hovers beside the flower facing it. Then the wait timer is reset.
   */
  const mon = a.kind === 'monarch';
  let list = flowers(st.slots, mon ? ['milkweed'] : NATIVE, t);
  if (!list.length && mon) list = flowers(st.slots, NATIVE, t);
  if (list.length > 1) list = list.filter((i) => i !== a.slot);
  a.slot = list.length ? list[(st.rng() * list.length) | 0] : -1;
  const g = a.slot >= 0 ? geom(st, a.slot) : { x: st.w * st.rng(), top: st.h * (0.2 + 0.4 * st.rng()) };
  a.dir = g.x >= a.x ? 1 : -1;
  a.tx = mon ? g.x : g.x - 12 * st.sc * a.dir;
  a.ty = Math.max(0, g.top - (mon ? 6 : 2) * st.sc);
  a.wait = mon ? 70 : 50;
}

function stepAgent(a, st, t) {
  /**
   * Moves one pollinator a step towards its target, then waits and picks another.
   *
   * @param {object} a The pollinator (mutated).
   * @param {object} st Garden state.
   * @param {number} t Year fraction.
   * @returns {void}
   *
   * Structure:
   * From t = 0.6 the target is just past the nearer edge. Movement is capped at the
   * agent's speed and eases in at the end, so the hummingbird darts then brakes.
   * On arrival it counts down its wait, then retargets.
   */
  if (t >= 0.6) [a.tx, a.ty, a.dir] = a.x < st.w / 2 ? [-30, a.y, -1] : [st.w + 30, a.y, 1];
  const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy);
  if (d > 0.5) {
    const v = Math.min(a.speed, Math.max(d * 0.2, 0.5), d) / d;
    a.x += dx * v;
    a.y += dy * v;
  } else if (t < 0.6 && --a.wait <= 0) retarget(a, st, t);
}

export function step(st, dt) {
  /**
   * Advances the garden by one step.
   *
   * @param {object} st State from init (mutated).
   * @param {number} dt Seconds per step. Ignored: each call is one step, so any dt is safe.
   * @returns {void}
   *
   * Structure:
   * A new year reseeds the rng from seed + year, so each year differs. Plants step,
   * two monarchs and a hummingbird arrive at the start of summer from random edges,
   * and they are dropped once they leave the card (or at once in deep winter).
   */
  const f = ++st.frame % YEAR;
  if (f === 0) st.rng = mulberry32(st.seed + ++st.year);
  const { t, phase } = seasonAt(st.frame);
  stepPlants(st, phase, f);
  if (f === YEAR * 0.2) {
    st.agents = ['monarch', 'monarch', 'hummer'].map((kind) => {
      const x = st.rng() < 0.5 ? -20 : st.w + 20, y = st.h * (0.2 + 0.3 * st.rng());
      return { kind, x, y, tx: x, ty: y, slot: -1, dir: 1, wait: 0,
        speed: (kind === 'monarch' ? 0.8 : 9) * st.sc, ph: 6 * st.rng() };
    });
  }
  st.agents.forEach((a) => stepAgent(a, st, t));
  st.agents = phase === 'dormant' ? [] : st.agents.filter((a) => a.x > -30 && a.x < st.w + 30);
}

function blob(ctx, x, y, rx, ry, rot, col) {
  /**
   * Fills one ellipse: the building block for leaves, petals, wings and bodies.
   *
   * @param {CanvasRenderingContext2D} ctx Drawing context.
   * @param {number} x Centre x.
   * @param {number} y Centre y.
   * @param {number} rx Radius along the ellipse's own x axis.
   * @param {number} ry Radius along its own y axis.
   * @param {number} rot Rotation in radians.
   * @param {string} col Fill colour.
   * @returns {void}
   *
   * Structure:
   * One path, one ellipse, one fill.
   */
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(rx, 0), Math.max(ry, 0), rot, 0, 2 * Math.PI);
  ctx.fill();
}

function curve(ctx, col, width, cx, cy, ex, ey) {
  /**
   * Strokes one curved line from the origin: stems, and the hummingbird's beak.
   *
   * @param {CanvasRenderingContext2D} ctx Drawing context.
   * @param {string} col Line colour.
   * @param {number} width Line width.
   * @param {number} cx Control point x (on the line for a straight stroke).
   * @param {number} cy Control point y.
   * @param {number} ex End x.
   * @param {number} ey End y.
   * @returns {void}
   *
   * Structure:
   * One quadratic curve from (0, 0), stroked.
   */
  ctx.strokeStyle = col;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(cx, cy, ex, ey);
  ctx.stroke();
}

function drawPlant(ctx, s, x, y, sc, open, toward) {
  /**
   * Draws one plant so each kind is recognisable by shape and colour.
   *
   * @param {CanvasRenderingContext2D} ctx Drawing context.
   * @param {{kind: string, g: number, out?: number}} s The slot's plant.
   * @param {number} x Base x.
   * @param {number} y Ground y.
   * @param {number} sc Card scale.
   * @param {number} open How open the flowers are (0 to 1).
   * @param {number} toward 1 or -1: the side the card centre is on (sumac arches that way).
   * @returns {void}
   *
   * Structure:
   * Works in plant units from the base, scaled by sc; leaves of young plants are
   * smaller. Milkweed: broad paired leaves and a pink ball of florets. Poppy: low
   * leaves and an orange cup of three petals. Sage: grey-green base leaves and a
   * purple spike. Sumac: two arching red-brown stems lined with red leaflets; while
   * pulled it leans over as `out` rises.
   */
  if (s.kind === 'empty') return;
  const H = TALL[s.kind] * s.g, L = Math.min(1, 0.3 + s.g);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sc * (s.kind === 'sumac' ? toward : 1), sc);
  if (s.kind === 'sumac') {
    ctx.rotate(s.out * 1.3);
    for (const [ex, ey] of [[0.5 * H, -H], [-0.15 * H, -0.8 * H]]) {
      curve(ctx, C.sumac, 2, 0.1 * ex, 0.7 * ey, ex, ey);
      for (const f of [0.45, 0.6, 0.75, 0.9]) for (const side of [-1, 1]) {
        const bx = 2 * (1 - f) * f * 0.1 * ex + f * f * ex, by = 2 * (1 - f) * f * 0.7 * ey + f * f * ey;
        blob(ctx, bx + side * 7, by + 2, 9, 3.2, side * 0.45, f > 0.7 ? C.sumac2 : C.sumac);
      }
    }
  } else curve(ctx, s.kind === 'milkweed' ? C.stem : C.stem2, 2, 0, -H / 2, 0, -H);
  if (s.kind === 'milkweed') {
    for (const f of [0.35, 0.6]) for (const side of [-1, 1]) blob(ctx, side * 8 * L, -f * H, 9 * L, 4 * L, side * 0.35, C.stem);
    for (let k = 0; k < 8 * open; k++) blob(ctx, 6 * Math.cos(k * 0.8), -H + 4 * Math.sin(k * 0.8) - 3, 3, 3, 0, C.milkweed);
  } else if (s.kind === 'poppy') {
    for (const side of [-1, 1]) blob(ctx, side * 7 * L, -6, 8 * L, 2.5 * L, side * 0.5, C.stem2);
    for (const r of [-0.55, 0, 0.55]) blob(ctx, Math.sin(r) * 6 * open, -H - 5, 5 * open, 9 * open, r, C.poppy);
  } else {
    for (const side of [-1, 1]) blob(ctx, side * 9 * L, -6, 10 * L, 3.5 * L, side * 0.25, C.sageLeaf);
    for (let k = 0; k < 6; k++) blob(ctx, 0, -H + k * 7, 3.4 * open, 2.8 * open, 0, C.sage);
  }
  ctx.restore();
}

function drawAgent(ctx, a, frame, sc) {
  /**
   * Draws a monarch with flapping wings, or the hummingbird hovering.
   *
   * @param {CanvasRenderingContext2D} ctx Drawing context.
   * @param {object} a The pollinator.
   * @param {number} frame Global step count (drives wingbeats and bobbing).
   * @param {number} sc Card scale.
   * @returns {void}
   *
   * Structure:
   * Monarch: four orange wings squashed by |sin| for the flap, with a dark body,
   * drifting up and down. Hummingbird: teal body, head and tail, rose throat, a
   * beak towards the flower and a blurred wing; it bobs slightly.
   */
  ctx.save();
  if (a.kind === 'monarch') {
    ctx.translate(a.x, a.y + Math.sin(frame * 0.05 + a.ph) * 4 * sc);
    ctx.scale(sc * (0.15 + 0.85 * Math.abs(Math.sin(frame * 0.25 + a.ph))), sc);
    for (const side of [-1, 1]) {
      blob(ctx, side * 6, -3, 6.5, 4.5, side * 0.5, C.ink);
      blob(ctx, side * 6, -3, 5, 3.3, side * 0.5, C.wing);
      blob(ctx, side * 4, 4, 4, 3, -side * 0.6, C.wing);
    }
    blob(ctx, 0, 0, 1.3, 6, 0, C.ink);
  } else {
    ctx.translate(a.x, a.y + Math.sin(frame * 0.6) * 0.8 * sc);
    ctx.scale(sc * a.dir, sc);
    blob(ctx, -8, 3, 4, 1.5, 0.5, C.bird);
    blob(ctx, 0, 0, 7, 3.2, -0.3, C.bird);
    blob(ctx, 6, -3, 3, 3, 0, C.bird);
    blob(ctx, 5, 0, 2, 1.6, 0, C.throat);
    blob(ctx, -1, -5, 2, 6, Math.sin(frame * 1.7) * 0.6, 'rgba(42,127,122,0.35)');
    ctx.translate(8.5, -3.5);
    curve(ctx, C.ink, 1, 3, -0.5, 6.5, -1);
  }
  ctx.restore();
}

export function draw(ctx, st) {
  /**
   * Paints the whole garden scene.
   *
   * @param {CanvasRenderingContext2D} ctx Context scaled to CSS pixels.
   * @param {object} st State from init.
   * @returns {void}
   *
   * Structure:
   * Background, then a ground band that fades from green to straw in autumn and
   * back at the end of winter, then plants, pollinators and a season caption.
   */
  const { w, h, sc } = st;
  const { t, phase } = seasonAt(st.frame);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, w, h);
  const k = Math.max(0, Math.min(1, (t - 0.55) / 0.1, (1 - t) / 0.05));
  ctx.fillStyle = `rgb(${185 + 31 * k},${199 + 2 * k},${154 + 9 * k})`;
  ctx.fillRect(0, st.ground, w, h - st.ground);
  st.slots.forEach((s, i) => drawPlant(ctx, s, geom(st, i).x, st.ground, sc, bloomAt(t), i < st.slots.length / 2 ? 1 : -1));
  st.agents.forEach((a) => drawAgent(ctx, a, st.frame, sc));
  ctx.fillStyle = C.text;
  ctx.font = '12px system-ui';
  ctx.fillText(`year ${st.year + 1} \u00b7 ${LABEL[phase]}`, 10, 18);
}
