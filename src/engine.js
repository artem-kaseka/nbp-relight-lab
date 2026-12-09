/**
 * WebGL2 2.5D Relighting Engine for ESCAPEMENT.
 * Handles context creation, adaptive DPR scaling (0.65..1.5 interactive; locked 1.0x capture/screenshot),
 * texture loading with procedural fallback, cover-fit coordinate transforms, and synchronous frame rendering.
 */

import { VERTEX_SHADER_SRC, FRAGMENT_SHADER_SRC } from './shaders.js';
import { buildProceduralAssets } from './procedural.js';

const MODE_INDEX = {
  spot: 0,
  point: 1,
  neon: 2,
  lightning: 3,
};

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(info);
  }
  return shader;
}

function createProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || 'Unknown program link error';
    gl.deleteProgram(prog);
    throw new Error(info);
  }
  return prog;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (img.naturalWidth > 0) resolve(img);
      else reject(new Error(`Empty image: ${url}`));
    };
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

function createTextureFromSource(gl, source, { isLinearData = false } = {}) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (isLinearData) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  } else {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }
  return tex;
}

export class RelightEngine {
  constructor(canvas, manifest, { lockedDpr = false } = {}) {
    this.canvas = canvas;
    this.manifest = manifest;
    this.lockedDpr = lockedDpr;
    this.gl = null;
    this.program = null;
    this.vao = null;
    this.uniforms = {};
    this.textures = {};
    this.usingProcedural = Boolean(manifest.procedural);

    // Adaptive resolution scaling state (smoothly adjusted between 0.65 and 1.5)
    this.dpr = lockedDpr ? 1.0 : Math.min(window.devicePixelRatio || 1.0, 1.35);
    this.minDpr = 0.65;
    this.maxDpr = Math.min(Math.max(window.devicePixelRatio || 1.0, 1.0), 1.5);
    this.frameTimeEma = 16.6;
    this.frameCounter = 0;

    this.width = 0;
    this.height = 0;
  }

  initContext() {
    const opts = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: this.lockedDpr,
      powerPreference: 'high-performance',
    };
    const gl = this.canvas.getContext('webgl2', opts);
    if (!gl) {
      return false;
    }
    this.gl = gl;
    this.program = createProgram(gl, VERTEX_SHADER_SRC, FRAGMENT_SHADER_SRC);
    this.vao = gl.createVertexArray();

    const names = [
      'uSceneAlbedo', 'uSceneDepth', 'uSceneNormal', 'uSceneMaterial',
      'uMidAlbedo', 'uMidDepth', 'uMidNormal',
      'uNearAlbedo', 'uNearDepth', 'uNearNormal',
      'uResolution', 'uImageAspect',
      'uSceneZRange', 'uMidZRange', 'uNearZRange',
      'uDepthScale', 'uNormalStrength', 'uNormalYSign', 'uShadowStrength', 'uAmbientLift',
      'uParallaxStrength', 'uParallaxOffset',
      'uLightUv', 'uLightZ', 'uKelvin', 'uIntensity', 'uLightMode', 'uSpotPointBlend',
      'uWindowUv', 'uTime', 'uReducedMotion',
    ];
    for (const name of names) {
      this.uniforms[name] = gl.getUniformLocation(this.program, name);
    }

