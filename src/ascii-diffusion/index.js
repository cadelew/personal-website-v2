import { scenes as defaultScenes } from './scenes.js';
import { TOTAL_STEPS } from './sampler.js';
import { FONT, createRenderer, glyphShapes, measureLayout } from './renderer.js';

const DENOISE_MS = 4500;
const HOLD_MS = 6000;
const RENOISE_MS = 1200;
/** How often each noisy cell picks a new value, per millisecond. */
const NOISE_RATE = 0.006;
/** Longest time one frame may advance, so a stall slows down instead of skipping. */
const MAX_FRAME_MS = 50;
const RESIZE_DELAY_MS = 100;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}`));
    image.src = src;
  });
}

function readPixels(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return {
    pixels: context.getImageData(0, 0, canvas.width, canvas.height).data,
    width: canvas.width,
    height: canvas.height,
  };
}

function assetUrl(path) {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}${path.replace(/^\//, '')}`;
}

/**
 * ASCII diffusion banner. Returns a cleanup function.
 *
 * `level` runs from 0, pure noise, to 1, the finished picture. Frames are only
 * requested while it is moving. A finished picture costs nothing until its hold
 * timer runs out.
 */
export function createAsciiDiffusion({ root, canvas, scenes = defaultScenes }) {
  const renderer = createRenderer(canvas, () => draw());
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const still = !renderer.animated
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const labelEl = root.querySelector('[data-ascii-label]');
  const stepEl = root.querySelector('[data-ascii-step]');
  const scenesEl = root.querySelector('[data-ascii-scenes]');
  const pauseEl = root.querySelector('[data-ascii-pause]');

  let loaded = [];
  let sceneIndex = 0;
  let pendingScene = null;
  let phase = 'denoise';
  let level = 0;
  let clock = 0;
  let seed = 1;
  let shownStep = -1;

  // The grid on screen, and the one being prepared after a resize.
  let active = null;
  let incoming = null;
  let gridId = 0;

  let raf = 0;
  let lastFrame = 0;
  let holdTimer = 0;
  let holdStarted = 0;
  let holdLeft = HOLD_MS;
  let resizeTimer = 0;
  let paused = false;
  let visible = true;
  let documentVisible = !document.hidden;
  let disposed = false;

  function setSceneStatus() {
    const scene = loaded[sceneIndex];
    if (!scene) return;
    if (labelEl) labelEl.textContent = scene.label;
    canvas.setAttribute('aria-label', `ASCII diffusion of ${scene.alt}`);
    scenesEl?.querySelectorAll('[data-scene]').forEach((button) => {
      button.setAttribute('aria-pressed', button.dataset.scene === scene.id ? 'true' : 'false');
    });
  }

  function draw() {
    if (!active) return;
    renderer.draw(level, clock, seed);
    const step = Math.floor(level * TOTAL_STEPS);
    if (step === shownStep) return;
    shownStep = step;
    // Padded so the centered controls do not shift between one and two digits.
    if (stepEl) stepEl.textContent = `step ${String(step).padStart(2, '\u00a0')}/${TOTAL_STEPS}`;
  }

  /** Switch scenes. Returns false if the scene is still being prepared. */
  function showScene(index, instant) {
    const next = index % loaded.length;
    const prepared = active?.scenes[next];
    if (!prepared) return false;
    sceneIndex = next;
    pendingScene = null;
    seed += 17;
    renderer.setScene(prepared);
    phase = instant ? 'hold' : 'denoise';
    level = instant ? 1 : 0;
    holdLeft = HOLD_MS;
    setSceneStatus();
    draw();
    return true;
  }

  function advance(elapsed) {
    clock += elapsed * NOISE_RATE;
    if (phase === 'denoise') {
      level = Math.min(1, level + elapsed / DENOISE_MS);
      if (level === 1) {
        phase = 'hold';
        holdLeft = HOLD_MS;
      }
    } else if (phase === 'renoise') {
      level = Math.max(0, level - elapsed / RENOISE_MS);
      // The noise carries straight on into the next scene.
      if (level === 0 && showScene(pendingScene ?? sceneIndex + 1, false)) return;
    }
    draw();
  }

  function tick(now) {
    raf = 0;
    const elapsed = lastFrame ? Math.min(MAX_FRAME_MS, Math.max(0, now - lastFrame)) : 0;
    lastFrame = now;
    advance(elapsed);
    run();
  }

  /** Schedule whatever comes next: a frame, the end of a hold, or nothing. */
  function run() {
    if (still || paused || disposed || !active || !visible || !documentVisible) return;
    if (phase !== 'hold') {
      if (!raf) raf = requestAnimationFrame(tick);
      return;
    }
    if (holdTimer) return;
    holdStarted = performance.now();
    holdTimer = setTimeout(() => {
      holdTimer = 0;
      phase = 'renoise';
      lastFrame = 0;
      run();
    }, holdLeft);
  }

  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    lastFrame = 0;
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = 0;
      holdLeft = Math.max(0, holdLeft - (performance.now() - holdStarted));
    }
  }

  /** Ask the worker for every scene at the current canvas size. */
  function requestGrid() {
    resizeTimer = 0;
    const rect = canvas.getBoundingClientRect();
    if (disposed || !loaded.length || !rect.width || !rect.height) return;
    const layout = measureLayout(rect.width, rect.height);
    const current = incoming ?? active;
    if (current && JSON.stringify(current.layout) === JSON.stringify(layout)) return;
    gridId += 1;
    incoming = { id: gridId, layout, scenes: [] };
    const { cols, rows, cellAspect } = layout;
    worker.postMessage({
      type: 'grid',
      id: gridId,
      grid: { cols, rows, cellAspect },
      shapes: glyphShapes(layout),
    });
  }

  function onPrepared({ data }) {
    if (disposed) return;
    const grid = incoming?.id === data.id ? incoming : active;
    if (grid?.id !== data.id) return;
    grid.scenes[data.index] = { cells: data.cells, blur: data.blur };
    if (grid !== incoming) return;

    // The first grid starts as soon as it can. A resize keeps the old picture up
    // until every scene is ready, then swaps within a single frame.
    const first = !active;
    if (!first && data.index < loaded.length - 1) return;
    active = incoming;
    incoming = null;
    renderer.setLayout(active.layout);
    if (first) {
      showScene(0, still);
      run();
    } else {
      renderer.setScene(active.scenes[sceneIndex]);
      draw();
    }
  }

  function onResize() {
    if (!loaded.length) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(requestGrid, RESIZE_DELAY_MS);
  }

  function onPause() {
    paused = !paused;
    if (pauseEl) {
      pauseEl.textContent = paused ? '[play]' : '[pause]';
      pauseEl.setAttribute('aria-pressed', paused ? 'true' : 'false');
    }
    if (paused) stop();
    else run();
  }

  function onSceneClick(event) {
    const button = event.target instanceof Element ? event.target.closest('[data-scene]') : null;
    if (!(button instanceof HTMLButtonElement)) return;
    const index = loaded.findIndex((scene) => scene.id === button.dataset.scene);
    if (index < 0 || (index === sceneIndex && pendingScene === null)) return;
    if (still || paused) {
      showScene(index, true);
      return;
    }
    // Dissolve from wherever the picture is now, then resolve the chosen scene.
    stop();
    pendingScene = index;
    phase = 'renoise';
    run();
  }

  function onVisibility() {
    documentVisible = !document.hidden;
    if (documentVisible) run();
    else stop();
  }

  function onTheme() {
    renderer.setTheme();
    draw();
  }

  if (scenesEl) {
    scenesEl.replaceChildren();
    scenes.forEach((scene) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.scene = scene.id;
      button.textContent = `[${scene.id.replace(/-/g, ' ')}]`;
      button.setAttribute('aria-pressed', 'false');
      scenesEl.append(button);
    });
    scenesEl.addEventListener('click', onSceneClick);
  }

  worker.addEventListener('message', onPrepared);
  pauseEl?.addEventListener('click', onPause);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('themechange', onTheme);
  // Zooming or changing monitors alters the pixel ratio but not the canvas size.
  window.addEventListener('resize', onResize);

  const resizeObserver = new ResizeObserver(onResize);
  resizeObserver.observe(canvas);
  const intersectionObserver = new IntersectionObserver(
    ([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      if (visible) run();
      else stop();
    },
    { rootMargin: '120px' },
  );
  intersectionObserver.observe(root);

  // Glyph shapes are measured from the font, so it has to be there first.
  const fontReady = document.fonts.load(FONT).catch(() => {});

  const ready = Promise.all(
    scenes.map(async (scene) => {
      try {
        return { ...scene, ...readPixels(await loadImage(assetUrl(scene.image))) };
      } catch (error) {
        console.warn(error);
        return null;
      }
    }),
  ).then(async (results) => {
    await fontReady;
    if (disposed) return;
    const usable = results.filter(Boolean);
    if (!usable.length) {
      if (labelEl) labelEl.textContent = 'scene unavailable';
      return;
    }
    worker.postMessage(
      {
        type: 'scenes',
        scenes: usable.map(({ pixels, width, height, fade }) => ({ pixels, width, height, fade })),
      },
      usable.map((scene) => scene.pixels.buffer),
    );
    loaded = usable.map(({ id, label, alt }) => ({ id, label, alt }));
    requestGrid();
  });

  // Debug hook used while tuning. Harmless in production.
  root.__asciiDiffusion = {
    ready,
    stepTo(step) {
      if (!paused) onPause();
      level = Math.min(1, Math.max(0, step / TOTAL_STEPS));
      phase = level === 1 ? 'hold' : 'denoise';
      draw();
    },
    scene(id) {
      return showScene(loaded.findIndex((item) => item.id === id), true);
    },
  };

  return () => {
    disposed = true;
    stop();
    clearTimeout(resizeTimer);
    worker.terminate();
    resizeObserver.disconnect();
    intersectionObserver.disconnect();
    scenesEl?.removeEventListener('click', onSceneClick);
    pauseEl?.removeEventListener('click', onPause);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('themechange', onTheme);
    window.removeEventListener('resize', onResize);
    renderer.dispose();
    delete root.__asciiDiffusion;
  };
}
