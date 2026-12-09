/**
 * Interactive UI, pointer/touch light tracking, title pocket placement,
 * auto-hiding frosted charcoal control dock, keyboard shortcuts, and QA text-box reporting.
 */

export function createUIController({ engine, manifest, state, onUserInteract, onStateChange, captureMode, screenshotMode, forceDock }) {
  const stageEl = document.getElementById('stage');
  const titleEl = document.getElementById('opening-title');
  const dockEl = document.getElementById('control-dock');
  const revealBtn = document.getElementById('dock-reveal-btn');
  const modeBtns = Array.from(dockEl.querySelectorAll('.mode-btn'));
  const tempSlider = document.getElementById('temp-slider');
  const tempReadout = document.getElementById('temp-readout');
  const intensitySlider = document.getElementById('intensity-slider');
  const cinemaBtn = document.getElementById('cinema-btn');
  const driftBtn = document.getElementById('drift-btn');
  const demoCursorEl = document.getElementById('demo-cursor');
  const demoReticleEl = demoCursorEl ? demoCursorEl.querySelector('.demo-cursor-reticle') : null;
  const demoPointerEl = demoCursorEl ? demoCursorEl.querySelector('.demo-cursor-pointer') : null;
  const demoPulseEl = demoCursorEl ? demoCursorEl.querySelector('.demo-cursor-pulse') : null;

  let dockOpen = Boolean(forceDock);
  let dockIdleTimer = null;
  let dockHovered = false;
  let dockFocused = false;
  let titleDismissed = false;
  let pointerInside = false;
  let lastDemoHoverEl = null;

  const DOCK_AUTO_HIDE_MS = 2800;

  function applyTitlePocketPosition() {
    const pocket = manifest.titlePocket || { x0: 0.30, y0: 0.05, x1: 0.76, y1: 0.30 };
    const cx = (pocket.x0 + pocket.x1) * 0.5;
    const cy = (pocket.y0 + pocket.y1) * 0.5;
    const [leftPct, topPct] = engine.imageUvToViewportPct(cx, cy);

    const vw = window.innerWidth;
    // On narrow mobile portrait, center cleanly in upper dark band
    if (vw <= 540) {
      document.documentElement.style.setProperty('--pocket-left', '50%');
      document.documentElement.style.setProperty('--pocket-top', '19%');
      document.documentElement.style.setProperty('--pocket-max-w', '92vw');
      return;
    }

    const clampedLeft = Math.max(24, Math.min(76, leftPct));
    const clampedTop = Math.max(10.5, Math.min(28, topPct));
    const pocketWidthPct = Math.max(30, Math.min(62, (pocket.x1 - pocket.x0) * 100));

    document.documentElement.style.setProperty('--pocket-left', `${clampedLeft.toFixed(2)}%`);
    document.documentElement.style.setProperty('--pocket-top', `${clampedTop.toFixed(2)}%`);
    document.documentElement.style.setProperty('--pocket-max-w', `${pocketWidthPct.toFixed(1)}vw`);
  }

  function clearIdleTimer() {
    if (dockIdleTimer !== null) {
      window.clearTimeout(dockIdleTimer);
      dockIdleTimer = null;
    }
  }

  function scheduleDockHide() {
    if (forceDock || captureMode || screenshotMode) return;
    clearIdleTimer();
    if (dockHovered || dockFocused) return;
    dockIdleTimer = window.setTimeout(() => {
      if (!dockHovered && !dockFocused && !forceDock) {
        setDockOpen(false);
      }
    }, DOCK_AUTO_HIDE_MS);
  }

  function setDockOpen(open, { manual = false } = {}) {
    dockOpen = Boolean(open);
    dockEl.dataset.open = dockOpen ? 'true' : 'false';
    dockEl.style.opacity = '';
    dockEl.style.transform = '';
    dockEl.style.visibility = '';
    dockEl.inert = !dockOpen;
    revealBtn.setAttribute('aria-expanded', dockOpen ? 'true' : 'false');
    revealBtn.classList.toggle('is-hidden', dockOpen || captureMode);
    if (dockOpen && !forceDock && !captureMode && !screenshotMode) {
      scheduleDockHide();
    } else if (!dockOpen) {
      clearIdleTimer();
    }
    if (manual) updateQABoxes();
  }

  function setDockDeterministic(opacity) {
    const op = Math.max(0, Math.min(1, opacity));
    const isVisible = op > 0.02;
    dockOpen = isVisible;
    dockEl.dataset.open = isVisible ? 'true' : 'false';
    dockEl.inert = !isVisible;
    dockEl.style.opacity = isVisible ? op.toFixed(4) : '0';
    dockEl.style.visibility = isVisible ? 'visible' : 'hidden';
    const dy = (1 - op) * 16;
    dockEl.style.transform = `translate(-50%, ${dy.toFixed(2)}px)`;
    revealBtn.setAttribute('aria-expanded', isVisible ? 'true' : 'false');
    revealBtn.classList.toggle('is-hidden', isVisible || captureMode);
  }

  function setTitleDeterministic(opacity) {
    const op = Math.max(0, Math.min(1, opacity));
    if (op <= 0.01) {
      titleEl.classList.add('is-dismissed');
      titleEl.style.opacity = '0';
      titleEl.style.visibility = 'hidden';
    } else {
      titleEl.classList.remove('is-dismissed');
      titleEl.style.opacity = op.toFixed(4);
      titleEl.style.visibility = 'visible';
      const dy = (1 - op) * -8;
      titleEl.style.transform = `translate(-50%, calc(-50% + ${dy.toFixed(2)}px))`;
    }
  }

  function clearDemoHover() {
    if (lastDemoHoverEl) {
      lastDemoHoverEl.classList.remove('is-demo-hover');
      lastDemoHoverEl = null;
    }
  }

  function resolveCursorAnchor(anchor, dockDy) {
    if (!anchor || anchor.type === 'light') {
      const pStr = state.reducedMotion ? 0 : (state.parallaxStrength || 0);
      return engine.imageUvToClient(state.lightUv[0], state.lightUv[1], pStr, state.parallaxOffset);
    }
    if (anchor.type === 'button') {
      const el = dockEl.querySelector(anchor.selector);
      if (!el) return [window.innerWidth * 0.5, window.innerHeight - 44];
      const r = el.getBoundingClientRect();
      return [r.left + r.width * 0.5, r.top + r.height * 0.5 - dockDy];
    }
    if (anchor.type === 'slider') {
      const el = document.getElementById(anchor.id);
      if (!el) return [window.innerWidth * 0.5, window.innerHeight - 44];
      const r = el.getBoundingClientRect();
      const min = Number(el.min);
      const max = Number(el.max);
      const val = Number(el.value);
      const frac = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0.5;
      const thumbHalf = 7.5;
      const cx = r.left + thumbHalf + frac * Math.max(0, r.width - thumbHalf * 2);
      const cy = r.top + r.height * 0.5 - dockDy;
      return [cx, cy];
    }
    return [window.innerWidth * 0.5, window.innerHeight * 0.5];
  }

  function setDemoCursor(cursorSpec, dockOpacity = 0) {
    if (!demoCursorEl) return;
    // Strictly active ONLY in ?capture=1 recordings; NEVER visible during browsing or ?screenshot=1
    if (!captureMode || screenshotMode || !cursorSpec || (cursorSpec.opacity || 0) <= 0.005) {
      demoCursorEl.hidden = true;
      demoCursorEl.classList.remove('is-active');
      clearDemoHover();
      return;
    }

    const opDock = Math.max(0, Math.min(1, Number(dockOpacity) || 0));
    const dockDy = (1 - opDock) * 16;

    const posA = resolveCursorAnchor(cursorSpec.anchorA, dockDy);
    const posB = cursorSpec.blend > 0.0001
      ? resolveCursorAnchor(cursorSpec.anchorB, dockDy)
      : posA;
    const b = Math.max(0, Math.min(1, Number(cursorSpec.blend) || 0));
    const arcY = (cursorSpec.arcLiftPx || 0) * Math.sin(b * Math.PI);
    const x = posA[0] + (posB[0] - posA[0]) * b;
    const y = posA[1] + (posB[1] - posA[1]) * b - arcY;

    const scale = cursorSpec.pressing ? 0.90 : 1.0;
    demoCursorEl.hidden = false;
    demoCursorEl.classList.add('is-active');
    demoCursorEl.style.opacity = Math.max(0, Math.min(1, cursorSpec.opacity)).toFixed(4);
    demoCursorEl.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(3)})`;

    const pBlend = Math.max(0, Math.min(1, Number(cursorSpec.pointerBlend) || 0));
    if (demoReticleEl) demoReticleEl.style.opacity = (1 - pBlend).toFixed(4);
    if (demoPointerEl) demoPointerEl.style.opacity = pBlend.toFixed(4);

    if (demoPulseEl) {
      const cp = Number(cursorSpec.clickPulse) || 0;
      if (cp > 0 && cp < 1) {
        const pScale = 0.52 + cp * 1.38;
        const pOp = Math.pow(1 - cp, 1.35) * Math.min(1, cp * 16 + 0.55) * 0.96;
        demoPulseEl.style.opacity = pOp.toFixed(4);
        demoPulseEl.style.transform = `translate(-50%, -50%) scale(${pScale.toFixed(3)})`;
      } else {
        demoPulseEl.style.opacity = '0';
      }
    }

    clearDemoHover();
    if (cursorSpec.hoverSelector && opDock > 0.5) {
      const targetEl = dockEl.querySelector(cursorSpec.hoverSelector);
      if (targetEl) {
        targetEl.classList.add('is-demo-hover');
        lastDemoHoverEl = targetEl;
      }
    }
  }

  function dismissTitle() {
    if (titleDismissed) return;
    titleDismissed = true;
    titleEl.classList.add('is-dismissed');
  }

  function syncControlsFromState() {
    for (const btn of modeBtns) {
      btn.setAttribute('aria-pressed', btn.dataset.mode === state.mode ? 'true' : 'false');
    }
    const kRounded = Math.round(state.kelvin / 50) * 50;
    tempSlider.value = String(kRounded);
    tempReadout.textContent = `${kRounded}K`;
    intensitySlider.value = String(Number(state.intensity).toFixed(2));
    cinemaBtn.setAttribute('aria-pressed', state.cinemaActive ? 'true' : 'false');
    driftBtn.setAttribute('aria-pressed', state.parallaxEnabled ? 'true' : 'false');
  }

  function updateQABoxes() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const boxes = [];

    const effectiveOpacity = (el) => {
      let cur = el;
      let op = 1;
      while (cur && cur.nodeType === 1) {
        const cs = getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return 0;
        op *= parseFloat(cs.opacity || '1');
        if (op <= 0) return 0;
        cur = cur.parentElement;
      }
      return op;
    };

    const collectEl = (el, allowBusyBg = false) => {
      if (!el || el.hidden) return;
      const effOp = effectiveOpacity(el);
      if (effOp < 0.25) return;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.right <= 0 || r.left >= vw || r.bottom <= 0 || r.top >= vh) return;
      const cs = getComputedStyle(el);
      boxes.push({
        label: el.getAttribute('data-qa-label') || el.textContent.trim().slice(0, 40),
        color: cs.color,
        opacity: effOp,
        fontSize: parseFloat(cs.fontSize || '16'),
        fontWeight: parseInt(cs.fontWeight || '400', 10) || 400,
        x0: Math.max(0, Math.round(r.left)),
        y0: Math.max(0, Math.round(r.top)),
        x1: Math.min(vw, Math.round(r.right)),
        y1: Math.min(vh, Math.round(r.bottom)),
        allowBusyBg,
      });
    };

    // Opening title & subtitle
    collectEl(titleEl.querySelector('.hero-title'), false);
    collectEl(titleEl.querySelector('.hero-subtitle'), false);

    // Corner toggle button when visible
    if (!revealBtn.classList.contains('is-hidden')) {
      collectEl(revealBtn, false);
    }

    // Dock interactive text elements when dock is visible
    if (dockOpen) {
      for (const btn of modeBtns) collectEl(btn, false);
      for (const lbl of dockEl.querySelectorAll('.control-label')) collectEl(lbl, false);
      collectEl(tempReadout, false);
      collectEl(cinemaBtn, false);
      collectEl(driftBtn, false);
    }

    window.__QA_TEXT_BOXES__ = boxes;
  }

  // --- Interactive Event Listeners (inactive during deterministic capture) ---
  function handlePointerTarget(clientX, clientY, { revealBottomDock = false } = {}) {
    if (captureMode) return;
    dismissTitle();
    const pStr = state.reducedMotion ? 0 : (state.parallaxStrength || 0);
    const uv = engine.clientToImageUv(clientX, clientY, pStr, state.parallaxOffset);
    state.targetLightUv[0] = uv[0];
    state.targetLightUv[1] = uv[1];
    state.targetParallax[0] = (clientX / Math.max(1, window.innerWidth)) - 0.5;
    state.targetParallax[1] = (clientY / Math.max(1, window.innerHeight)) - 0.5;
    pointerInside = true;

    if (state.cinemaActive) {
      state.cinemaActive = false;
      syncControlsFromState();
    }

    // Auto-reveal dock when pointer glides near the bottom edge
    if (revealBottomDock && clientY > window.innerHeight - 92) {
      if (!dockOpen) setDockOpen(true);
      else scheduleDockHide();
    } else if (dockOpen) {
      scheduleDockHide();
    }
    onUserInteract();
  }

  stageEl.addEventListener('pointermove', (e) => {
    if (e.target.closest('#control-dock') || e.target.closest('#dock-reveal-btn')) return;
    if (e.pointerType === 'touch' && e.buttons === 0) return;
    handlePointerTarget(e.clientX, e.clientY, { revealBottomDock: e.pointerType !== 'touch' });
  });

  stageEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#control-dock') || e.target.closest('#dock-reveal-btn')) return;
    handlePointerTarget(e.clientX, e.clientY, { revealBottomDock: false });
  });

  dockEl.addEventListener('pointerenter', () => {
    dockHovered = true;
    clearIdleTimer();
  });

  dockEl.addEventListener('pointerleave', () => {
    dockHovered = false;
    scheduleDockHide();
  });

  dockEl.addEventListener('focusin', () => {
    dockFocused = true;
    clearIdleTimer();
  });

  dockEl.addEventListener('focusout', () => {
    dockFocused = dockEl.contains(document.activeElement);
    if (!dockFocused) scheduleDockHide();
  });

  revealBtn.addEventListener('click', () => {
    setDockOpen(!dockOpen, { manual: true });
    if (dockOpen) {
      const activeModeBtn = dockEl.querySelector('.mode-btn[aria-pressed="true"]') || modeBtns[0];
      if (activeModeBtn) activeModeBtn.focus({ preventScroll: true });
    }
  });

  for (const btn of modeBtns) {
    btn.addEventListener('click', () => {
      state.mode = btn.dataset.mode;
      state.targetSpotPointBlend = state.mode === 'point' ? 1.0 : 0.0;
      state.spotPointBlend = state.targetSpotPointBlend;
      state.lightZ = state.mode === 'spot' ? 1.08 : 0.96;
      state.cinemaActive = false;
      syncControlsFromState();
      scheduleDockHide();
      onStateChange();
    });
  }

  tempSlider.addEventListener('input', () => {
    state.kelvin = Number(tempSlider.value);
    state.cinemaActive = false;
    tempReadout.textContent = `${Math.round(state.kelvin)}K`;
    scheduleDockHide();
    onStateChange();
  });

  intensitySlider.addEventListener('input', () => {
    state.intensity = Number(intensitySlider.value);
    state.cinemaActive = false;
    scheduleDockHide();
    onStateChange();
  });

  cinemaBtn.addEventListener('click', () => {
    state.cinemaActive = !state.cinemaActive;
    if (state.cinemaActive) dismissTitle();
    syncControlsFromState();
    scheduleDockHide();
    onStateChange();
  });

  driftBtn.addEventListener('click', () => {
    if (state.reducedMotion) {
      state.parallaxEnabled = false;
    } else {
      state.parallaxEnabled = !state.parallaxEnabled;
    }
    syncControlsFromState();
    scheduleDockHide();
    onStateChange();
  });

  window.addEventListener('keydown', (e) => {
    if (captureMode) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    const isInput = tag === 'input' || tag === 'textarea';

    if (e.key === 'h' || e.key === 'H') {
      e.preventDefault();
      setDockOpen(!dockOpen, { manual: true });
      return;
    }
    if (e.key === 'Escape' && dockOpen && !forceDock) {
      setDockOpen(false, { manual: true });
      return;
    }
    if (isInput) return;

    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      state.cinemaActive = !state.cinemaActive;
      if (state.cinemaActive) dismissTitle();
      syncControlsFromState();
      onStateChange();
    } else if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
      const map = { '1': 'spot', '2': 'point', '3': 'neon', '4': 'lightning' };
      state.mode = map[e.key];
      state.targetSpotPointBlend = state.mode === 'point' ? 1.0 : 0.0;
      state.spotPointBlend = state.targetSpotPointBlend;
      state.lightZ = state.mode === 'spot' ? 1.08 : 0.96;
      state.cinemaActive = false;
      dismissTitle();
      syncControlsFromState();
      onStateChange();
    }
  });

  window.addEventListener('resize', () => {
    applyTitlePocketPosition();
    updateQABoxes();
  });

  // Initial UI setup
  applyTitlePocketPosition();
  syncControlsFromState();
  setDockOpen(Boolean(forceDock));

  return {
    applyTitlePocketPosition,
    syncControlsFromState,
    setDockOpen,
    setDockDeterministic,
    setTitleDeterministic,
    setDemoCursor,
    dismissTitle,
    updateQABoxes,
    isPointerInside: () => pointerInside,
  };
}
