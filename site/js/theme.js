//dark mode: applies the saved (or system) theme before the page paints, then wires the switch
//loaded as a plain script in <head>, so it runs before the body is drawn

function savedTheme() {
  /**
   * Reads the theme the visitor last picked.
   *
   * @returns {string|null} 'light', 'dark', or null if nothing is saved or storage is blocked.
   *
   * Structure:
   * Reads localStorage inside try/catch, since private windows may refuse access.
   */
  try {
    return localStorage.getItem('theme');
  } catch {
    return null;
  }
}

function setTheme(theme, save) {
  /**
   * Switches the page between light and dark.
   *
   * @param {string} theme 'light' or 'dark'.
   * @param {boolean} save True to remember the choice for the next visit.
   * @returns {void}
   *
   * Structure:
   * Sets data-theme on <html> (style.css does the rest), updates the switch's pressed
   * state if it exists yet, and saves the choice when asked.
   */
  document.documentElement.dataset.theme = theme;
  const button = document.querySelector('.theme-toggle');
  if (button) button.setAttribute('aria-pressed', String(theme === 'dark'));
  if (save) {
    try {
      localStorage.setItem('theme', theme);
    } catch {
      //storage blocked: the choice lasts for this page only
    }
  }
}

function wireSwitch() {
  /**
   * Makes the menu bar's switch flip the theme.
   *
   * @returns {void}
   *
   * Structure:
   * Syncs the button with the current theme, then flips and saves on each click.
   */
  const button = document.querySelector('.theme-toggle');
  if (!button) return;
  setTheme(document.documentElement.dataset.theme, false);
  button.addEventListener('click', () => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
  });
}

setTheme(savedTheme() || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'), false);
document.addEventListener('DOMContentLoaded', wireSwitch);
