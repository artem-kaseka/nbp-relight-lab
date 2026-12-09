#!/usr/bin/env node
/**
 * ESCAPEMENT — Production Asset & Map Builder
 *
 * Processes raw generated 16:9 workshop layers in work/ into unified 1920x1080
 * WebGL2-ready textures in assets/layers/ + work/composite_preview.png +
 * diagnostic previews in /tmp/nbp-diag/.
 *
 * Uses sharp & cleanRgbaLayer / inspectAlphaBounds from nano-banana-parallax's
 * installed toolchain (ZERO API calls, ZERO generate invocations).
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const SKILL_SCRIPTS = '/home/artem/.gemini/config/skills/nano-banana-parallax/scripts';
const require = createRequire(path.join(SKILL_SCRIPTS, 'package.json'));
const sharp = require('sharp');
const { cleanRgbaLayer, inspectAlphaBounds } = await import(
  path.join(SKILL_SCRIPTS, 'layer_pipeline.mjs')
);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WORK_DIR = path.join(ROOT, 'work');
const OUT_DIR = path.join(ROOT, 'assets', 'layers');
const DIAG_DIR = '/tmp/nbp-diag';

// Unified 1920x1080 across all 10 production textures (crisp 1080p/HiDPI, fast VRAM/60fps)
const W = 1920;
const H = 1080;

// ---------------------------------------------------------------------------
// Art-direction & map calibration parameters (visually verified against raw renders)
// ---------------------------------------------------------------------------
const CONFIG = {
  // Depth synthesis: preserve razor-sharp generated silhouettes with minimal JPEG de-block
  invertSceneDepth: false,
  sceneDepthPreSmoothSigma: 0.75,
  sceneDepthMicroRelief: 0.018,
  sceneDepthRange: [0.05, 0.95],

  // AI normal map fusion (OpenGL +X right, +Y up, +Z out) + macro depth X-sign correction
  aiNormalWeight: 0.84,
  aiNormalFlipY: false,

  // Foreground EDT dome pillow radii (at 1920x1080)
  midEdtRadius: 70,
  nearEdtRadius: 46,

  // Multi-scale normal gradient strengths
  sceneNormalStrength: { macro: 1.25, meso: 1.05, micro: 1.15 },
  midNormalStrength: { macro: 2.15, meso: 1.15, micro: 0.95 },
  nearNormalStrength: { macro: 2.35, meso: 1.10, micro: 0.90 },

  // Clean #00ff00 chroma-green keying + aggressive fringe despill (preserves thin wires & chain links)
  bleedRgb: [12, 16, 14],

  // Compositional micro-tucks (in normalized [0..1] units) so foregrounds frame cleanly
  // without colliding with glass bell jar, armillary globe, or each other:
  //   mid right cluster (x >= 0.42): tuck +3.8% right, +6.2% down (bleeds cleanly off right/bottom)
  midRightShift: { splitX: 0.42, dx: 0.038, dy: 0.062 },
  //   near right cluster (x >= 0.50): tuck +1.6% right (bleeds off right edge), -4.8% up (clears skeleton clock spire)
  nearRightShift: { splitX: 0.50, dx: 0.016, dy: -0.048 },

  // Exact perspective quads for the left leaded rain window glass openings (normalized [u, v])
  windowQuads: [
    // Upper sash glass opening (all 3 columns of panes)
    [
      [0.000, 0.016],
      [0.114, 0.122],
      [0.114, 0.422],
      [0.000, 0.400],
    ],
    // Lower sash glass opening (all 3 columns of panes)
    [
      [0.000, 0.424],
      [0.118, 0.445],
      [0.118, 0.742],
      [0.000, 0.806],
    ],
  ],

  // Glass cloche & apothecary jar zones (depth-gated so ONLY protruding jars get smooth glass roughness, never back brick!)
  glassRegions: [
    { cx: 0.596, cy: 0.745, rx: 0.032, ry: 0.088 }, // Workbench hero glass bell jar
    { cx: 0.545, cy: 0.466, rx: 0.050, ry: 0.056 }, // Upper middle shelf apothecary jars
    { cx: 0.545, cy: 0.598, rx: 0.050, ry: 0.054 }, // Lower middle shelf apothecary jars
    { cx: 0.796, cy: 0.468, rx: 0.038, ry: 0.052 }, // Right shelf apothecary jars
    { cx: 0.642, cy: 0.805, rx: 0.014, ry: 0.042 }, // Clear workbench oil bottle
  ],
};

// ---------------------------------------------------------------------------
// Utility helpers
// ---------------------------------------------------------------------------
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function findWorkFile(stem) {
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
    const p = path.join(WORK_DIR, stem + ext);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------------------
// Fast O(N) filtering: separable box blur & Gaussian blur
// ---------------------------------------------------------------------------
function boxBlur(src, w, h, r) {
  if (r <= 0) return Float32Array.from(src);
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const inv = 1 / (2 * r + 1);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = src[row] * (r + 1);
    for (let k = 1; k <= r; k++) sum += src[row + Math.min(w - 1, k)];
    tmp[row] = sum * inv;
    for (let x = 1; x < w; x++) {
      sum += src[row + Math.min(w - 1, x + r)] - src[row + Math.max(0, x - r - 1)];
      tmp[row + x] = sum * inv;
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = tmp[x] * (r + 1);
    for (let k = 1; k <= r; k++) sum += tmp[Math.min(h - 1, k) * w + x];
    out[x] = sum * inv;
    for (let y = 1; y < h; y++) {
      sum += tmp[Math.min(h - 1, y + r) * w + x] - tmp[Math.max(0, y - r - 1) * w + x];
      out[y * w + x] = sum * inv;
    }
  }
  return out;
}

function gaussianBlur(src, w, h, sigma) {
  if (sigma <= 0.15) return Float32Array.from(src);
  if (sigma > 10) {
    const r = Math.max(1, Math.round(Math.sqrt((12 * sigma * sigma) / 3 + 1) / 2 - 0.5));
    return boxBlur(boxBlur(boxBlur(src, w, h, r), w, h, r), w, h, r);
  }
  const rad = Math.max(1, Math.ceil(sigma * 3));
  const kernel = new Float32Array(2 * rad + 1);
  let ksum = 0;
  const inv2s2 = 1 / (2 * sigma * sigma);
  for (let i = -rad; i <= rad; i++) {
    const v = Math.exp(-i * i * inv2s2);
    kernel[i + rad] = v;
    ksum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= ksum;

  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -rad; k <= rad; k++) {
        const sx = x + k < 0 ? 0 : x + k >= w ? w - 1 : x + k;
        acc += src[row + sx] * kernel[k + rad];
      }
      tmp[row + x] = acc;
    }
  }

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -rad; k <= rad; k++) {
        const sy = y + k < 0 ? 0 : y + k >= h ? h - 1 : y + k;
        acc += tmp[sy * w + x] * kernel[k + rad];
      }
      out[row + x] = acc;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Exact O(N) 2D Euclidean Distance Transform (border-clamped for bled edges)
// ---------------------------------------------------------------------------
function edt1d(f, n, d, v, z) {
  const INF = 1e18;
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dx = q - v[k];
    d[q] = dx * dx + f[v[k]];
  }
}

function borderClampedEdt2d(binaryMask, w, h, pad = 120) {
  const pw = w + 2 * pad;
  const ph = h + 2 * pad;
  const INF = 1e12;
  const grid = new Float64Array(pw * ph);

  for (let py = 0; py < ph; py++) {
    const sy = clamp(py - pad, 0, h - 1);
    const dstRow = py * pw;
    const srcRow = sy * w;
    for (let px = 0; px < pw; px++) {
      const sx = clamp(px - pad, 0, w - 1);
      grid[dstRow + px] = binaryMask[srcRow + sx] ? INF : 0;
    }
  }

  const maxDim = Math.max(pw, ph);
  const f = new Float64Array(maxDim);
  const d = new Float64Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float64Array(maxDim + 1);

  for (let x = 0; x < pw; x++) {
    for (let y = 0; y < ph; y++) f[y] = grid[y * pw + x];
    edt1d(f, ph, d, v, z);
    for (let y = 0; y < ph; y++) grid[y * pw + x] = d[y];
  }
  for (let y = 0; y < ph; y++) {
    const row = y * pw;
    for (let x = 0; x < pw; x++) f[x] = grid[row + x];
    edt1d(f, pw, d, v, z);
    for (let x = 0; x < pw; x++) grid[row + x] = d[x];
  }

  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const srcRow = (y + pad) * pw + pad;
    const dstRow = y * w;
    for (let x = 0; x < w; x++) {
      out[dstRow + x] = Math.sqrt(Math.max(0, grid[srcRow + x]));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Studio-Grade Chroma-Green Keyer + Wire-Preserving Despill + Cluster Tuck
// ---------------------------------------------------------------------------
function dilateTransparentRgb(rgba, w, h, passes = 8) {
  const total = w * h;
  const valid = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (rgba[i * 4 + 3] > 28) valid[i] = 1;
  }

  const curRgb = new Uint8Array(total * 3);
  for (let i = 0; i < total; i++) {
    curRgb[i * 3] = rgba[i * 4];
    curRgb[i * 3 + 1] = rgba[i * 4 + 1];
    curRgb[i * 3 + 2] = rgba[i * 4 + 2];
  }

  const nextRgb = new Uint8Array(curRgb);
  const nextValid = new Uint8Array(valid);
  const dirs = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];

  for (let pass = 0; pass < passes; pass++) {
    let changed = 0;
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        if (valid[idx]) continue;
        let sr = 0, sg = 0, sb = 0, cnt = 0;
        for (let d = 0; d < 8; d++) {
          const nIdx = idx + dirs[d];
          if (valid[nIdx]) {
            const ni = nIdx * 3;
            sr += curRgb[ni];
            sg += curRgb[ni + 1];
            sb += curRgb[ni + 2];
            cnt++;
          }
        }
        if (cnt > 0) {
          const oi = idx * 3;
          nextRgb[oi] = Math.round(sr / cnt);
          nextRgb[oi + 1] = Math.round(sg / cnt);
          nextRgb[oi + 2] = Math.round(sb / cnt);
          nextValid[idx] = 1;
          changed++;
        }
      }
    }
    curRgb.set(nextRgb);
    valid.set(nextValid);
    if (changed === 0) break;
  }

  for (let i = 0; i < total; i++) {
    if (rgba[i * 4 + 3] === 0 && valid[i]) {
      rgba[i * 4] = curRgb[i * 3];
      rgba[i * 4 + 1] = curRgb[i * 3 + 1];
      rgba[i * 4 + 2] = curRgb[i * 3 + 2];
    }
  }
}

function shiftRightClusterRgba(buf, w, h, { splitX, dx, dy }) {
  const splitPx = Math.round(splitX * w);
  const shiftX = Math.round(dx * w);
  const shiftY = Math.round(dy * h);
  if (shiftX === 0 && shiftY === 0) return buf;

  const out = Buffer.from(buf);
  const [br, bg, bb] = CONFIG.bleedRgb;

  // Clear right side first
  for (let y = 0; y < h; y++) {
    for (let x = splitPx; x < w; x++) {
      const oi = (y * w + x) * 4;
      out[oi] = br;
      out[oi + 1] = bg;
      out[oi + 2] = bb;
      out[oi + 3] = 0;
    }
  }

  // Copy shifted pixels cleanly (bleeding naturally off right / bottom / top borders)
  for (let y = 0; y < h; y++) {
    const sy = y - shiftY;
    if (sy < 0 || sy >= h) continue;
    for (let x = splitPx; x < w; x++) {
      const sx = x - shiftX;
      if (sx < splitPx || sx >= w) continue;
      const si = (sy * w + sx) * 4;
      const oi = (y * w + x) * 4;
      out[oi] = buf[si];
      out[oi + 1] = buf[si + 1];
      out[oi + 2] = buf[si + 2];
      out[oi + 3] = buf[si + 3];
    }
  }
  return out;
}

async function prepareForegroundLayer(rawPath, outWebpPath, label, { rightShift = null } = {}) {
  const meta = await sharp(rawPath).metadata();
  const { data, info } = await sharp(rawPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width: w, height: h } = info;
  const total = w * h;
  const buf = Buffer.from(data);

  let transparentCount = 0;
  for (let i = 0; i < total; i++) {
    if (buf[i * 4 + 3] < 20) transparentCount++;
  }
  const hasNativeAlpha = transparentCount > total * 0.1;

  if (!hasNativeAlpha) {
    let greenPixels = 0;
    for (let i = 0; i < total; i += 7) {
      const r = buf[i * 4] / 255;
      const g = buf[i * 4 + 1] / 255;
      const b = buf[i * 4 + 2] / 255;
      if (g - Math.max(r, b) > 0.25 && g > 0.35) greenPixels++;
    }
    const greenFrac = greenPixels / Math.ceil(total / 7);
    console.log(
      `[${label}] Chroma-green source (${meta.format}, ${w}x${h}, green=${(greenFrac * 100).toFixed(1)}%)`
    );

    // Euclidean distance to pure #00ff00 screen green preserves 1.5-3px dark suspension wires & chain links
    // because anti-aliased dark wires have much lower G (~0.35-0.75) than pure screen green (~0.98)!
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      let r = buf[idx] / 255;
      let g = buf[idx + 1] / 255;
      let b = buf[idx + 2] / 255;

      const maxRB = Math.max(r, b);
      const gExcess = g - maxRB;

      // Distance from pure screen green (0, 0.99, 0)
      const dGreen = Math.hypot(r, Math.max(0, 0.99 - g), b);

      // Pure backdrop screen is BOTH close to (0,1,0) AND strongly green-excessive
      const distKey = 1.0 - smoothstep(0.14, 0.44, dGreen);
      const excessKey = smoothstep(0.14, 0.36, gExcess);
      const keyStrength = distKey * excessKey;

      // Also catch bright lime-green inner fringe around curves where g > 0.72 and gExcess > 0.38
      const limeKey = smoothstep(0.32, 0.56, gExcess) * smoothstep(0.62, 0.85, g);

      let a = 1.0 - Math.max(keyStrength, limeKey);
      a = smoothstep(0.05, 0.88, a);

      const aByte = Math.round(clamp(a, 0, 1) * 255);
      buf[idx + 3] = aByte;

      if (aByte === 0) {
        buf[idx] = CONFIG.bleedRgb[0];
        buf[idx + 1] = CONFIG.bleedRgb[1];
        buf[idx + 2] = CONFIG.bleedRgb[2];
        continue;
      }

      // Remove residual #00ff00 green bounce on semi-transparent fringe & anti-aliased thin wires
      if (a < 0.99) {
        const bgLeak = (1 - a) * 0.96;
        g = Math.max(0, (g - bgLeak) / Math.max(0.28, a));
      }

      // Aggressive studio green despill: tarnished brass, cast iron & dark oak ALWAYS satisfy G <= max(R, B)
      const gMaxWarm = Math.max(r * 0.95, b * 0.95);
      if (g > gMaxWarm) {
        const spill = g - gMaxWarm;
        g = gMaxWarm;
        // Tiny warm bronze recovery so thin wires stay rich dark bronze rather than dull gray
        r = Math.min(1, r + spill * 0.10);
      }

      buf[idx] = Math.round(clamp(r, 0, 1) * 255);
      buf[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
      buf[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
    }
  }

  await fsp.mkdir(DIAG_DIR, { recursive: true });
  const keyedPngPath = path.join(DIAG_DIR, `${label}_keyed.png`);
  await sharp(buf, { raw: { width: w, height: h, channels: 4 } }).png().toFile(keyedPngPath);

  // Canonical layer_pipeline.mjs cleanRgbaLayer at 1920x1080
  // minNeighbors=4, windowRadius=5 removes isolated compression dust while keeping 2px lyre wires intact!
  const tmpWebp = path.join(DIAG_DIR, `${label}_clean_pre_shift.webp`);
  await cleanRgbaLayer(keyedPngPath, tmpWebp, {
    bleedRgb: CONFIG.bleedRgb,
    flipX: false,
    minNeighbors: 4,
    windowRadius: 5,
    canvasSize: [W, H],
    quality: 92,
  });

  const cleaned = await sharp(tmpWebp).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let finalBuf = Buffer.from(cleaned.data);

  // Apply compositional right-cluster tuck if configured (keeps off-frame edges cleanly bled!)
  if (rightShift) {
    finalBuf = shiftRightClusterRgba(finalBuf, W, H, rightShift);
  }

  // Dilate nearest-opaque RGB into transparent pixels so WebGL2 bilinear edges have zero halo
  dilateTransparentRgb(finalBuf, W, H, 10);

  await fsp.mkdir(path.dirname(outWebpPath), { recursive: true });
  await sharp(finalBuf, { raw: { width: W, height: H, channels: 4 } })
    .webp({ quality: 90, effort: 5, alphaQuality: 100, exact: true })
    .toFile(outWebpPath);

  await inspectAlphaBounds(outWebpPath);
  return outWebpPath;
}

// ---------------------------------------------------------------------------
// Pixel-Exact Window Rain Mask (ALL 3 columns of glass panes, mullions = 0)
// ---------------------------------------------------------------------------
function buildWindowRainMask(rgb, rawDepth, aiNormalBytes, w, h) {
  const mask = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      if (u > 0.13 || v > 0.83) continue;
      const inQuad =
        pointInPoly(u, v, CONFIG.windowQuads[0]) ||
        pointInPoly(u, v, CONFIG.windowQuads[1]);
      if (!inQuad) continue;

      const idx = row + x;
      const d = rawDepth[idx];
      const i = idx * 3;
      const r = rgb[i] / 255;
      const g = rgb[i + 1] / 255;
      const b = rgb[i + 2] / 255;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;

      // Signal 1: Pitch-black recessed night sky panes in raw depth map (left 2 columns + upper right)
      const depthPane = 1.0 - smoothstep(0.14, 0.25, d);

      // Signal 2: Flat right-facing glass plane in AI normal across ALL 3 columns
      // (glass panes have nrm ~ [237, 92, 113] -> ax ~ +0.86, ay ~ -0.28, az ~ -0.10;
      //  wooden mullions & frames have front faces nrm ~ [128, 131, 243] -> ax ~ 0, az ~ +0.91!)
      let normalPane = 0;
      if (aiNormalBytes) {
        const ax = (aiNormalBytes[i] / 255) * 2 - 1;
        const ay = (aiNormalBytes[i + 1] / 255) * 2 - 1;
        const az = (aiNormalBytes[i + 2] / 255) * 2 - 1;
        const isRightFacingFlat =
          smoothstep(0.55, 0.72, ax) *
          (1.0 - smoothstep(0.36, 0.52, Math.abs(ay))) *
          (1.0 - smoothstep(0.12, 0.35, az));
        normalPane = isRightFacingFlat * (1.0 - smoothstep(0.54, 0.68, d));
      }

      mask[idx] = Math.max(depthPane, normalPane);
    }
  }

  // Tiny anti-aliased edge cleanup without bleeding onto wooden mullions
  const closed = gaussianBlur(mask, w, h, 0.75);
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    out[i] = smoothstep(0.38, 0.64, closed[i]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Scene Depth Map (1920x1080): Preserves razor-sharp generated silhouettes!
// ---------------------------------------------------------------------------
async function buildSceneDepth(rawDepthF, sceneLuma, windowMask, outPath) {
  const n = W * H;

  // Light pre-smooth kills JPEG 8x8 block artifacts while keeping every gear, spoke & jar razor-sharp!
  const smooth = gaussianBlur(rawDepthF, W, H, CONFIG.sceneDepthPreSmoothSigma);

  // Subtle high-frequency albedo micro-relief for brick mortar, oak grain & gear teeth (zero on glass panes)
  const lumaLow = gaussianBlur(sceneLuma, W, H, 2.6);
  const combined = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const hi = clamp(sceneLuma[i] - lumaLow[i], -0.20, 0.20);
    const paneDamp = 1.0 - windowMask[i] * 0.95;
    combined[i] = smooth[i] + hi * CONFIG.sceneDepthMicroRelief * paneDamp;
  }

  // Robust percentile normalization cleanly to [0.05 .. 0.95]
  const sample = [];
  for (let i = 0; i < n; i += 17) sample.push(combined[i]);
  sample.sort((a, b) => a - b);
  const pLo = sample[Math.floor(sample.length * 0.005)];
  const pHi = sample[Math.floor(sample.length * 0.995)];
  const span = Math.max(1e-4, pHi - pLo);
  const [outLo, outHi] = CONFIG.sceneDepthRange;

  const depthNorm = new Float32Array(n);
  const bytes = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    const t = clamp((combined[i] - pLo) / span, 0, 1);
    const d = outLo + t * (outHi - outLo);
    depthNorm[i] = d;
    bytes[i] = Math.round(d * 255);
  }

  await sharp(bytes, { raw: { width: W, height: H, channels: 1 } })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  console.log(`[scene-depth] Saved ${outPath} (sharp silhouette preservation, range [${outLo}, ${outHi}])`);
  return depthNorm;
}

// ---------------------------------------------------------------------------
// Foreground Convex Distance-Transform + Relief Depth Map (1920x1080)
// ---------------------------------------------------------------------------
async function buildForegroundDepth(albedoWebpPath, outPath, edtRadius, label) {
  const { data } = await sharp(albedoWebpPath)
    .resize(W, H, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const n = W * H;
  const alpha = new Float32Array(n);
  const luma = new Float32Array(n);
  const binMask = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    const idx = i * 4;
    const a = data[idx + 3] / 255;
    alpha[i] = a;
    binMask[i] = a > 0.20 ? 1 : 0;
    luma[i] = (0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2]) / 255;
  }

  const dist = borderClampedEdt2d(binMask, W, H, 128);

  const pillowRaw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!binMask[i]) continue;
    const dn = clamp(dist[i] / edtRadius, 0, 1);
    const inv = 1 - dn;
    pillowRaw[i] = Math.sqrt(Math.max(0, 1 - inv * inv));
  }

  const maskF = Float32Array.from(binMask);
  const pillowNum = gaussianBlur(pillowRaw, W, H, 2.2);
  const pillowDen = gaussianBlur(maskF, W, H, 2.2);

  const lumaMasked = new Float32Array(n);
  for (let i = 0; i < n; i++) lumaMasked[i] = luma[i] * maskF[i];
  const lumaSmoothNum = gaussianBlur(lumaMasked, W, H, 4.5);
  const lumaSmoothDen = gaussianBlur(maskF, W, H, 4.5);

  const depth = new Float32Array(n);
  const bytes = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    const aMask = smoothstep(0.03, 0.26, alpha[i]);
    if (aMask <= 0) continue;
    const p = pillowDen[i] > 1e-4 ? pillowNum[i] / pillowDen[i] : 0;
    const localMean = lumaSmoothDen[i] > 1e-4 ? lumaSmoothNum[i] / lumaSmoothDen[i] : luma[i];
    const rel = clamp((luma[i] - localMean) * 1.45 + 0.5, 0, 1);
    const hVal = clamp(0.18 + 0.76 * (0.74 * p + 0.26 * rel), 0.06, 0.96) * aMask;
    depth[i] = hVal;
    bytes[i] = Math.round(clamp(hVal, 0, 1) * 255);
  }

  await sharp(bytes, { raw: { width: W, height: H, channels: 1 } })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  console.log(`[${label}-depth] Saved ${outPath} (edtRadius=${edtRadius})`);
  return { depth, alpha, luma };
}

// ---------------------------------------------------------------------------
// Multi-Scale Tangent-Space Normal Map Synthesis (+ Macro X-Orientation Correction)
// Convention: OpenGL (+X right = Red, +Y up = Green, +Z toward viewer = Blue)
// ---------------------------------------------------------------------------
function sobelGrad(field, w, h, mask = null) {
  const gx = new Float32Array(w * h);
  const gy = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : w - 1;
      const c = field[y * w + x];

      const sample = (sx, sy) => {
        const idx = sy * w + sx;
        if (mask && mask[idx] < 0.15) return c;
        return field[idx];
      };

      const tl = sample(xm, ym), tc = sample(x, ym), tr = sample(xp, ym);
      const ml = sample(xm, y),                     mr = sample(xp, y);
      const bl = sample(xm, yp), bc = sample(x, yp), br = sample(xp, yp);

      gx[y * w + x] = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * 0.25;
      gy[y * w + x] = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * 0.25;
    }
  }
  return { gx, gy };
}

async function buildNormalMap({
  depth,
  luma,
  alpha = null,
  windowMask = null,
  aiNormalBytes = null,
  strength,
  outPath,
  label,
}) {
  const n = W * H;
  const dMacro = gaussianBlur(depth, W, H, 4.0);
  const dMeso = gaussianBlur(depth, W, H, 1.4);
  const lMicro = gaussianBlur(luma, W, H, 0.7);

  const gMacro = sobelGrad(dMacro, W, H, null);
  const gMeso = sobelGrad(dMeso, W, H, null);
  const gMicro = sobelGrad(lMicro, W, H, alpha);

  // Wide smoothed depth X gradient specifically for fixing inverted shelf/clock vertical side faces
  const dWide = gaussianBlur(depth, W, H, 10.0);
  const gWide = sobelGrad(dWide, W, H, null);

  const outRgb = Buffer.alloc(n * 3);
  const validMask = new Uint8Array(n);
  let flippedFaces = 0;

  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      const isOpaque = !alpha || alpha[i] > 0.12;
      if (!isOpaque) {
        outRgb[i * 3] = 128;
        outRgb[i * 3 + 1] = 128;
        outRgb[i * 3 + 2] = 255;
        continue;
      }
      validMask[i] = 1;

      const paneDamp = windowMask ? 1.0 - windowMask[i] * 0.92 : 1.0;
      const lumaDamp = smoothstep(0.03, 0.12, luma[i]);

      const sx =
        gMacro.gx[i] * strength.macro * 8.5 +
        gMeso.gx[i] * strength.meso * 4.8 +
        gMicro.gx[i] * strength.micro * 2.2 * paneDamp * lumaDamp;
      const sy =
        gMacro.gy[i] * strength.macro * 8.5 +
        gMeso.gy[i] * strength.meso * 4.8 +
        gMicro.gy[i] * strength.micro * 2.2 * paneDamp * lumaDamp;

      let nx = -sx;
      let ny = sy;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;

      if (aiNormalBytes && CONFIG.aiNormalWeight > 0) {
        let ax = (aiNormalBytes[i * 3] / 255) * 2 - 1;
        let ay = (aiNormalBytes[i * 3 + 1] / 255) * 2 - 1;
        let az = Math.max(0.08, (aiNormalBytes[i * 3 + 2] / 255) * 2 - 1);
        if (CONFIG.aiNormalFlipY) ay = -ay;
        const al = Math.hypot(ax, ay, az);
        ax /= al; ay /= al; az /= al;

        // Macro X-orientation correction on right-side shelves & right clock (u > 0.66):
        // Left-facing inner vertical boards & clock sides in z_scene_normal_raw leaned pink (+X)
        // when depth clearly increases going right (meaning outward normal faces LEFT, -X cyan!).
        const u = x / W;
        const v = y / H;
        if (u > 0.66 && v > 0.16 && v < 0.70 && ax > 0.36 && Math.abs(ay) < 0.38) {
          const depthSlopeX = 0.55 * gWide.gx[i] + 0.45 * gMacro.gx[i];
          if (depthSlopeX > 0.0005) {
            // Smoothly flip strong pink (+X) to cyan (-X) on left-facing shelf/clock boards
            const flipBlend = smoothstep(0.0005, 0.0032, depthSlopeX) * smoothstep(0.36, 0.58, ax);
            ax = ax * (1 - 2 * flipBlend);
            if (flipBlend > 0.5) flippedFaces++;
          }
        }

        const wAi = windowMask
          ? clamp(CONFIG.aiNormalWeight + 0.12 * windowMask[i], 0, 0.96)
          : CONFIG.aiNormalWeight;
        nx = nx * (1 - wAi) + ax * wAi;
        ny = ny * (1 - wAi) + ay * wAi;
        nz = nz * (1 - wAi) + az * wAi;
        const bl = Math.hypot(nx, ny, nz);
        nx /= bl; ny /= bl; nz /= bl;
      }

      nz = Math.max(aiNormalBytes ? 0.12 : 0.28, nz);
      const fl = Math.hypot(nx, ny, nz);
      nx /= fl; ny /= fl; nz /= fl;

      outRgb[i * 3] = Math.round(clamp(nx * 0.5 + 0.5, 0, 1) * 255);
      outRgb[i * 3 + 1] = Math.round(clamp(ny * 0.5 + 0.5, 0, 1) * 255);
      outRgb[i * 3 + 2] = Math.round(clamp(nz * 0.5 + 0.5, 0, 1) * 255);
    }
  }

  // Dilate valid normals 6px outward into transparent foreground borders for clean bilinear sampling
  if (alpha) {
    const tmp = Buffer.from(outRgb);
    const curV = Uint8Array.from(validMask);
    const nxtV = Uint8Array.from(validMask);
    const dirs = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
    for (let pass = 0; pass < 6; pass++) {
      for (let y = 1; y < H - 1; y++) {
        const row = y * W;
        for (let x = 1; x < W - 1; x++) {
          const idx = row + x;
          if (curV[idx]) continue;
          let sr = 0, sg = 0, sb = 0, cnt = 0;
          for (let d = 0; d < 8; d++) {
            const ni = idx + dirs[d];
            if (curV[ni]) {
              sr += outRgb[ni * 3];
              sg += outRgb[ni * 3 + 1];
              sb += outRgb[ni * 3 + 2];
              cnt++;
            }
          }
          if (cnt > 0) {
            tmp[idx * 3] = Math.round(sr / cnt);
            tmp[idx * 3 + 1] = Math.round(sg / cnt);
            tmp[idx * 3 + 2] = Math.round(sb / cnt);
            nxtV[idx] = 1;
          }
        }
      }
      outRgb.set(tmp);
      curV.set(nxtV);
    }
  }

  await sharp(outRgb, { raw: { width: W, height: H, channels: 3 } })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  const extra = flippedFaces ? ` (corrected ${flippedFaces} inverted shelf/clock -X pixels)` : '';
  console.log(`[${label}-normal] Saved ${outPath}${extra}`);
}

// ---------------------------------------------------------------------------
// Scene Material Packed Map (1920x1080 RGBA)
//   R = Ambient Occlusion (rich multi-scale depth concavity + mortar/gear crevices)
//   G = Roughness (depth-gated glass jars & oak bench silhouette, zero blob halos!)
//   B = Metallic / Specular hint (warm brass gears/globe/clocks + glistening glass)
//   A = Window Rain Mask (pixel-exact across all 3 columns of leaded glass panes)
// ---------------------------------------------------------------------------
async function buildSceneMaterial(sceneRgb, sceneLuma, sceneDepth, windowMask, outPath) {
  const n = W * H;

  const d6 = boxBlur(sceneDepth, W, H, 6);
  const d18 = boxBlur(sceneDepth, W, H, 18);
  const d48 = boxBlur(sceneDepth, W, H, 48);
  const dBackWall = boxBlur(sceneDepth, W, H, 72);
  const l5 = boxBlur(sceneLuma, W, H, 5);

  const aoArr = new Float32Array(n);
  const roughArr = new Float32Array(n);
  const metalArr = new Float32Array(n);

  for (let y = 0; y < H; y++) {
    const v = y / H;
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const i = row + x;

      // R: Rich multi-scale depth concavity + local crevice Ambient Occlusion
      const conc =
        0.42 * Math.max(0, d6[i] - sceneDepth[i]) +
        0.36 * Math.max(0, d18[i] - sceneDepth[i]) +
        0.22 * Math.max(0, d48[i] - sceneDepth[i]);
      const microCrevice = Math.max(0, l5[i] - sceneLuma[i]);
      let ao = clamp(1.0 - conc * 9.8 - microCrevice * 2.35, 0.22, 1.0);
      ao = ao * (1 - windowMask[i]) + 0.96 * windowMask[i];
      aoArr[i] = ao;

      // Material classification
      const r = sceneRgb[i * 3] / 255;
      const g = sceneRgb[i * 3 + 1] / 255;
      const b = sceneRgb[i * 3 + 2] / 255;
      const cMax = Math.max(r, g, b);
      const cMin = Math.min(r, g, b);
      const delta = cMax - cMin;
      const sat = cMax > 1e-4 ? delta / cMax : 0;

      let hue = 0;
      if (delta > 1e-4) {
        if (cMax === r) hue = 60 * (((g - b) / delta) % 6);
        else if (cMax === g) hue = 60 * ((b - r) / delta + 2);
        else hue = 60 * ((r - g) / delta + 4);
        if (hue < 0) hue += 360;
      }

      // Foreground object protrusion relative to nearby rear brick wall
      const protrusion = smoothstep(0.012, 0.055, sceneDepth[i] - dBackWall[i]);

      // Exact 3D silhouette of scarred oak workbench (driven by depth > 0.56, zero fake horizon line!)
      const benchMask = smoothstep(0.54, 0.66, sceneDepth[i]) * smoothstep(0.62, 0.74, v);

      // Warm antique brass (amber/gold hue 22..58 deg, gated off calm upper plaster/brick wall!)
      const hueBrass = smoothstep(18, 28, hue) * (1.0 - smoothstep(48, 64, hue));
      const brassLum = smoothstep(0.08, 0.22, cMax);
      const brassSat = smoothstep(0.18, 0.40, sat);
      // Allow brass on workbench, protruding shelf/globe objects, and clock dials (keep upper plaster matte!)
      const objectGate = Math.max(benchMask, protrusion, smoothstep(0.24, 0.34, v) * 0.35);
      const brass = clamp(hueBrass * brassLum * brassSat * (0.15 + 1.15 * objectGate), 0, 1);

      // Depth-gated glass jars & bell jar (NEVER bleeds onto brick wall behind jars!)
      let glassZone = 0;
      for (const gr of CONFIG.glassRegions) {
        const dx = (u - gr.cx) / gr.rx;
        const dy = (v - gr.cy) / gr.ry;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1.1) {
          glassZone = Math.max(glassZone, 1.0 - smoothstep(0.65, 1.08, d2));
        }
      }
      // Strictly gate glassZone to protruding jar silhouettes (or bright glass rim speculars)
      const jarGate = Math.max(protrusion, smoothstep(0.55, 0.68, sceneDepth[i]));
      const glassMask = glassZone * jarGate;

      // G: Roughness (matte brick ~0.88, waxed oak ~0.64, aged brass ~0.27, glass jars ~0.18, wet window ~0.11)
      let rough = 0.88;
      rough = rough * (1 - benchMask) + 0.63 * benchMask;
      rough = rough * (1 - brass) + 0.26 * brass;
      rough = rough * (1 - glassMask * 0.82) + 0.17 * (glassMask * 0.82);
      rough = rough * (1 - windowMask[i]) + 0.11 * windowMask[i];
      roughArr[i] = clamp(rough, 0.08, 0.96);

      // B: Metallic / Specular hint
      let metal = 0.05;
      metal = metal * (1 - benchMask) + 0.14 * benchMask;
      metal = Math.max(metal, brass * 0.92);
      metal = Math.max(metal, glassMask * smoothstep(0.06, 0.30, sceneLuma[i]) * 0.68);
      metal = Math.max(metal, windowMask[i] * 0.70);
      metalArr[i] = clamp(metal, 0.04, 0.96);
    }
  }

  const roughSmooth = gaussianBlur(roughArr, W, H, 1.0);
  const metalSmooth = gaussianBlur(metalArr, W, H, 1.0);

  const rgba = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    rgba[i * 4] = Math.round(clamp(aoArr[i], 0, 1) * 255);
    rgba[i * 4 + 1] = Math.round(clamp(roughSmooth[i], 0, 1) * 255);
    rgba[i * 4 + 2] = Math.round(clamp(metalSmooth[i], 0, 1) * 255);
    rgba[i * 4 + 3] = Math.round(clamp(windowMask[i], 0, 1) * 255);
  }

  await sharp(rgba, { raw: { width: W, height: H, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  console.log(`[scene-material] Saved ${outPath} (R=AO, G=Roughness, B=Metallic, A=WindowRainMask)`);
  return { aoArr, roughSmooth, metalSmooth };
}

// ---------------------------------------------------------------------------
// Diagnostic Visual Previews (/tmp/nbp-diag/ + work/composite_preview.png)
// ---------------------------------------------------------------------------
async function writeDiagnostics(sceneRgb, sceneDepth, windowMask, matChannels) {
  await fsp.mkdir(DIAG_DIR, { recursive: true });
  const n = W * H;

  // 1. Window mask overlay
  const winVis = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    const m = windowMask[i];
    winVis[i * 3] = Math.round(sceneRgb[i * 3] * (1 - 0.68 * m) + 20 * 0.68 * m);
    winVis[i * 3 + 1] = Math.round(sceneRgb[i * 3 + 1] * (1 - 0.68 * m) + 255 * 0.68 * m);
    winVis[i * 3 + 2] = Math.round(sceneRgb[i * 3 + 2] * (1 - 0.68 * m) + 220 * 0.68 * m);
  }
  await sharp(winVis, { raw: { width: W, height: H, channels: 3 } })
    .resize(1280, 720)
    .png()
    .toFile(path.join(DIAG_DIR, 'diag_window_mask.png'));

  // 2. Depth alignment overlay
  const depthVis = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    const d = sceneDepth[i];
    const dr = Math.round(clamp(d * 1.4, 0, 1) * 255);
    const dg = Math.round(clamp(Math.sin(d * Math.PI), 0, 1) * 220);
    const db = Math.round(clamp((1 - d) * 1.3, 0, 1) * 255);
    depthVis[i * 3] = Math.round(sceneRgb[i * 3] * 0.55 + dr * 0.45);
    depthVis[i * 3 + 1] = Math.round(sceneRgb[i * 3 + 1] * 0.55 + dg * 0.45);
    depthVis[i * 3 + 2] = Math.round(sceneRgb[i * 3 + 2] * 0.55 + db * 0.45);
  }
  await sharp(depthVis, { raw: { width: W, height: H, channels: 3 } })
    .resize(1280, 720)
    .png()
    .toFile(path.join(DIAG_DIR, 'diag_depth_overlay.png'));

  // 3. 2x2 Material channels quad (TL=AO, TR=Roughness, BL=Metallic, BR=WindowMask)
  const hw = 960, hh = 540;
  const quad = Buffer.alloc(hw * 2 * hh * 2 * 3);
  const writeQuad = (arr, ox, oy) => {
    for (let y = 0; y < hh; y++) {
      const sy = y * 2;
      for (let x = 0; x < hw; x++) {
        const sx = x * 2;
        const val = Math.round(clamp(arr[sy * W + sx], 0, 1) * 255);
        const oi = ((oy + y) * (hw * 2) + (ox + x)) * 3;
        quad[oi] = val;
        quad[oi + 1] = val;
        quad[oi + 2] = val;
      }
    }
  };
  writeQuad(matChannels.aoArr, 0, 0);
  writeQuad(matChannels.roughSmooth, hw, 0);
  writeQuad(matChannels.metalSmooth, 0, hh);
  writeQuad(windowMask, hw, hh);
  await sharp(quad, { raw: { width: hw * 2, height: hh * 2, channels: 3 } })
    .resize(1280, 720)
    .png()
    .toFile(path.join(DIAG_DIR, 'diag_material_quad.png'));

  // 4. Full 3-layer composite preview -> work/composite_preview.png AND /tmp/nbp-diag/
  const sceneBuf = await sharp(path.join(OUT_DIR, 'scene-albedo.webp')).png().toBuffer();
  const midBuf = await sharp(path.join(OUT_DIR, 'mid-albedo.webp')).png().toBuffer();
  const nearBuf = await sharp(path.join(OUT_DIR, 'near-albedo.webp')).png().toBuffer();

  const compFull = await sharp(sceneBuf)
    .composite([
      { input: midBuf, top: 0, left: 0 },
      { input: nearBuf, top: 0, left: 0 },
    ])
    .png()
    .toBuffer();

  await fsp.writeFile(path.join(WORK_DIR, 'composite_preview.png'), compFull);
  await sharp(compFull).resize(1280, 720).png().toFile(path.join(DIAG_DIR, 'diag_composite.png'));

  // Bright neutral ivory backdrop to verify zero green fringe + intact thin lyre wires & chains
  const haloFull = await sharp({
    create: { width: W, height: H, channels: 4, background: { r: 220, g: 215, b: 205, alpha: 1 } },
  })
    .composite([
      { input: midBuf, top: 0, left: 0 },
      { input: nearBuf, top: 0, left: 0 },
    ])
    .png()
    .toBuffer();
  await sharp(haloFull).resize(1280, 720).png().toFile(path.join(DIAG_DIR, 'diag_halo_check_light.png'));

  console.log(`[diag] Wrote work/composite_preview.png and diagnostic previews in ${DIAG_DIR}`);
}

// ---------------------------------------------------------------------------
// Main pipeline
// ---------------------------------------------------------------------------
async function main() {
  const t0 = Date.now();
  await fsp.mkdir(OUT_DIR, { recursive: true });
  await fsp.mkdir(DIAG_DIR, { recursive: true });

  const sceneRaw = findWorkFile('z_scene_raw');
  const sceneDepthRaw = findWorkFile('z_scene_depth_raw');
  const sceneNormalRaw = findWorkFile('z_scene_normal_raw');
  const midRaw = findWorkFile('z_mid_raw');
  const nearRaw = findWorkFile('z_near_raw');

  if (!sceneRaw || !sceneDepthRaw || !midRaw || !nearRaw) {
    throw new Error('Missing required raw files in work/ (need z_scene_raw, z_scene_depth_raw, z_mid_raw, z_near_raw)');
  }

  // 1. Export scene-albedo.webp (1920x1080 opaque WebP)
  const sceneAlbedoOut = path.join(OUT_DIR, 'scene-albedo.webp');
  await sharp(sceneRaw)
    .removeAlpha()
    .resize(W, H, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .webp({ quality: 90, effort: 5 })
    .toFile(sceneAlbedoOut);
  console.log(`[scene-albedo] Saved ${sceneAlbedoOut} (${W}x${H})`);

  // 2. Key + clean + tuck + dilate mid-albedo.webp & near-albedo.webp (1920x1080 RGBA WebP)
  const midAlbedoOut = path.join(OUT_DIR, 'mid-albedo.webp');
  const nearAlbedoOut = path.join(OUT_DIR, 'near-albedo.webp');
  await prepareForegroundLayer(midRaw, midAlbedoOut, 'mid', { rightShift: CONFIG.midRightShift });
  await prepareForegroundLayer(nearRaw, nearAlbedoOut, 'near', { rightShift: CONFIG.nearRightShift });

  // 3. Load 1920x1080 scene RGB, luma, raw depth, and raw AI normal
  const { data: sceneRgb } = await sharp(sceneAlbedoOut)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const sceneLuma = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    sceneLuma[i] =
      (0.2126 * sceneRgb[i * 3] + 0.7152 * sceneRgb[i * 3 + 1] + 0.0722 * sceneRgb[i * 3 + 2]) / 255;
  }

  const { data: rawDepthBytes } = await sharp(sceneDepthRaw)
    .resize(W, H, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rawDepthF = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    rawDepthF[i] = CONFIG.invertSceneDepth ? 1 - rawDepthBytes[i] / 255 : rawDepthBytes[i] / 255;
  }

  let aiNormalBytes = null;
  if (sceneNormalRaw) {
    const { data } = await sharp(sceneNormalRaw)
      .resize(W, H, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    aiNormalBytes = data;
  }

  // 4. Pixel-exact Window Rain Mask (all 3 columns of glass panes)
  const windowMask = buildWindowRainMask(sceneRgb, rawDepthF, aiNormalBytes, W, H);
  let winPix = 0;
  for (let i = 0; i < windowMask.length; i++) if (windowMask[i] > 0.5) winPix++;
  console.log(`[window-mask] Glass pane pixels=${winPix} (${((100 * winPix) / windowMask.length).toFixed(2)}% of frame)`);

  // 5. Razor-sharp Scene Depth Map (1920x1080)
  const sceneDepth = await buildSceneDepth(
    rawDepthF,
    sceneLuma,
    windowMask,
    path.join(OUT_DIR, 'scene-depth.png')
  );

  // 6. Foreground Depth Maps (1920x1080)
  const midData = await buildForegroundDepth(
    midAlbedoOut,
    path.join(OUT_DIR, 'mid-depth.png'),
    CONFIG.midEdtRadius,
    'mid'
  );
  const nearData = await buildForegroundDepth(
    nearAlbedoOut,
    path.join(OUT_DIR, 'near-depth.png'),
    CONFIG.nearEdtRadius,
    'near'
  );

  // 7. Tangent-Space Normal Maps (1920x1080, OpenGL +X right, +Y up, +Z out)
  await buildNormalMap({
    depth: sceneDepth,
    luma: sceneLuma,
    windowMask,
    aiNormalBytes,
    strength: CONFIG.sceneNormalStrength,
    outPath: path.join(OUT_DIR, 'scene-normal.png'),
    label: 'scene',
  });
  await buildNormalMap({
    depth: midData.depth,
    luma: midData.luma,
    alpha: midData.alpha,
    strength: CONFIG.midNormalStrength,
    outPath: path.join(OUT_DIR, 'mid-normal.png'),
    label: 'mid',
  });
  await buildNormalMap({
    depth: nearData.depth,
    luma: nearData.luma,
    alpha: nearData.alpha,
    strength: CONFIG.nearNormalStrength,
    outPath: path.join(OUT_DIR, 'near-normal.png'),
    label: 'near',
  });

  // 8. Scene Material Packed Map (1920x1080 RGBA)
  const matChannels = await buildSceneMaterial(
    sceneRgb,
    sceneLuma,
    sceneDepth,
    windowMask,
    path.join(OUT_DIR, 'scene-material.png')
  );

  // 9. Diagnostics & work/composite_preview.png
  await writeDiagnostics(sceneRgb, sceneDepth, windowMask, matChannels);

  console.log('\n--- Production Assets Summary (1920x1080) ---');
  const files = (await fsp.readdir(OUT_DIR)).sort();
  let totalBytes = 0;
  for (const f of files) {
    const st = await fsp.stat(path.join(OUT_DIR, f));
    totalBytes += st.size;
    console.log(`  ${f.padEnd(22)} ${(st.size / 1024).toFixed(1).padStart(8)} KB`);
  }
  console.log(`  TOTAL                  ${(totalBytes / (1024 * 1024)).toFixed(2).padStart(8)} MB`);
  console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(2)}s`);
}

main().catch((err) => {
  console.error('build_maps failed:', err);
  process.exit(1);
});
