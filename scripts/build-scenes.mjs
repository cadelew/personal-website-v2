/**
 * Turn the photos in photos/ into small ink maps in public/scenes/.
 *
 *   npm run scenes
 *
 * An ink map is grayscale: black is empty page, white is the densest character.
 * Each scene has its own recipe, because what makes a subject readable in a few
 * thousand characters is dropping everything that is not the subject.
 *
 * Originals stay out of git. The PNGs are metadata-free and at most 640px wide.
 */
import { mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { scenes } from '../src/ascii-diffusion/scenes.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'scenes');
const MAX_WIDTH = 640;

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

const clamp01 = (value) => Math.min(1, Math.max(0, value));

/** Map a..b to 0..1, clamped. */
const ramp = (value, a, b) => clamp01((value - a) / (b - a));

function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Mark the sky: pixels that match `isSky` and connect to the top or sides of the
 * photo. Sky-coloured patches inside the subject stay part of the subject.
 */
function floodSky({ width, height }, isSky) {
  const sky = new Uint8Array(width * height);
  const stack = [];
  const visit = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const index = y * width + x;
    if (sky[index] || !isSky(x, y)) return;
    sky[index] = 1;
    stack.push(index);
  };
  for (let x = 0; x < width; x += 1) visit(x, 0);
  for (let y = 0; y < height; y += 1) {
    visit(0, y);
    visit(width - 1, y);
  }
  while (stack.length) {
    const index = stack.pop();
    const x = index % width;
    const y = (index - x) / width;
    visit(x - 1, y);
    visit(x + 1, y);
    visit(x, y - 1);
    visit(x, y + 1);
  }
  return sky;
}

/** Remove marks narrower than `size` pixels horizontally, keeping the rest. */
function openHorizontal(ink, width, height, size) {
  const eroded = new Float32Array(ink.length);
  const out = new Float32Array(ink.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let min = 1;
      for (let k = 0; k < size; k += 1) min = Math.min(min, ink[y * width + Math.min(width - 1, x + k)]);
      eroded[y * width + x] = min;
    }
    for (let x = 0; x < width; x += 1) {
      let max = 0;
      for (let k = 0; k < size; k += 1) max = Math.max(max, eroded[y * width + Math.max(0, x - k)]);
      out[y * width + x] = max;
    }
  }
  return out;
}

/** Mean of `value` around each pixel, from a summed-area table. */
function localMean({ width, height }, value, radius) {
  const stride = width + 1;
  const table = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let line = 0;
    for (let x = 0; x < width; x += 1) {
      line += value(x, y);
      table[(y + 1) * stride + x + 1] = table[y * stride + x + 1] + line;
    }
  }
  return (x, y) => {
    const x0 = Math.max(0, x - radius);
    const y0 = Math.max(0, y - radius);
    const x1 = Math.min(width, x + radius + 1);
    const y1 = Math.min(height, y + radius + 1);
    const sum = table[y1 * stride + x1] - table[y0 * stride + x1]
      - table[y1 * stride + x0] + table[y0 * stride + x0];
    return sum / ((x1 - x0) * (y1 - y0));
  };
}

/** Test whether a point is inside a polygon given as [x, y] fractions. */
function inside(polygon, u, v) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// The surfer, traced on the Mavericks photo at 1280x720: x1, y1, x2, y2, radius.
const SURFER = [
  [910, 416, 910, 416, 5],
  [876, 429, 902, 421, 2.5],
  [912, 424, 925, 444, 2.5],
  [905, 424, 901, 441, 6.5],
  [899, 444, 895, 465, 3.5],
  [905, 445, 913, 456, 3.5],
  [913, 456, 914, 474, 3],
  [893, 467, 944, 493, 2.5],
];

