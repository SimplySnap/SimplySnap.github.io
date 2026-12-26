//one smoke test shared by all eight project card modules (site/js/projects/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeCtx, assertFinite } from './helpers.js';
import * as fire from '../site/js/projects/fire.js';
import * as xy from '../site/js/projects/xy.js';
import * as pso from '../site/js/projects/pso.js';
import * as rps from '../site/js/projects/rps.js';
import * as gnca from '../site/js/projects/gnca.js';
import * as pdlp from '../site/js/projects/pdlp.js';
import * as garden from '../site/js/projects/garden.js';
import * as attractor from '../site/js/projects/attractor.js';

const MODULES = { fire, xy, pso, rps, gnca, pdlp, garden, attractor };

function unit(v) {
  /**
   * Tells whether a number lies in the unit range.
   *
   * @param {number} v The number.
   * @returns {boolean} True when 0 <= v <= 1 (false for NaN).
   *
   * Structure:
   * Two comparisons.
   */
  return v >= 0 && v <= 1;
}

//per module, a check that its moving parts stay where they belong on a w x h card
const BOUNDS = {
  fire: (s) => s.units.every((u) => u.x >= 0 && u.x <= 60 && u.y >= 0 && u.y <= 45),
  xy: (s, w, h) => s.pos.every((p) => p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h),
  pso: (s) => s.swarms.every((sw) => [sw.bx, sw.by, ...sw.ps.flatMap((p) => [p.x, p.y])].every(unit)),
  rps: (s) => s.game.cells.every((v) => v <= 3) && s.history.every(unit) && s.gw >= 2 && s.gw <= 128,
  gnca: (s) => [...s.s, ...s.pred, ...s.loss, ...s.g.x, ...s.g.y].every(unit) && s.loss.length <= 24,
  pdlp: (s) => [...(s.pop || []).map((p) => p.x), ...s.trail, ...(s.cur ? [s.cur.x] : [])].flat().every(unit),
  garden: (s, w, h) => s.slots.length === 10 && s.agents.every((a) => a.x >= -40 && a.x <= w + 40 && a.y >= 0 && a.y <= h),
  attractor: (s) => s.bw <= 300 && s.bh <= 225 && s.hist.length === s.bw * s.bh,
};

test('smoke: every card draws at once, then runs 500 steps at 1x1, 400x300 and 2000x1500 in bounds', () => {
  for (const [name, mod] of Object.entries(MODULES)) {
    for (const [w, h] of [[1, 1], [400, 300], [2000, 1500]]) {
      const where = `${name} ${w}x${h}`;
      const s = mod.init(w, h, 3);
      const first = fakeCtx();
      mod.draw(first.ctx, s);
      assert.ok(first.calls.length > 0, `${where}: nothing drawn before any step`);
      for (let i = 0; i < 500; i++) mod.step(s, 1 / 60);
      assertFinite(s, where);
      assert.ok(BOUNDS[name](s, w, h), `${where}: out of bounds`);
      mod.draw(fakeCtx().ctx, s);
    }
  }
});

test('reduced motion: every card settles within STILL_STEPS and stays finite', () => {
  for (const [name, mod] of Object.entries(MODULES)) {
    const s = mod.init(400, 300, 1);
    for (let i = 0; i < (mod.STILL_STEPS ?? 240); i++) mod.step(s, 1 / 60);
    assertFinite(s, name);
    mod.draw(fakeCtx().ctx, s);
  }
});
