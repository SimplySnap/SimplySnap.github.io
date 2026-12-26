//page wiring: start the hero and the one visible project card, stop everything else
import { initHero } from './hero/hero.js';
import { mountCard } from './lib/card.js';
import { heroFade, pickActive, onScroll } from './lib/scroll.js';
import * as fire from './projects/fire.js';
import * as xy from './projects/xy.js';
import * as pso from './projects/pso.js';
import * as rps from './projects/rps.js';
import * as gnca from './projects/gnca.js';
import * as pdlp from './projects/pdlp.js';
import * as garden from './projects/garden.js';
import * as attractor from './projects/attractor.js';

//each <canvas data-anim="name"> in index.html uses the module with that name
const MODULES = { fire, xy, pso, rps, gnca, pdlp, garden, attractor };

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function setupHero() {
  /**
   * Starts the hero animation and fades it out as the page scrolls.
   *
   * @returns {void}
   *
   * Structure:
   * On every scroll frame, sets the canvas opacity from heroFade. At zero the canvas
   * is hidden and the simulation is stopped, so it uses no processor time.
   * Leaving the browser tab also stops it.
   */
  const section = document.getElementById('hero');
  const canvas = section.querySelector('canvas');
  const hero = initHero(section, canvas, { reduced });

  function update() {
    /**
     * Applies the fade for the current scroll position.
     *
     * @returns {void}
     *
     * Structure:
     * Reads scrollY and the window height (neither forces a layout), writes opacity.
     */
    const f = heroFade(window.scrollY, window.innerHeight);
    canvas.style.opacity = f;
    canvas.style.visibility = f > 0 ? 'visible' : 'hidden';
    hero.setVisible(f > 0 && !document.hidden);
  }

  onScroll(update);
  document.addEventListener('visibilitychange', update);
  update();
}

function setupCards() {
  /**
   * Mounts every project animation and runs only the card on top.
   *
   * @returns {void}
   *
   * Structure:
   * Mounts each canvas with its module. An IntersectionObserver records how much of
   * each canvas is in view. pickActive chooses the top card; only that card animates.
   */
  const canvases = [...document.querySelectorAll('canvas[data-anim]')];
  const cards = canvases.map((c, i) => mountCard(c, MODULES[c.dataset.anim], i + 1, reduced));
  const ratios = canvases.map(() => 0);
  let active = -1;

  function refresh() {
    /**
     * Switches the running card to match the latest visibility numbers.
     *
     * @returns {void}
     *
     * Structure:
     * Picks the top card (none while the tab is hidden) and toggles each card.
     */
    const next = document.hidden ? -1 : pickActive(ratios);
    if (next === active) return;
    active = next;
    cards.forEach((card, i) => card.setActive(i === active));
  }

  function seen(entries) {
    /**
     * Records new visibility numbers from the IntersectionObserver.
     *
     * @param {IntersectionObserverEntry[]} entries The canvases whose visibility changed.
     * @returns {void}
     *
     * Structure:
     * Stores each canvas's visible fraction, then lets refresh pick the active card.
     */
    for (const e of entries) ratios[canvases.indexOf(e.target)] = e.intersectionRatio;
    refresh();
  }

  const io = new IntersectionObserver(seen, { threshold: [0, 0.25, 0.5, 0.75, 1] });
  canvases.forEach((c) => io.observe(c));
  document.addEventListener('visibilitychange', refresh);
}

setupHero();
setupCards();
