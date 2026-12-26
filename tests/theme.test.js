//tests for the dark-mode switch (site/js/theme.js), with a stand-in page
import { test } from 'node:test';
import assert from 'node:assert/strict';

function fakePage({ saved = null, dark = false, blocked = false, button = true } = {}) {
  /**
   * Sets up just enough of a browser for theme.js to run.
   *
   * @param {object} [o] Options.
   * @param {string|null} [o.saved=null] Theme already in storage.
   * @param {boolean} [o.dark=false] True if the system prefers dark.
   * @param {boolean} [o.blocked=false] True to make storage throw, as in some private windows.
   * @param {boolean} [o.button=true] False to leave the switch off the page.
   * @returns {{root: object, button: object|null, store: Map, ready: () => void}} The page
   *   parts, and a function that fires DOMContentLoaded.
   *
   * Structure:
   * Replaces document, localStorage and matchMedia on globalThis with small stand-ins
   * that record what the script does.
   */
  const store = new Map(saved ? [['theme', saved]] : []);
  const root = { dataset: {} };
  const btn = button ? { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(k, f) { this.click = f; } } : null;
  let ready = () => {};
  const check = () => { if (blocked) throw new Error('blocked'); };
  globalThis.localStorage = {
    getItem: (k) => (check(), store.get(k) ?? null),
    setItem: (k, v) => (check(), store.set(k, v)),
  };
  globalThis.matchMedia = () => ({ matches: dark });
  globalThis.document = {
    documentElement: root,
    querySelector: () => btn,
    addEventListener: (k, f) => { ready = f; },
  };
  return { root, button: btn, store, ready: () => ready() };
}

async function load() {
  /**
   * Runs theme.js afresh.
   *
   * @returns {Promise<void>} Resolves once the script has run.
   *
   * Structure:
   * Imports the file with a unique query string, so node runs it again each time.
   */
  await import(`../site/js/theme.js?${Math.random()}`);
}

test('follows the system theme when nothing is saved, and a saved choice wins', async () => {
  let page = fakePage({ dark: true });
  await load();
  assert.equal(page.root.dataset.theme, 'dark');
  page = fakePage({ dark: true, saved: 'light' });
  await load();
  assert.equal(page.root.dataset.theme, 'light');
});

test('the switch flips the theme, saves it, and reports its state', async () => {
  const page = fakePage();
  await load();
  page.ready();
  assert.equal(page.button.attrs['aria-pressed'], 'false');
  page.button.click();
  assert.equal(page.root.dataset.theme, 'dark');
  assert.equal(page.store.get('theme'), 'dark');
  assert.equal(page.button.attrs['aria-pressed'], 'true');
  page.button.click();
  assert.equal(page.root.dataset.theme, 'light');
});

test('blocked storage and a missing switch do not break the page', async () => {
  let page = fakePage({ blocked: true, dark: true });
  await load();
  page.ready();
  page.button.click();
  assert.equal(page.root.dataset.theme, 'light');
  page = fakePage({ button: false });
  await load();
  assert.doesNotThrow(() => page.ready());
  assert.equal(page.root.dataset.theme, 'light');
});
