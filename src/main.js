/**
 * Application entry point for ESCAPEMENT.
 * Wires manifest loading, WebGL2 engine, smooth pointer damping, 30s cinema showcase,
 * reduced-motion media support, WebGL2 fallback, and deterministic ?capture=1 / ?screenshot=1 hooks.
 */

import { loadManifest } from './manifest.js';
import { RelightEngine } from './engine.js';
import { CINEMA_DURATION, evaluateCinema } from './cinema.js';
import { createUIController } from './ui.js';

function parseQuery() {
  const params = new URLSearchParams(window.location.search);
  const captureMode = params.get('capture') === '1';
  const screenshotMode = params.get('screenshot') === '1';
  const forceDock = params.get('dock') === '1';
  const queryReduced = params.get('reducedMotion') === '1';
  const rawP = params.get('p');
  const rawT = params.get('t');
  const rawLight = params.get('light');

  const pVal = rawP !== null && rawP !== '' && Number.isFinite(Number(rawP))
    ? Math.max(0, Math.min(1, Number(rawP)))
    : null;
  const tVal = rawT !== null && rawT !== '' && Number.isFinite(Number(rawT))
    ? Math.max(0, Math.min(CINEMA_DURATION, Number(rawT)))
    : null;

  return {
    captureMode,
    screenshotMode,
    forceDock,
    queryReduced,
    pVal,
    tVal,
    rawLight,
  };
}

function showWebGLFallback(manifest) {
  const loader = document.getElementById('stage-loader');
  const titleEl = document.getElementById('opening-title');
  const dockEl = document.getElementById('control-dock');
  const revealBtn = document.getElementById('dock-reveal-btn');
  const fallbackEl = document.getElementById('webgl-fallback');
  const fallbackImg = document.getElementById('fallback-plate');

  if (loader) loader.classList.add('is-hidden');
  if (titleEl) titleEl.style.display = 'none';
  if (dockEl) dockEl.style.display = 'none';
  if (revealBtn) revealBtn.style.display = 'none';

  if (fallbackImg && !manifest.procedural && manifest.layers?.scene?.albedo) {
    fallbackImg.src = manifest.layers.scene.albedo;
    fallbackImg.hidden = false;
  }
  if (fallbackEl) fallbackEl.hidden = false;
  document.body.id = 'screenshot-ready';
}