/** Distance from a point to the surfer. Zero or less is inside. */
function surferDistance(px, py) {
  let nearest = Infinity;
  for (const [x1, y1, x2, y2, radius] of SURFER) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const t = clamp01(((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1));
    nearest = Math.min(nearest, Math.hypot(px - x1 - t * dx, py - y1 - t * dy) - radius);
  }
  return nearest;
}

// Outlines traced on the Mission Beach photo.
const COASTER = [
  [0, 0.78], [0.19, 0.46], [0.33, 0.25], [0.43, 0.13], [0.49, 0.15], [0.56, 0.34],
  [0.72, 0.4], [0.76, 0.44], [0.765, 0.64], [0.68, 0.73], [0, 0.96],
];
const CANOPY = [[0.8, 0.56], [0.918, 0.7], [0.918, 0.76], [0.684, 0.76], [0.684, 0.7]];
const CAROUSEL = [
  [0.7, 0.76], [0.905, 0.76], [0.905, 0.79], [0.953, 0.81], [0.956, 0.89], [0.89, 0.935],
  [0.72, 0.935], [0.65, 0.89], [0.652, 0.81], [0.7, 0.78],
];
const TRUNKS = [
  { left: 0.103, right: 0.115, top: 0.44, bottom: 0.885 },
  { left: 0.397, right: 0.414, top: 0.6, bottom: 0.99 },
  { left: 0.616, right: 0.634, top: 0.46, bottom: 1 },
];

/** Recipes. Each returns one ink value in 0..1 per photo pixel. */
const recipes = {
  /** Pale stone and lit spire. Belfry openings and clock hands stay dark. */
  campanile(photo) {
    const { width, height, rgb, lum } = photo;
    const rowColor = (y, from) => {
      const sum = [0, 0, 0];
      for (let x = from; x < from + 40; x += 1) {
        const p = rgb(x, y);
        for (let k = 0; k < 3; k += 1) sum[k] += p[k] / 40;
      }
      return sum;
    };
    const left = [];
    const right = [];
    for (let y = 0; y < height; y += 1) {
      left.push(rowColor(y, Math.round(width * 0.34)));
      right.push(rowColor(y, Math.round(width * 0.62)));
    }
    const sky = floodSky(photo, (x, y) => {
      const p = rgb(x, y);
      const t = x / width;
      return Math.hypot(...p.map((c, k) => c - (left[y][k] * (1 - t) + right[y][k] * t))) < 34;
    });
    const stone = (x, y) => (sky[y * width + x] ? 0 : 1);
    const light = localMean(photo, (x, y) => stone(x, y) * lum(x, y), 40);
    const area = localMean(photo, stone, 40);
    // Compare with the stone nearby, so the shaded face keeps its arches and clock.
    return (x, y) => {
      if (!stone(x, y)) return 0;
      const nearby = light(x, y) / area(x, y);
      return 0.12 + 0.88 * ramp(lum(x, y) / nearby, 0.5, 1.15);
    };
  },

  /** Solid bridge. Suspender cables are finer than a character, so they stay faint. */
  goldenGate({ width, height, lum }) {
    const dark = new Float32Array(width * height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) dark[y * width + x] = 1 - ramp(lum(x, y), 60, 200);
    }
    const solid = openHorizontal(dark, width, height, 3);
    const waterline = height * 0.84;
    return (x, y) => {
      if (y > waterline) return lum(x, y) < 70 ? 0.45 : 0.1 + 0.3 * ramp(lum(x, y), 170, 240);
      const index = y * width + x;
      // Thicken by a pixel each way, so the far cables survive being scaled down.
      let bold = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = Math.min(width - 1, Math.max(0, x + dx));
          bold = Math.max(bold, solid[Math.max(0, y + dy) * width + nx]);
        }
      }
      return Math.max(bold, dark[index] * 0.22);
    };
  },

  /** White foam over a dim wave face, against an empty sky. */
  mavericks(photo) {
    const { width, height, lum } = photo;
    const sky = floodSky(photo, (x, y) => lum(x, y) > 165 && lum(x, y) < 232);
    return (x, y) => {
      if (sky[y * width + x]) return 0;
      const value = lum(x, y);
      // The surfer is dark in the photo. Draw them bright, with a gap around them.
      const gap = surferDistance((x / width) * 1280, (y / height) * 720);
      if (gap <= 0) return 1;
      if (gap < 5) return 0;
      return value > 150 ? ramp(value, 120, 235) : 0.14 + 0.4 * ramp(value, 15, 120);
    };
  },

  /** Pale pier over a nearly empty sea, with the breaking wave below it. */
  huntington({ height, rgb, lum }) {
    return (x, y) => {
      const [r, , b] = rgb(x, y);
      const v = y / height;
      const value = lum(x, y);
      if (v > 0.86) return 0.08;
      if (v > 0.68 && value > 150) return 0.85 * ramp(value, 140, 230);
      const blue = b - r;
      if (v < 0.7 && blue < 28) return 0.5 + 0.5 * ramp(value, 40, 190);
      return v > 0.47 ? 0.07 : 0;
    };
  },

  /** Red track first, then palms and carousel. The white lattice is only a hint. */
  mission({ width, height, rgb, lum }) {
    return (x, y) => {
      const [r, g, b] = rgb(x, y);
      const u = x / width;
      const v = y / height;
      const value = lum(x, y);
      if (inside(CANOPY, u, v)) return b > r + 40 ? 0.12 : 0.2 + 0.8 * ramp(value, 90, 210);
      if (inside(CAROUSEL, u, v)) return 0.1 + 0.6 * ramp(value, 40, 190);
      if (TRUNKS.some((t) => u > t.left && u < t.right && v > t.top && v < t.bottom)) return 0.7;
      if (g > b + 30 && g > r - 6) return 0.5 + 0.5 * ramp(value, 60, 170);
      if (!inside(COASTER, u, v)) return 0;
      if (r > g + 30 && r > b + 20) return 1;
      return 0.2 * ramp(value, 90, 220);
    };
  },
};

