/**
 * Prepares scenes for the renderer. No DOM access, so it can run in a worker.
 *
 * Scene images are ink maps: black is empty page, white is the densest, brightest
 * character. Each cell is sampled on a small sub-grid and matched to the glyph
 * whose own ink sits in the same places, so outlines stay sharp and flat areas
 * keep their tone.
 *
 * Everything here runs once per scene and grid size. The animation itself, which
 * mixes these grids with noise, lives in the shader in renderer.js.
 */

export const TOTAL_STEPS = 40;

/** Sub-samples per character cell, used for glyph shape matching. */
export const SUB_X = 2;
export const SUB_Y = 3;
const SUB = SUB_X * SUB_Y;

/** Printable ASCII. Index 0 is the space, which is never drawn. */
export const GLYPHS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');

/** Glyph indices from light to dense, used while the picture is still noisy. */
export const RAMP = Array.from(' .:-=+*#%@', (char) => GLYPHS.indexOf(char));

function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ (seed | 0);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Average the red channel over a source rectangle. Outside the image is empty. */
function areaAverage(pixels, width, height, x0, y0, x1, y1) {
  const left = Math.floor(x0);
  const top = Math.floor(y0);
  const right = Math.max(left + 1, Math.ceil(x1));
  const bottom = Math.max(top + 1, Math.ceil(y1));
  let sum = 0;
  let weight = 0;
  for (let y = top; y < bottom; y += 1) {
    const wy = Math.min(y + 1, y1) - Math.max(y, y0);
    if (wy <= 0) continue;
    for (let x = left; x < right; x += 1) {
      const wx = Math.min(x + 1, x1) - Math.max(x, x0);
      if (wx <= 0) continue;
      const w = wx * wy;
      weight += w;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      sum += pixels[(y * width + x) * 4] * w;
    }
  }
  return weight > 0 ? sum / weight / 255 : 0;
}

/**
 * Fit an ink map inside the grid without cropping or stretching it.
 *
 * `cellAspect` is cell width over cell height. `fade` gives the fraction of the
 * picture that dissolves at each side where the subject runs out of frame.
 * Returns `sub` (SUB values per cell) and `lum` (one value per cell).
 */
function sampleInk(pixels, width, height, cols, rows, cellAspect, fade = {}) {
  const imageAspect = width / height;
  const gridAspect = (cols * cellAspect) / rows;
  let drawW = cols;
  let drawH = rows;
  if (imageAspect > gridAspect) drawH = (cols * cellAspect) / imageAspect;
  else drawW = (rows * imageAspect) / cellAspect;
  const originX = (cols - drawW) / 2;
  const originY = (rows - drawH) / 2;

  const sub = new Float32Array(cols * rows * SUB);
  const lum = new Float32Array(cols * rows);
  const toX = width / drawW;
  const toY = height / drawH;

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const u = (col + 0.5 - originX) / drawW;
      const v = (row + 0.5 - originY) / drawH;
      if (u < -0.02 || u > 1.02 || v < -0.05 || v > 1.05) continue;

      let keep = 1;
      if (fade.left) keep = Math.min(keep, u / fade.left);
      if (fade.right) keep = Math.min(keep, (1 - u) / fade.right);
      if (fade.bottom) keep = Math.min(keep, (1 - v) / fade.bottom);
      // Drop whole characters toward the border, so it dissolves into the page.
      if (keep < 1 && hash2(col, row, 91) > keep) continue;

      const index = row * cols + col;
      let sum = 0;
      for (let sy = 0; sy < SUB_Y; sy += 1) {
        for (let sx = 0; sx < SUB_X; sx += 1) {
          const value = areaAverage(
            pixels,
            width,
            height,
            (col + sx / SUB_X - originX) * toX,
            (row + sy / SUB_Y - originY) * toY,
            (col + (sx + 1) / SUB_X - originX) * toX,
            (row + (sy + 1) / SUB_Y - originY) * toY,
          );
          sub[index * SUB + sy * SUB_X + sx] = value;
          sum += value;
        }
      }
      lum[index] = sum / SUB;
    }
  }

  return { sub, lum };
}