    this.resize(true);
    return true;
  }

  async loadTextures() {
    const gl = this.gl;
    if (!gl) return;

    let sources = null;
    if (!this.manifest.procedural) {
      try {
        const L = this.manifest.layers;
        const [
          sceneAlbedo, sceneDepth, sceneNormal, sceneMaterial,
          midAlbedo, midDepth, midNormal,
          nearAlbedo, nearDepth, nearNormal,
        ] = await Promise.all([
          loadImage(L.scene.albedo),
          loadImage(L.scene.depth),
          loadImage(L.scene.normal),
          loadImage(L.scene.material),
          loadImage(L.mid.albedo),
          loadImage(L.mid.depth),
          loadImage(L.mid.normal),
          loadImage(L.near.albedo),
          loadImage(L.near.depth),
          loadImage(L.near.normal),
        ]);
        sources = {
          scene: { albedo: sceneAlbedo, depth: sceneDepth, normal: sceneNormal, material: sceneMaterial },
          mid: { albedo: midAlbedo, depth: midDepth, normal: midNormal },
          near: { albedo: nearAlbedo, depth: nearDepth, normal: nearNormal },
        };
        this.usingProcedural = false;
      } catch {
        sources = buildProceduralAssets();
        this.usingProcedural = true;
      }
    } else {
      sources = buildProceduralAssets();
      this.usingProcedural = true;
    }

    this.textures = {
      sceneAlbedo: createTextureFromSource(gl, sources.scene.albedo, { isLinearData: false }),
      sceneDepth: createTextureFromSource(gl, sources.scene.depth, { isLinearData: true }),
      sceneNormal: createTextureFromSource(gl, sources.scene.normal, { isLinearData: true }),
      sceneMaterial: createTextureFromSource(gl, sources.scene.material, { isLinearData: true }),
      midAlbedo: createTextureFromSource(gl, sources.mid.albedo, { isLinearData: false }),
      midDepth: createTextureFromSource(gl, sources.mid.depth, { isLinearData: true }),
      midNormal: createTextureFromSource(gl, sources.mid.normal, { isLinearData: true }),
      nearAlbedo: createTextureFromSource(gl, sources.near.albedo, { isLinearData: false }),
      nearDepth: createTextureFromSource(gl, sources.near.depth, { isLinearData: true }),
      nearNormal: createTextureFromSource(gl, sources.near.normal, { isLinearData: true }),
    };

    // Bind texture units once to matching sampler uniforms
    gl.useProgram(this.program);
    const unitOrder = [
      ['uSceneAlbedo', this.textures.sceneAlbedo],
      ['uSceneDepth', this.textures.sceneDepth],
      ['uSceneNormal', this.textures.sceneNormal],
      ['uSceneMaterial', this.textures.sceneMaterial],
      ['uMidAlbedo', this.textures.midAlbedo],
      ['uMidDepth', this.textures.midDepth],
      ['uMidNormal', this.textures.midNormal],
      ['uNearAlbedo', this.textures.nearAlbedo],
      ['uNearDepth', this.textures.nearDepth],
      ['uNearNormal', this.textures.nearNormal],
    ];
    for (let i = 0; i < unitOrder.length; i++) {
      const [uName, tex] = unitOrder[i];
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(this.uniforms[uName], i);
    }
  }

  resize(force = false) {
    if (!this.gl) return;
    const cssW = Math.max(1, Math.round(window.innerWidth));
    const cssH = Math.max(1, Math.round(window.innerHeight));
    const scale = this.lockedDpr ? 1.0 : this.dpr;
    const targetW = Math.max(1, Math.round(cssW * scale));
    const targetH = Math.max(1, Math.round(cssH * scale));

    if (force || targetW !== this.width || targetH !== this.height) {
      this.width = targetW;
      this.height = targetH;
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.gl.viewport(0, 0, targetW, targetH);
    }
  }

  /**
   * Adaptive resolution controller: monitors smoothed frame time and scales DPR
   * gently between 0.65 and 1.5 to keep interactive frame rates near 60 fps.
   * Disabled completely when lockedDpr is true (?capture=1 or ?screenshot=1).
   */
  recordFrameTime(frameMs) {
    if (this.lockedDpr || !Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 250) return;
    this.frameTimeEma = this.frameTimeEma * 0.88 + frameMs * 0.12;
    this.frameCounter++;
    if (this.frameCounter < 24) return;
    this.frameCounter = 0;

    let nextDpr = this.dpr;
    if (this.frameTimeEma > 22.5 && this.dpr > this.minDpr) {
      nextDpr = Math.max(this.minDpr, this.dpr - 0.08);
    } else if (this.frameTimeEma < 13.5 && this.dpr < this.maxDpr) {
      nextDpr = Math.min(this.maxDpr, this.dpr + 0.06);
    }
    if (Math.abs(nextDpr - this.dpr) >= 0.02) {
      this.dpr = nextDpr;
      this.resize(false);
    }
  }

  /**
   * Maps viewport client coordinates (clientX, clientY) through the exact
   * cover-fit transform into image-space [u, v] so the light aligns with cursor/touch
   * across every aspect ratio (390x844 portrait to 3840x2160 4K).
   */
  clientToImageUv(clientX, clientY, parallaxStrength = 0, parallaxOffset = [0, 0]) {
    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);
    const sx = clientX / vw;
    const sy = clientY / vh;

    const viewAspect = vw / vh;
    const imgAspect = this.manifest.aspect || 16 / 9;
    const scaleX = viewAspect > imgAspect ? 1.0 : viewAspect / imgAspect;
    const scaleY = viewAspect > imgAspect ? imgAspect / viewAspect : 1.0;
    const pStr = typeof parallaxStrength === 'boolean' ? (parallaxStrength ? 1.0 : 0.0) : Math.max(0, Math.min(1, Number(parallaxStrength) || 0));
    const overscan = 1.0 + (1.0 / 1.055 - 1.0) * pStr;
    const dx = (parallaxOffset[0] || 0) * pStr * 0.014;
    const dy = (parallaxOffset[1] || 0) * pStr * 0.014;

    const u = (sx - 0.5) * scaleX * overscan + 0.5 + dx;
    const v = (sy - 0.5) * scaleY * overscan + 0.5 + dy;
    return [Math.max(0.01, Math.min(0.99, u)), Math.max(0.01, Math.min(0.99, v))];
  }

  /**
   * Maps an image-space [u, v] point back into exact viewport client pixels [x, y],
   * matching the cover-fit + optional Depth Drift overscan transform in shaders.js.
   */
  imageUvToClient(u, v, parallaxStrength = 0, parallaxOffset = [0, 0]) {
    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);
    const viewAspect = vw / vh;
    const imgAspect = this.manifest.aspect || 16 / 9;
    const scaleX = viewAspect > imgAspect ? 1.0 : viewAspect / imgAspect;
    const scaleY = viewAspect > imgAspect ? imgAspect / viewAspect : 1.0;
    const pStr = Math.max(0, Math.min(1, Number(parallaxStrength) || 0));
    const overscan = 1.0 + (1.0 / 1.055 - 1.0) * pStr;
    const dx = (parallaxOffset[0] || 0) * pStr * 0.014;
    const dy = (parallaxOffset[1] || 0) * pStr * 0.014;

    const sx = (u - 0.5 - dx) / (scaleX * overscan) + 0.5;
    const sy = (v - 0.5 - dy) / (scaleY * overscan) + 0.5;
    return [sx * vw, sy * vh];
  }

  /**
   * Maps an image-space [u, v] point back into viewport CSS percentages [leftPct, topPct]
   * for positioning the opening title inside the verified calm pocket cleanly across viewports.
   */
  imageUvToViewportPct(u, v) {
    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);
    const viewAspect = vw / vh;
    const imgAspect = this.manifest.aspect || 16 / 9;
    const scaleX = viewAspect > imgAspect ? 1.0 : viewAspect / imgAspect;
    const scaleY = viewAspect > imgAspect ? imgAspect / viewAspect : 1.0;

    const sx = (u - 0.5) / scaleX + 0.5;
    const sy = (v - 0.5) / scaleY + 0.5;
    return [sx * 100, sy * 100];
  }

  renderFrame(state) {
    const gl = this.gl;
    if (!gl || !this.program) return;

    this.resize(false);

    const u = this.uniforms;
    const m = this.manifest;
    const tuning = m.tuning || {};

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.uniform2f(u.uResolution, this.width, this.height);
    gl.uniform1f(u.uImageAspect, m.aspect || 16 / 9);
    gl.uniform2f(u.uSceneZRange, m.zRanges.scene[0], m.zRanges.scene[1]);
    gl.uniform2f(u.uMidZRange, m.zRanges.mid[0], m.zRanges.mid[1]);
    gl.uniform2f(u.uNearZRange, m.zRanges.near[0], m.zRanges.near[1]);

    gl.uniform1f(u.uDepthScale, tuning.depthScale ?? 0.82);
    gl.uniform1f(u.uNormalStrength, tuning.normalStrength ?? 1.0);
    gl.uniform1f(u.uNormalYSign, tuning.normalYSign ?? 1.0);
    gl.uniform1f(u.uShadowStrength, tuning.shadowStrength ?? 0.94);
    gl.uniform1f(u.uAmbientLift, tuning.ambientLift ?? 1.0);

    const parallaxOn = state.reducedMotion
      ? 0.0
      : typeof state.parallaxStrength === 'number'
        ? Math.max(0, Math.min(1, state.parallaxStrength))
        : (state.parallaxEnabled ? 1.0 : 0.0);
    gl.uniform1f(u.uParallaxStrength, parallaxOn);
    gl.uniform2f(u.uParallaxOffset, state.parallaxOffset[0], state.parallaxOffset[1]);

    gl.uniform2f(u.uLightUv, state.lightUv[0], state.lightUv[1]);
    gl.uniform1f(u.uLightZ, state.lightZ);
    gl.uniform1f(u.uKelvin, state.kelvin);
    gl.uniform1f(u.uIntensity, state.intensity);
    gl.uniform1i(u.uLightMode, MODE_INDEX[state.mode] ?? 0);
    gl.uniform1f(u.uSpotPointBlend, state.spotPointBlend ?? (state.mode === 'point' ? 1.0 : 0.0));

    const winLm = m.landmarks.window || [0.14, 0.42];
    gl.uniform2f(u.uWindowUv, winLm[0], winLm[1]);
    gl.uniform1f(u.uTime, state.time);
    gl.uniform1f(u.uReducedMotion, state.reducedMotion ? 1.0 : 0.0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