async function readPhoto(source) {
  const { data, info } = await sharp(source, { failOn: 'none' })
    .rotate()
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const rgb = (x, y) => {
    const i = (y * width + x) * 3;
    return [data[i], data[i + 1], data[i + 2]];
  };
  return { width, height, rgb, lum: (x, y) => luminance(...rgb(x, y)) };
}

async function buildScene(scene) {
  const source = path.join(root, scene.source);
  if (!(await exists(source))) {
    throw new Error(`Missing ${scene.source} for scene "${scene.id}"`);
  }
  const recipe = recipes[scene.ink];
  if (!recipe) throw new Error(`Unknown ink recipe "${scene.ink}" for scene "${scene.id}"`);

  const photo = await readPhoto(source);
  const { width, height } = photo;
  const inkAt = recipe(photo);
  const ink = Buffer.alloc(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      ink[y * width + x] = Math.round(clamp01(inkAt(x, y)) * 255);
    }
  }

  const { crop } = scene;
  const left = Math.round(crop.left * width);
  const top = Math.round(crop.top * height);
  const region = {
    left,
    top,
    width: Math.min(width - left, Math.round(crop.width * width)),
    height: Math.min(height - top, Math.round(crop.height * height)),
  };

  const info = await sharp(ink, { raw: { width, height, channels: 1 } })
    .extract(region)
    .resize({ width: Math.min(MAX_WIDTH, region.width), withoutEnlargement: true })
    .toColourspace('b-w')
    .png({ compressionLevel: 9 })
    .toFile(path.join(outDir, `${scene.id}.png`));

  return { id: scene.id, width: info.width, height: info.height, bytes: info.size };
}

await mkdir(outDir, { recursive: true });

for (const scene of scenes) {
  const result = await buildScene(scene);
  console.log(
    `${result.id}: ${result.width}x${result.height}, ${(result.bytes / 1024).toFixed(1)} KB`,
  );
}
