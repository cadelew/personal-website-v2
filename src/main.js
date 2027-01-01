import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './styles.css';
import { createAsciiDiffusion } from './ascii-diffusion/index.js';
import { initGithubStats } from './github-stats.js';
import { bindRowMarkers, initProjects } from './projects.js';

const THEME_KEY = 'theme';

function getPreferredTheme() {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Ignore storage access errors.
  }
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function applyTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  const meta = document.querySelector('meta[name="theme-color"]');
  const bg = next === 'light' ? '#f4f4f2' : '#050505';
  if (meta instanceof HTMLMetaElement) {
    meta.content = bg;
  }
  document.documentElement.style.colorScheme = next;
  document.documentElement.style.backgroundColor = bg;
  document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
    if (!(button instanceof HTMLButtonElement)) return;
    button.textContent = next === 'light' ? 'dark' : 'light';
    button.setAttribute(
      'aria-label',
      next === 'light' ? 'switch to dark mode' : 'switch to light mode',
    );
  });
  window.dispatchEvent(new CustomEvent('themechange', { detail: { theme: next } }));
  return next;
}

function initThemeToggle() {
  applyTheme(getPreferredTheme());

  document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
    if (!(button instanceof HTMLButtonElement)) return;
    button.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') === 'light'
        ? 'light'
        : 'dark';
      const next = applyTheme(current === 'light' ? 'dark' : 'light');
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        // Ignore storage access errors.
      }
    });
  });
}

initThemeToggle();
initProjects();
bindRowMarkers();

const year = document.querySelector('#year');
if (year) year.textContent = new Date().getFullYear().toString();

const asciiRoot = document.querySelector('#ascii-banner');
const asciiCanvas = document.querySelector('#ascii-canvas');
const previousAsciiCleanup = window.__cadenAsciiCleanup;
if (typeof previousAsciiCleanup === 'function') previousAsciiCleanup();

let asciiCleanup = null;
if (asciiRoot instanceof HTMLElement && asciiCanvas instanceof HTMLCanvasElement) {
  asciiCleanup = createAsciiDiffusion({ root: asciiRoot, canvas: asciiCanvas });
}

function releaseAscii() {
  asciiCleanup?.();
  asciiCleanup = null;
  if (window.__cadenAsciiCleanup === releaseAscii) {
    delete window.__cadenAsciiCleanup;
  }
}

window.__cadenAsciiCleanup = releaseAscii;
// A persisted page can come back through the back button, so keep its banner alive.
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) releaseAscii();
});
if (import.meta.hot) import.meta.hot.dispose(releaseAscii);

const githubRoot = document.querySelector('[data-github-stats]');
if (githubRoot instanceof HTMLElement) {
  initGithubStats(githubRoot);
}
