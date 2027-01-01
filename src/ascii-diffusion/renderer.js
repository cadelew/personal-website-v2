import { GLYPHS, RAMP, SUB_X, SUB_Y } from './sampler.js';

const FONT_FAMILY = '"JetBrains Mono", ui-monospace, monospace';
export const FONT = `500 16px ${FONT_FAMILY}`;

/** Narrow screens get smaller characters, so a scene keeps enough of them. */
function cellFor(width) {
  return width < 700
    ? { width: 3.5, height: 6, font: 6 }
    : { width: 4, height: 6.5, font: 7 };
}

/**
 * Work out the character grid for a canvas of this CSS size.
 * Cells are whole device pixels, so glyphs are copied without resampling.
 */
export function measureLayout(cssWidth, cssHeight) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cell = cellFor(cssWidth);
  const width = Math.max(1, Math.floor(cssWidth * dpr));
  const height = Math.max(1, Math.floor(cssHeight * dpr));
  const cellW = Math.ceil(cell.width * dpr);
  const cellH = Math.ceil(cell.height * dpr);
  return {
    width,
    height,
    cellW,
    cellH,
    fontPx: cell.font * dpr,
    cols: Math.max(8, Math.floor(width / cellW)),
    rows: Math.max(6, Math.floor(height / cellH)),
    cellAspect: cellW / cellH,
  };
}

function inkColor() {
  const light = document.documentElement.getAttribute('data-theme') === 'light';
  return light ? [12, 14, 12] : [240, 240, 236];
}