async function boot() {
  const q = parseQuery();
  const mediaReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  const isReducedMotion = () => q.queryReduced || Boolean(mediaReduced && mediaReduced.matches);

  if (q.captureMode) document.body.classList.add('mode-capture');
  if (q.screenshotMode) document.body.classList.add('mode-screenshot');
  if (q.screenshotMode || q.captureMode) document.body.classList.add('mode-instant');

  const manifest = await loadManifest();
  const canvas = document.getElementById('gl-canvas');
  const loaderEl = document.getElementById('stage-loader');

  const engine = new RelightEngine(canvas, manifest, {
    lockedDpr: q.captureMode || q.screenshotMode,
  });

  if (!engine.initContext()) {
    showWebGLFallback(manifest);
    return;
  }

  await engine.loadTextures();

  // Initial workbench focal arrival position
  const wb = manifest.landmarks?.workbenchGears || [0.48, 0.68];
  const initialUv = [wb[0], Math.min(0.78, wb[1] + 0.04)];
  const validModes = new Set(['spot', 'point', 'neon', 'lightning']);
  const startMode = validModes.has(q.rawLight) ? q.rawLight : 'spot';

  const state = {
    time: 0.0,
    lightUv: [...initialUv],
    targetLightUv: [...initialUv],
    lightZ: startMode === 'spot' ? 1.08 : 0.96,
    kelvin: 2900,
    intensity: 1.06,
    mode: startMode,
    spotPointBlend: startMode === 'point' ? 1.0 : 0.0,
    targetSpotPointBlend: startMode === 'point' ? 1.0 : 0.0,
    cinemaActive: false,
    cinemaClock: 0.0,
    parallaxEnabled: false,
    parallaxStrength: 0.0,
    parallaxOffset: [0, 0],
    targetParallax: [0, 0],
    reducedMotion: isReducedMotion(),
  };

  if (mediaReduced && typeof mediaReduced.addEventListener === 'function') {
    mediaReduced.addEventListener('change', () => {
      state.reducedMotion = isReducedMotion();
      if (state.reducedMotion) {
        state.parallaxEnabled = false;
        state.parallaxStrength = 0.0;
        state.cinemaActive = false;
        ui.syncControlsFromState();
      }
    });
  }

  let needsSyncRender = false;
  const ui = createUIController({
    engine,
    manifest,
    state,
    captureMode: q.captureMode,
    screenshotMode: q.screenshotMode,
    forceDock: q.forceDock,
    onUserInteract: () => {
      needsSyncRender = true;
    },
    onStateChange: () => {
      needsSyncRender = true;
      if (q.screenshotMode) {
        engine.renderFrame(state);
        ui.updateQABoxes();
      }
    },
  });

  // Deterministic timeline hook for ?capture=1 and ?screenshot=1
  function setDeterministicTime(rawSeconds) {
    const t = Math.max(0, Math.min(CINEMA_DURATION, Number(rawSeconds) || 0));
    const frame = evaluateCinema(t, manifest, { reducedMotion: state.reducedMotion });

    state.time = frame.time;
    state.lightUv[0] = frame.lightUv[0];
    state.lightUv[1] = frame.lightUv[1];
    state.targetLightUv[0] = frame.lightUv[0];
    state.targetLightUv[1] = frame.lightUv[1];
    state.lightZ = frame.lightZ;
    state.kelvin = frame.kelvin;
    state.intensity = frame.intensity;
    state.mode = frame.mode;
    state.spotPointBlend = frame.spotPointBlend;
    state.targetSpotPointBlend = frame.spotPointBlend;
    state.parallaxEnabled = Boolean(frame.parallaxEnabled && !state.reducedMotion);
    state.parallaxStrength = state.reducedMotion ? 0.0 : (frame.parallaxStrength || 0.0);
    state.parallaxOffset[0] = state.reducedMotion ? 0.0 : frame.parallaxOffset[0];
    state.parallaxOffset[1] = state.reducedMotion ? 0.0 : frame.parallaxOffset[1];
    state.cinemaActive = Boolean(frame.cinemaActive);

    ui.syncControlsFromState();
    ui.setTitleDeterministic(frame.titleOpacity);
    const effectiveDockOpacity = q.forceDock ? 1.0 : frame.dockOpacity;
    ui.setDockDeterministic(effectiveDockOpacity);
    ui.setDemoCursor(frame.cursor, effectiveDockOpacity);

    engine.renderFrame(state);
    ui.updateQABoxes();
    return frame;
  }

  function setDeterministicProgress(p) {
    const clampedP = Math.max(0, Math.min(1, Number(p) || 0));
    return setDeterministicTime(clampedP * CINEMA_DURATION);
  }

  window.__setTime = setDeterministicTime;
  window.__setProgress = setDeterministicProgress;
  window.__ESCAPEMENT__ = { engine, manifest, state };

  // Apply initial deterministic stop if requested by ?capture=1, ?screenshot=1, ?p=, or ?t=
  const isDeterministicInit = q.captureMode || q.screenshotMode || q.pVal !== null || q.tVal !== null;
  const initT = q.tVal !== null ? q.tVal : q.pVal !== null ? q.pVal * CINEMA_DURATION : 0.0;
  if (isDeterministicInit) {
    setDeterministicTime(initT);
  } else {
    // Interactive arrival frame (warm 2900K default spot flashlight on workbench heart)
    if (q.forceDock) {
      ui.setDockOpen(true);
    }
    engine.renderFrame(state);
    ui.updateQABoxes();
  }

  // Hide boot veil cleanly
  if (loaderEl) {
    if (q.screenshotMode || q.captureMode) {
      loaderEl.style.display = 'none';
    } else {
      loaderEl.classList.add('is-hidden');
    }
  }

  // Wait for fonts + 2 paint frames before signalling #screenshot-ready
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  // One final crisp render at verified viewport dimensions
  engine.resize(true);
  ui.applyTitlePocketPosition();
  if (isDeterministicInit) {
    setDeterministicTime(initT);
  } else {
    engine.renderFrame(state);
    ui.updateQABoxes();
  }
  document.body.id = 'screenshot-ready';

  // In ?capture=1 or ?screenshot=1, freeze autonomous loop so frames remain 100% deterministic
  if (q.captureMode || q.screenshotMode) {
    return;
  }

  // Interactive smooth animation loop
  let lastTs = performance.now();

  function tick(ts) {
    const rawDtMs = ts - lastTs;
    lastTs = ts;
    const dt = Math.min(0.05, Math.max(0.001, rawDtMs / 1000));

    engine.recordFrameTime(rawDtMs);
    state.time += dt;

    const parStrAlpha = 1.0 - Math.exp(-6.5 * dt);
    const targetParStr = state.parallaxEnabled && !state.reducedMotion ? 1.0 : 0.0;
    state.parallaxStrength += (targetParStr - state.parallaxStrength) * parStrAlpha;

    if (state.cinemaActive) {
      state.cinemaClock = (state.cinemaClock + dt) % CINEMA_DURATION;
      const frame = evaluateCinema(state.cinemaClock, manifest, { reducedMotion: state.reducedMotion });
      state.lightUv[0] = frame.lightUv[0];
      state.lightUv[1] = frame.lightUv[1];
      state.lightZ = frame.lightZ;
      state.kelvin = frame.kelvin;
      state.intensity = frame.intensity;
      state.mode = frame.mode;
      state.spotPointBlend = frame.spotPointBlend;

      const parAlpha = 1.0 - Math.exp(-5.5 * dt);
      const targetPx = state.parallaxEnabled && !state.reducedMotion ? frame.parallaxOffset[0] : 0;
      const targetPy = state.parallaxEnabled && !state.reducedMotion ? frame.parallaxOffset[1] : 0;
      state.parallaxOffset[0] += (targetPx - state.parallaxOffset[0]) * parAlpha;
      state.parallaxOffset[1] += (targetPy - state.parallaxOffset[1]) * parAlpha;

      ui.syncControlsFromState();
    } else {
      // Smooth critically-damped exponential pointer easing
      const followRate = state.reducedMotion ? 24.0 : 10.5;
      const alpha = 1.0 - Math.exp(-followRate * dt);
      state.lightUv[0] += (state.targetLightUv[0] - state.lightUv[0]) * alpha;
      state.lightUv[1] += (state.targetLightUv[1] - state.lightUv[1]) * alpha;

      const parAlpha = 1.0 - Math.exp(-5.5 * dt);
      const targetPx = state.parallaxEnabled && !state.reducedMotion ? state.targetParallax[0] : 0;
      const targetPy = state.parallaxEnabled && !state.reducedMotion ? state.targetParallax[1] : 0;
      state.parallaxOffset[0] += (targetPx - state.parallaxOffset[0]) * parAlpha;
      state.parallaxOffset[1] += (targetPy - state.parallaxOffset[1]) * parAlpha;

      const blendAlpha = 1.0 - Math.exp(-8.0 * dt);
      state.spotPointBlend += (state.targetSpotPointBlend - state.spotPointBlend) * blendAlpha;
    }

    if (needsSyncRender) {
      needsSyncRender = false;
    }

    engine.renderFrame(state);
    requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);
}

boot();