/**
 * Pick the closest glyph for every cell. `shapes` holds SUB coverage values per
 * glyph, scaled so the densest region of any glyph is 1.
 */
function matchGlyphs(sub, lum, shapes) {
  const glyphs = new Uint8Array(lum.length);
  const count = shapes.length / SUB;
  const target = new Float32Array(SUB);

  for (let index = 0; index < lum.length; index += 1) {
    if (lum[index] < 0.025) continue;

    // Exaggerate contrast inside the cell so edges choose directional glyphs.
    let peak = 0.001;
    for (let k = 0; k < SUB; k += 1) peak = Math.max(peak, sub[index * SUB + k]);
    for (let k = 0; k < SUB; k += 1) {
      target[k] = peak * (sub[index * SUB + k] / peak) ** 1.6;
    }

    let best = 0;
    let bestDistance = Infinity;
    for (let glyph = 1; glyph < count; glyph += 1) {
      let distance = 0;
      for (let k = 0; k < SUB; k += 1) {
        const delta = shapes[glyph * SUB + k] - target[k];
        distance += delta * delta;
      }
      if (distance < bestDistance) {
        bestDistance = distance;
        best = glyph;
      }
    }
    glyphs[index] = best;
  }

  return glyphs;
}

function boxBlur(src, cols, rows, r) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      let sum = 0;
      let count = 0;
      for (let dx = -r; dx <= r; dx += 1) {
        sum += src[row * cols + clamp(col + dx, 0, cols - 1)];
        count += 1;
      }
      tmp[row * cols + col] = sum / count;
    }
  }

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      let sum = 0;
      let count = 0;
      for (let dy = -r; dy <= r; dy += 1) {
        sum += tmp[clamp(row + dy, 0, rows - 1) * cols + col];
        count += 1;
      }
      out[row * cols + col] = sum / count;
    }
  }

  return out;
}

/**
 * Soft elliptical falloff for the noise only. The picture is never masked by it,
 * so subjects keep their full outline.
 */
function buildMask(cols, rows, seed) {
  const mask = new Float32Array(cols * rows);
  const cx = (cols - 1) / 2;
  const cy = (rows - 1) / 2;

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const nx = (col - cx) / (cols * 0.5);
      const ny = (row - cy) / (rows * 0.5);
      const dist = Math.hypot(nx * 0.92, ny * 1.05);
      const wobble =
        (hash2(col, row, seed) - 0.5) * 0.16
        + (hash2(col >> 2, row >> 2, seed + 19) - 0.5) * 0.1;
      const edge = 0.84 + wobble;
      mask[row * cols + col] = 1 - smoothstep(edge - 0.36, edge, dist);
    }
  }

  return mask;
}

/** Blur radii, in cells, packed into the channels of the `blur` grid. */
export const BLUR_RADII = [1, 2, 4, 8];

/**
 * Pack a scene into two RGBA byte grids, ready to upload as textures.
 *
 *   cells  brightness, final glyph index, noise falloff, unused
 *   blur   brightness blurred by each of BLUR_RADII
 */
export function prepareScene({ pixels, width, height, fade }, { cols, rows, cellAspect }, shapes) {
  const { sub, lum } = sampleInk(pixels, width, height, cols, rows, cellAspect, fade);
  const target = matchGlyphs(sub, lum, shapes);
  const mask = buildMask(cols, rows, 7);
  const cells = new Uint8Array(cols * rows * 4);
  const blur = new Uint8Array(cols * rows * 4);

  for (let i = 0; i < lum.length; i += 1) {
    cells[i * 4] = Math.round(lum[i] * 255);
    cells[i * 4 + 1] = target[i];
    cells[i * 4 + 2] = Math.round(mask[i] * 255);
  }
  BLUR_RADII.forEach((radius, channel) => {
    const blurred = boxBlur(lum, cols, rows, radius);
    for (let i = 0; i < blurred.length; i += 1) {
      blur[i * 4 + channel] = Math.round(blurred[i] * 255);
    }
  });

  return { cells, blur };
}