function setupText(context, fontPx) {
  context.font = `500 ${fontPx}px ${FONT_FAMILY}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
}

function paintGlyph(context, glyph, x, width, height) {
  context.fillText(glyph, x + width / 2, height * 0.54);
}

/** All glyphs side by side. Only the alpha channel matters to WebGL. */
function createAtlas({ cellW, cellH, fontPx }, color) {
  const sheet = document.createElement('canvas');
  sheet.width = cellW * GLYPHS.length;
  sheet.height = cellH;
  const context = sheet.getContext('2d');
  setupText(context, fontPx);
  context.fillStyle = color;
  for (let index = 0; index < GLYPHS.length; index += 1) {
    paintGlyph(context, GLYPHS[index], index * cellW, cellW, cellH);
  }
  return sheet;
}

const shapeCache = new Map();

/** Where each glyph puts its ink, as SUB_X by SUB_Y coverage values. */
export function glyphShapes({ cellW, cellH, fontPx }) {
  const key = `${cellW}:${cellH}:${fontPx}`;
  if (shapeCache.has(key)) return shapeCache.get(key);

  // Draw every glyph on one strip, so the pixels are read back only once.
  const scale = 6;
  const width = cellW * scale;
  const height = cellH * scale;
  const strip = document.createElement('canvas');
  strip.width = width * GLYPHS.length;
  strip.height = height;
  const context = strip.getContext('2d', { willReadFrequently: true });
  setupText(context, fontPx * scale);
  for (let index = 0; index < GLYPHS.length; index += 1) {
    context.save();
    context.beginPath();
    context.rect(index * width, 0, width, height);
    context.clip();
    paintGlyph(context, GLYPHS[index], index * width, width, height);
    context.restore();
  }

  const { data } = context.getImageData(0, 0, strip.width, height);
  const shapes = new Float32Array(GLYPHS.length * SUB_X * SUB_Y);
  for (let y = 0; y < height; y += 1) {
    const sy = Math.floor((y / height) * SUB_Y);
    for (let x = 0; x < strip.width; x += 1) {
      const glyph = Math.floor(x / width);
      const sx = Math.floor(((x % width) / width) * SUB_X);
      shapes[(glyph * SUB_Y + sy) * SUB_X + sx] += data[(y * strip.width + x) * 4 + 3];
    }
  }
  let peak = 0.001;
  for (const value of shapes) peak = Math.max(peak, value);
  for (let i = 0; i < shapes.length; i += 1) shapes[i] /= peak;
  shapeCache.set(key, shapes);
  return shapes;
}

const VERTEX = `#version 300 es
void main() {
  // One triangle that covers the canvas.
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D uCells;
uniform sampler2D uBlur;
uniform sampler2D uAtlas;
uniform ivec2 uGrid;
uniform ivec2 uCell;
uniform ivec2 uOrigin;
uniform int uHeight;
uniform int uRamp[${RAMP.length}];
uniform vec3 uInk;
uniform float uLevel;
uniform float uClock;
uniform uint uSeed;
out vec4 color;

float hash(ivec2 cell, uint seed) {
  uint h = uint(cell.x) * 374761393u ^ uint(cell.y) * 668265263u ^ seed;
  h = (h ^ (h >> 13)) * 1274126177u;
  return float(h ^ (h >> 16)) / 4294967296.0;
}

// Every cell drifts between random values on its own offset, so the noise
// shimmers continuously instead of jumping all at once.
float drift(ivec2 cell) {
  float time = uClock + hash(cell, 77u);
  uint tick = uint(floor(time));
  return mix(hash(cell, tick * 17u + 1u), hash(cell, tick * 17u + 18u), smoothstep(0.0, 1.0, fract(time)));
}

float blurred(float sharp, vec4 blur, float radius) {
  if (radius < 1.0) return mix(sharp, blur.r, radius);
  if (radius < 2.0) return mix(blur.r, blur.g, radius - 1.0);
  if (radius < 4.0) return mix(blur.g, blur.b, (radius - 2.0) / 2.0);
  return mix(blur.b, blur.a, min(1.0, (radius - 4.0) / 4.0));
}

void main() {
  color = vec4(0.0);
  ivec2 pixel = ivec2(int(gl_FragCoord.x), uHeight - 1 - int(gl_FragCoord.y)) - uOrigin;
  if (pixel.x < 0 || pixel.y < 0) return;
  ivec2 cell = pixel / uCell;
  if (cell.x >= uGrid.x || cell.y >= uGrid.y) return;

  vec4 data = texelFetch(uCells, cell, 0);
  int glyph;
  float shade;

  // Cells settle on their final character one by one through the second half.
  if (uLevel >= 1.0 || hash(cell, uSeed) < smoothstep(0.5, 1.0, uLevel)) {
    glyph = int(data.g * 255.0 + 0.5);
    shade = data.r;
  } else {
    float angle = uLevel * 1.5707963;
    float remain = 1.0 - uLevel;
    float image = blurred(data.r, texelFetch(uBlur, cell, 0), remain * remain * 7.5);
    shade = min(1.0, sin(angle) * image + cos(angle) * drift(cell) * data.b * 0.8);
    if (shade < 0.06) return;
    glyph = uRamp[int(shade * ${(RAMP.length - 1).toFixed(1)} + 0.5)];
  }
  if (glyph == 0) return;

  ivec2 inside = pixel - cell * uCell;
  float coverage = texelFetch(uAtlas, ivec2(glyph * uCell.x + inside.x, inside.y), 0).a;
  // A wide brightness range is what separates subject from background.
  float alpha = coverage * (0.22 + 0.78 * shade);
  color = vec4(uInk * alpha, alpha);
}`;

const UNIFORMS = [
  'uCells', 'uBlur', 'uAtlas', 'uGrid', 'uCell', 'uOrigin', 'uHeight', 'uRamp',
  'uInk', 'uLevel', 'uClock', 'uSeed',
];

function createProgram(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`Banner shader failed: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

function createTexture(gl, unit) {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

/**
 * Draws every character in one GPU call. The per-frame cost on the main thread is
 * three uniforms, whatever the size of the grid.
 */
function createGpuRenderer(canvas, gl, onRestore) {
  let program;
  let textures;
  let at;
  let layout = null;
  let scene = null;

  function init() {
    program = createProgram(gl);
    at = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]));
    textures = [0, 1, 2].map((unit) => createTexture(gl, unit));
    gl.useProgram(program);
    gl.uniform1i(at.uCells, 0);
    gl.uniform1i(at.uBlur, 1);
    gl.uniform1i(at.uAtlas, 2);
    gl.uniform1iv(at.uRamp, RAMP);
    setTheme();
  }

  function setTheme() {
    gl.uniform3fv(at.uInk, inkColor().map((channel) => channel / 255));
  }

  function setLayout(next) {
    layout = next;
    const { width, height, cols, rows, cellW, cellH } = layout;
    canvas.width = width;
    canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.uniform2i(at.uGrid, cols, rows);
    gl.uniform2i(at.uCell, cellW, cellH);
    gl.uniform2i(
      at.uOrigin,
      Math.floor((width - cols * cellW) / 2),
      Math.floor((height - rows * cellH) / 2),
    );
    gl.uniform1i(at.uHeight, height);
    gl.activeTexture(gl.TEXTURE2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, createAtlas(layout, '#fff'));
  }

  function setScene(next) {
    scene = next;
    [scene.cells, scene.blur].forEach((bytes, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.texImage2D(
        gl.TEXTURE_2D, 0, gl.RGBA, layout.cols, layout.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes,
      );
    });
  }

  function draw(level, clock, seed) {
    gl.uniform1f(at.uLevel, level);
    gl.uniform1f(at.uClock, clock);
    gl.uniform1ui(at.uSeed, seed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function onLost(event) {
    event.preventDefault();
  }

  function onRestored() {
    init();
    if (layout) setLayout(layout);
    if (scene) setScene(scene);
    onRestore();
  }

  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  init();

  return {
    animated: true,
    setLayout,
    setScene,
    setTheme,
    draw,
    dispose() {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      textures.forEach((texture) => gl.deleteTexture(texture));
      gl.deleteProgram(program);
    },
  };
}

/** Finished pictures only, for browsers without a usable GPU. */
function createStillRenderer(canvas) {
  const context = canvas.getContext('2d');
  let layout = null;
  let scene = null;
  let atlas = null;

  return {
    animated: false,
    setLayout(next) {
      layout = next;
      canvas.width = layout.width;
      canvas.height = layout.height;
      atlas = null;
    },
    setScene(next) {
      scene = next;
    },
    setTheme() {
      atlas = null;
    },
    draw() {
      if (!layout || !scene) return;
      const { width, height, cols, rows, cellW, cellH } = layout;
      atlas ??= createAtlas(layout, `rgb(${inkColor().join(',')})`);
      const originX = Math.floor((width - cols * cellW) / 2);
      const originY = Math.floor((height - rows * cellH) / 2);
      context.clearRect(0, 0, width, height);
      for (let i = 0; i < cols * rows; i += 1) {
        const glyph = scene.cells[i * 4 + 1];
        if (!glyph) continue;
        context.globalAlpha = 0.22 + 0.78 * (scene.cells[i * 4] / 255);
        context.drawImage(
          atlas, glyph * cellW, 0, cellW, cellH,
          originX + (i % cols) * cellW, originY + Math.floor(i / cols) * cellH, cellW, cellH,
        );
      }
      context.globalAlpha = 1;
    },
    dispose() {},
  };
}

export function createRenderer(canvas, onRestore) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
    // Software WebGL would be slower than a still picture.
    failIfMajorPerformanceCaveat: true,
  });
  return gl ? createGpuRenderer(canvas, gl, onRestore) : createStillRenderer(canvas);
}
