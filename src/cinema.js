/**
 * Deterministic 30.0-second 7-act cinematic showcase timeline for ESCAPEMENT.
 * Pure function of time t (0..30s) and manifest landmarks: zero wall-clock or random state.
 *
 * Act 1 (0.0 - 2.6s):  Opening title + warm 2900K Spot + real-time shadow figure-eight hook
 * Act 2 (2.6 - 7.8s):  Auto-hiding dock + Warmth (1800K candle -> 7500K moonlight) + Beam (0.52 -> 1.60 -> 1.18)
 * Act 3 (7.8 - 12.4s): Point lantern mode (3300K) + 360-degree radial shadows across mid/near planes
 * Act 4 (12.4 - 17.6s): Neon strip mode (6600K) + linear specular streaks + occlusion behind z-near pendulums
 * Act 5 (17.6 - 22.8s): Storm lightning mode + rain window drama (double bolt 19.72s & 19.98s, sheet 22.30s)
 * Act 6 (22.8 - 27.6s): Warm 2650K Spot + Depth Drift ON (silky 2.5D multi-plane parallax sweep)
 * Act 7 (27.6 - 30.0s): Cinema ON + warm 2900K closing hero arc over watchmaker's workbench centerpiece
 */

export const CINEMA_DURATION = 30.0;

export const SHOWCASE_ACTS = [
  { id: 1, name: 'Opening & Shadow Hook', start: 0.0, end: 2.6 },
  { id: 2, name: 'Dock, Warmth & Beam', start: 2.6, end: 7.8 },
  { id: 3, name: 'Point Lantern Radial Shadows', start: 7.8, end: 12.4 },
  { id: 4, name: 'Neon Strip & Occlusion', start: 12.4, end: 17.6 },
  { id: 5, name: 'Storm Lightning & Window Rain', start: 17.6, end: 22.8 },
  { id: 6, name: 'Depth Drift 2.5D Parallax', start: 22.8, end: 27.6 },
  { id: 7, name: 'Cinema Auto-Sweep Finale', start: 27.6, end: 30.0 },
];

export const LIGHTNING_PEAKS = {
  bolt1: 19.72,
  bolt2: 19.98,
  sheet: 22.30,
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smootherstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / Math.max(edge1 - edge0, 1e-6));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

// Damped Catmull-Rom spline evaluation on timed { t, u, v } keyframes
function evalSpline2D(keyframes, t, loU = 0.04, hiU = 0.96, loV = 0.06, hiV = 0.94) {
  if (t <= keyframes[0].t) return [keyframes[0].u, keyframes[0].v];
  const last = keyframes[keyframes.length - 1];
  if (t >= last.t) return [last.u, last.v];

  let seg = 0;
  for (let i = 0; i < keyframes.length - 1; i++) {
    if (t >= keyframes[i].t && t <= keyframes[i + 1].t) {
      seg = i;
      break;
    }
  }

  const p0 = keyframes[Math.max(0, seg - 1)];
  const p1 = keyframes[seg];
  const p2 = keyframes[seg + 1];
  const p3 = keyframes[Math.min(keyframes.length - 1, seg + 2)];

  const span = Math.max(p2.t - p1.t, 1e-5);
  const s = clamp01((t - p1.t) / span);
  const s2 = s * s;
  const s3 = s2 * s;

  const m1u = 0.5 * (p2.u - p0.u) * (span / Math.max(p2.t - p0.t, 1e-4));
  const m1v = 0.5 * (p2.v - p0.v) * (span / Math.max(p2.t - p0.t, 1e-4));
  const m2u = 0.5 * (p3.u - p1.u) * (span / Math.max(p3.t - p1.t, 1e-4));
  const m2v = 0.5 * (p3.v - p1.v) * (span / Math.max(p3.t - p1.t, 1e-4));

  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;

  const u = h00 * p1.u + h10 * m1u + h01 * p2.u + h11 * m2u;
  const v = h00 * p1.v + h10 * m1v + h01 * p2.v + h11 * m2v;
  return [clamp(u, loU, hiU), clamp(v, loV, hiV)];
}

export function buildCinemaKeyframes(manifest) {
  const lm = (manifest && manifest.landmarks) || {};
  const wb = lm.workbenchGears || [0.455, 0.835];
  const hc = lm.hangingClocks || [0.372, 0.275];
  const jars = lm.glassJars || [0.596, 0.745];
  const globe = lm.globe || [0.686, 0.685];
  const skel = lm.skeletonClock || [0.918, 0.675];
  const win = lm.window || [0.056, 0.34];
  const pend = lm.nearPendulum || [0.168, 0.285];

  return [
    // Act 1 (0.0 - 2.6s): Warm workbench heart under dark upper title pocket, then snappy shadow-whipping figure-eight
    { t: 0.00, u: clamp(wb[0] + 0.015, 0.42, 0.54), v: clamp(wb[1] - 0.05, 0.72, 0.80) },
    { t: 1.05, u: clamp(wb[0] + 0.03, 0.43, 0.55), v: clamp(wb[1] - 0.08, 0.70, 0.78) },
    { t: 1.55, u: clamp(hc[0] - 0.03, 0.31, 0.40), v: clamp(hc[1] + 0.17, 0.40, 0.49) },
    { t: 1.95, u: clamp(globe[0] - 0.05, 0.58, 0.68), v: clamp(globe[1] - 0.13, 0.50, 0.60) },
    { t: 2.32, u: clamp(wb[0] - 0.075, 0.34, 0.44), v: clamp(wb[1] - 0.08, 0.70, 0.78) },
    { t: 2.65, u: clamp(jars[0] - 0.02, 0.54, 0.64), v: clamp(jars[1] - 0.03, 0.66, 0.75) },

    // Act 2 (2.6 - 7.8s): Focused across workbench gears, bell cloche, armillary globe & magnifier bezel
    { t: 3.60, u: clamp(jars[0] + 0.015, 0.56, 0.66), v: clamp(jars[1] - 0.045, 0.65, 0.74) },
    { t: 4.35, u: clamp(globe[0] - 0.03, 0.62, 0.70), v: clamp(globe[1] - 0.01, 0.64, 0.72) },
    { t: 5.45, u: clamp(jars[0] - 0.01, 0.55, 0.64), v: clamp(jars[1] - 0.06, 0.64, 0.72) },
    { t: 6.20, u: clamp(jars[0] + 0.02, 0.58, 0.66), v: clamp(jars[1] + 0.02, 0.72, 0.80) },
    { t: 6.70, u: clamp(jars[0] + 0.04, 0.60, 0.68), v: clamp(jars[1] + 0.04, 0.74, 0.82) },
    { t: 7.45, u: clamp(jars[0] - 0.02, 0.54, 0.64), v: clamp(jars[1] - 0.05, 0.65, 0.74) },
    { t: 8.10, u: clamp(jars[0] + 0.015, 0.56, 0.66), v: clamp(jars[1] - 0.04, 0.66, 0.74) },

    // Act 3 (7.8 - 12.4s): Point lantern 360-degree radial swoop behind skeleton clock, armillary, and twin pendulums
    { t: 8.75, u: clamp(globe[0] + 0.05, 0.69, 0.78), v: clamp(globe[1] + 0.005, 0.64, 0.73) },
    { t: 9.45, u: clamp(skel[0] - 0.07, 0.80, 0.87), v: clamp(skel[1] - 0.06, 0.57, 0.65) },
    { t: 10.25, u: clamp(jars[0] + 0.01, 0.56, 0.66), v: clamp(globe[1] - 0.17, 0.48, 0.56) },
    { t: 11.00, u: clamp(hc[0] - 0.065, 0.27, 0.36), v: clamp(hc[1] + 0.10, 0.34, 0.42) },
    { t: 11.70, u: clamp(pend[0] - 0.01, 0.13, 0.19), v: clamp(pend[1] + 0.01, 0.26, 0.34) },
    { t: 12.40, u: clamp(pend[0] + 0.11, 0.24, 0.32), v: clamp(pend[1] + 0.15, 0.40, 0.48) },

    // Act 4 (12.4 - 17.6s): Cool 6600K Neon strip sweeping jars, armillary, BEHIND z-near pendulums & workbench
    { t: 13.20, u: 0.425, v: 0.550 },
    { t: 14.10, u: clamp(jars[0] + 0.02, 0.58, 0.66), v: 0.545 },
    { t: 14.95, u: 0.865, v: 0.350 },
    { t: 15.85, u: clamp(jars[0] - 0.05, 0.50, 0.59), v: 0.725 },
    { t: 16.85, u: clamp(pend[0] + 0.025, 0.17, 0.22), v: clamp(pend[1] + 0.01, 0.27, 0.33) },
    { t: 17.60, u: 0.295, v: 0.435 },

    // Act 5 (17.6 - 22.8s): Midnight Storm outside leaded window (subtle secondary rain/bench cursor fill)
    { t: 18.30, u: clamp(win[0] + 0.13, 0.15, 0.22), v: clamp(win[1] + 0.10, 0.40, 0.48) },
    { t: 19.72, u: 0.255, v: 0.510 },
    { t: 19.98, u: 0.285, v: 0.535 },
    { t: 21.40, u: 0.390, v: 0.620 },
    { t: 22.30, u: 0.435, v: 0.640 },
    { t: 22.85, u: 0.465, v: 0.680 },

    // Act 6 (22.8 - 27.6s): Depth Drift 2.5D parallax sweep + warm 2650K golden Spot diagonal figure-eight
    { t: 23.60, u: 0.495, v: 0.720 },
    { t: 24.25, u: 0.380, v: 0.615 },
    { t: 25.05, u: 0.245, v: 0.415 },
    { t: 25.80, u: 0.555, v: 0.695 },
    { t: 26.55, u: 0.790, v: 0.555 },
    { t: 27.45, u: 0.535, v: 0.705 },

    // Act 7 (27.6 - 30.0s): Cinema auto-sweep finale settling warmly on workbench centerpiece
    { t: 28.30, u: 0.585, v: 0.680 },
    { t: 29.20, u: 0.515, v: 0.735 },
    { t: 30.00, u: clamp(wb[0] + 0.02, 0.44, 0.53), v: clamp(wb[1] - 0.07, 0.72, 0.79) },
  ];
}

const PARALLAX_KEYFRAMES = [
  { t: 23.88, u: 0.00, v: 0.00 },
  { t: 24.25, u: -0.14, v: -0.10 },
  { t: 25.05, u: -0.46, v: -0.32 },
  { t: 25.80, u: 0.06, v: 0.08 },
  { t: 26.55, u: 0.46, v: 0.32 },
  { t: 27.35, u: 0.15, v: -0.08 },
  { t: 28.15, u: -0.07, v: -0.03 },
  { t: 29.10, u: 0.02, v: 0.01 },
  { t: 30.00, u: 0.00, v: 0.00 },
];

const CLICK_TIMES = [
  3.40,  // Grab Warmth slider (Act 2)
  5.85,  // Grab Beam slider (Act 2)
  8.08,  // Click Point mode (Act 3)
  12.90, // Click Neon mode (Act 4)
  13.15, // Grab Warmth slider for 6600K (Act 4)
  18.08, // Click Storm mode (Act 5)
  23.18, // Click Spot mode (Act 6)
  23.36, // Grab Warmth slider for 2650K (Act 6)
  23.88, // Click Depth Drift ON (Act 6)
  28.12, // Click Cinema ON (Act 7)
];

function evalClickPulse(t) {
  let active = 0.0;
  const dur = 0.38;
  for (let i = 0; i < CLICK_TIMES.length; i++) {
    const dt = t - CLICK_TIMES[i];
    if (dt >= 0.0 && dt < dur) {
      active = Math.max(active, dt / dur);
    }
  }
  return active;
}

function evalDockOpacity(t) {
  // 5 crisp, disjoint dock appearances aligned with virtual cursor visits
  const w1 = smootherstep(2.85, 3.28, t) * (1.0 - smootherstep(8.62, 9.12, t));
  const w2 = smootherstep(12.48, 12.82, t) * (1.0 - smootherstep(13.60, 13.98, t));
  const w3 = smootherstep(17.66, 17.98, t) * (1.0 - smootherstep(18.50, 18.95, t));
  const w4 = smootherstep(22.84, 23.12, t) * (1.0 - smootherstep(24.10, 24.48, t));
  const w5 = smootherstep(27.66, 28.00, t) * (1.0 - smootherstep(28.56, 28.98, t));
  return clamp01(Math.max(w1, w2, w3, w4, w5));
}

function evalKelvin(t) {
  let k = 2900;
  if (t < 3.40) {
    k = 2900;
  } else if (t < 3.95) {
    k = lerp(2900, 1800, smootherstep(3.40, 3.95, t));
  } else if (t < 4.45) {
    k = 1800;
  } else if (t < 5.50) {
    k = lerp(1800, 7500, smootherstep(4.45, 5.50, t));
  } else if (t < 8.08) {
    k = 7500;
  } else if (t < 8.75) {
    k = lerp(7500, 3300, smootherstep(8.08, 8.75, t));
  } else if (t < 13.15) {
    k = 3300;
  } else if (t < 13.52) {
    k = lerp(3300, 6600, smootherstep(13.15, 13.52, t));
  } else if (t < 18.08) {
    k = 6600;
  } else if (t < 18.45) {
    k = lerp(6600, 6200, smootherstep(18.08, 18.45, t));
  } else if (t < 23.36) {
    k = 6200;
  } else if (t < 23.70) {
    k = lerp(6200, 2650, smootherstep(23.36, 23.70, t));
  } else if (t < 28.12) {
    k = 2650;
  } else if (t < 29.60) {
    k = lerp(2650, 2900, smootherstep(28.12, 29.60, t));
  } else {
    k = 2900;
  }
  return Math.round(k / 50) * 50;
}

function evalIntensity(t) {
  let val = 1.06;
  if (t < 5.85) {
    val = 1.06;
  } else if (t < 6.35) {
    val = lerp(1.06, 0.52, smootherstep(5.85, 6.35, t));
  } else if (t < 6.65) {
    val = 0.52;
  } else if (t < 7.35) {
    val = lerp(0.52, 1.60, smootherstep(6.65, 7.35, t));
  } else if (t < 7.75) {
    val = lerp(1.60, 1.18, smootherstep(7.35, 7.75, t));
  } else if (t < 12.90) {
    val = 1.18;
  } else if (t < 13.40) {
    val = lerp(1.18, 1.26, smootherstep(12.90, 13.40, t));
  } else if (t < 18.08) {
    val = 1.26;
  } else if (t < 18.40) {
    val = lerp(1.26, 1.22, smootherstep(18.08, 18.40, t));
  } else if (t < 23.18) {
    val = 1.22;
  } else if (t < 23.60) {
    val = lerp(1.22, 1.16, smootherstep(23.18, 23.60, t));
  } else if (t < 28.12) {
    val = 1.16;
  } else if (t < 29.60) {
    val = lerp(1.16, 1.10, smootherstep(28.12, 29.60, t));
  } else {
    val = 1.10;
  }
  return Math.round(val * 100) / 100;
}

function evalCursor(t) {
  const LIGHT = { type: 'light' };
  const TEMP = { type: 'slider', id: 'temp-slider' };
  const BEAM = { type: 'slider', id: 'intensity-slider' };
  const BTN_SPOT = { type: 'button', selector: '.mode-btn[data-mode="spot"]' };
  const BTN_POINT = { type: 'button', selector: '.mode-btn[data-mode="point"]' };
  const BTN_NEON = { type: 'button', selector: '.mode-btn[data-mode="neon"]' };
  const BTN_STORM = { type: 'button', selector: '.mode-btn[data-mode="lightning"]' };
  const BTN_DRIFT = { type: 'button', selector: '#drift-btn' };
  const BTN_CINEMA = { type: 'button', selector: '#cinema-btn' };

  const clickPulse = evalClickPulse(t);

  // Act 1 (0.00 - 2.60s): Workshop reticle fades in after opening hero frame and tracks figure-eight sweep
  if (t < 2.60) {
    return {
      opacity: smootherstep(0.35, 1.15, t) * 0.88,
      pointerBlend: 0.0,
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: LIGHT,
      anchorB: LIGHT,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }

  // Act 2 (2.60 - 7.78s): Glide down to Warmth slider -> drag 1800K..7500K -> glide to Beam -> drag 0.52..1.60..1.18
  if (t < 3.34) {
    return {
      opacity: lerp(0.88, 0.96, smootherstep(2.60, 3.05, t)),
      pointerBlend: smootherstep(2.78, 3.22, t),
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: LIGHT,
      anchorB: TEMP,
      blend: smootherstep(2.60, 3.34, t),
      arcLiftPx: 14,
    };
  }
  if (t < 5.54) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: t >= 3.40 && t <= 5.50,
      hoverSelector: null,
      anchorA: TEMP,
      anchorB: TEMP,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }
  if (t < 5.84) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: TEMP,
      anchorB: BEAM,
      blend: smootherstep(5.54, 5.84, t),
      arcLiftPx: 12,
    };
  }
  if (t < 7.78) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: t >= 5.85 && t <= 7.75,
      hoverSelector: null,
      anchorA: BEAM,
      anchorB: BEAM,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }

  // Act 3 (7.78 - 12.40s): Glide left to Point -> click -> glide up into workshop -> 360-degree lantern swoop
  if (t < 8.06) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: false,
      hoverSelector: t > 7.98 ? BTN_POINT.selector : null,
      anchorA: BEAM,
      anchorB: BTN_POINT,
      blend: smootherstep(7.78, 8.06, t),
      arcLiftPx: 16,
    };
  }
  if (t < 8.24) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: t >= 8.06 && t <= 8.18,
      hoverSelector: BTN_POINT.selector,
      anchorA: BTN_POINT,
      anchorB: BTN_POINT,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }
  if (t < 8.95) {
    return {
      opacity: lerp(0.96, 0.72, smootherstep(8.40, 8.95, t)),
      pointerBlend: 1.0 - smootherstep(8.35, 8.85, t),
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: BTN_POINT,
      anchorB: LIGHT,
      blend: smootherstep(8.24, 8.95, t),
      arcLiftPx: 18,
    };
  }
  if (t < 12.40) {
    return {
      opacity: 0.72,
      pointerBlend: 0.0,
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: LIGHT,
      anchorB: LIGHT,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }

  // Act 4 (12.40 - 17.60s): Dip to dock -> click Neon -> push Warmth to 6600K -> rise into room -> Neon strip glide
  if (t < 12.86) {
    return {
      opacity: lerp(0.72, 0.96, smootherstep(12.40, 12.75, t)),
      pointerBlend: smootherstep(12.50, 12.80, t),
      clickPulse,
      pressing: false,
      hoverSelector: t > 12.80 ? BTN_NEON.selector : null,
      anchorA: LIGHT,
      anchorB: BTN_NEON,
      blend: smootherstep(12.40, 12.86, t),
      arcLiftPx: 14,
    };
  }
  if (t < 12.98) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: t >= 12.88 && t <= 12.96,
      hoverSelector: BTN_NEON.selector,
      anchorA: BTN_NEON,
      anchorB: BTN_NEON,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }
  if (t < 13.15) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: BTN_NEON,
      anchorB: TEMP,
      blend: smootherstep(12.98, 13.15, t),
      arcLiftPx: 10,
    };
  }
  if (t < 13.56) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: t >= 13.15 && t <= 13.52,
      hoverSelector: null,
      anchorA: TEMP,
      anchorB: TEMP,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }
  if (t < 14.08) {
    return {
      opacity: lerp(0.96, 0.65, smootherstep(13.68, 14.08, t)),
      pointerBlend: 1.0 - smootherstep(13.65, 14.00, t),
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: TEMP,
      anchorB: LIGHT,
      blend: smootherstep(13.56, 14.08, t),
      arcLiftPx: 16,
    };
  }
  if (t < 17.60) {
    return {
      opacity: 0.65,
      pointerBlend: 0.0,
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: LIGHT,
      anchorB: LIGHT,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }

  // Act 5 (17.60 - 22.80s): Dip to dock -> click Storm -> glide softly away for midnight thunderstorm drama
  if (t < 18.04) {
    return {
      opacity: lerp(0.65, 0.96, smootherstep(17.60, 17.92, t)),
      pointerBlend: smootherstep(17.70, 17.98, t),
      clickPulse,
      pressing: false,
      hoverSelector: t > 17.98 ? BTN_STORM.selector : null,
      anchorA: LIGHT,
      anchorB: BTN_STORM,
      blend: smootherstep(17.60, 18.04, t),
      arcLiftPx: 14,
    };
  }
  if (t < 18.22) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: t >= 18.06 && t <= 18.18,
      hoverSelector: BTN_STORM.selector,
      anchorA: BTN_STORM,
      anchorB: BTN_STORM,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }
  if (t < 18.80) {
    return {
      opacity: lerp(0.96, 0.42, smootherstep(18.35, 18.80, t)),
      pointerBlend: 1.0 - smootherstep(18.32, 18.72, t),
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: BTN_STORM,
      anchorB: LIGHT,
      blend: smootherstep(18.22, 18.80, t),
      arcLiftPx: 16,
    };
  }
  if (t < 22.80) {
    return {
      opacity: 0.42,
      pointerBlend: 0.0,
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: LIGHT,
      anchorB: LIGHT,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }

  // Act 6 (22.80 - 27.60s): Wake dock -> click Spot -> Warmth 2650K -> click Depth Drift ON -> wide 2.5D sweep
  if (t < 23.15) {
    return {
      opacity: lerp(0.42, 0.96, smootherstep(22.80, 23.06, t)),
      pointerBlend: smootherstep(22.88, 23.12, t),
      clickPulse,
      pressing: false,
      hoverSelector: t > 23.10 ? BTN_SPOT.selector : null,
      anchorA: LIGHT,
      anchorB: BTN_SPOT,
      blend: smootherstep(22.80, 23.15, t),
      arcLiftPx: 14,
    };
  }
  if (t < 23.24) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: t >= 23.16 && t <= 23.23,
      hoverSelector: BTN_SPOT.selector,
      anchorA: BTN_SPOT,
      anchorB: BTN_SPOT,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }
  if (t < 23.36) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: BTN_SPOT,
      anchorB: TEMP,
      blend: smootherstep(23.24, 23.36, t),
      arcLiftPx: 10,
    };
  }
  if (t < 23.70) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: t >= 23.36 && t <= 23.70,
      hoverSelector: null,
      anchorA: TEMP,
      anchorB: TEMP,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }
  if (t < 23.86) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: false,
      hoverSelector: t > 23.82 ? BTN_DRIFT.selector : null,
      anchorA: TEMP,
      anchorB: BTN_DRIFT,
      blend: smootherstep(23.70, 23.86, t),
      arcLiftPx: 14,
    };
  }
  if (t < 24.00) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: t >= 23.86 && t <= 23.96,
      hoverSelector: BTN_DRIFT.selector,
      anchorA: BTN_DRIFT,
      anchorB: BTN_DRIFT,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }
  if (t < 24.50) {
    return {
      opacity: lerp(0.96, 0.85, smootherstep(24.12, 24.50, t)),
      pointerBlend: 1.0 - smootherstep(24.08, 24.44, t),
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: BTN_DRIFT,
      anchorB: LIGHT,
      blend: smootherstep(24.00, 24.50, t),
      arcLiftPx: 18,
    };
  }
  if (t < 27.60) {
    return {
      opacity: 0.85,
      pointerBlend: 0.0,
      clickPulse,
      pressing: false,
      hoverSelector: null,
      anchorA: LIGHT,
      anchorB: LIGHT,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }

  // Act 7 (27.60 - 30.00s): Wake dock -> click Cinema ON -> fade cursor softly away for warm hero closing arc
  if (t < 28.08) {
    return {
      opacity: lerp(0.85, 0.96, smootherstep(27.60, 27.95, t)),
      pointerBlend: smootherstep(27.70, 28.02, t),
      clickPulse,
      pressing: false,
      hoverSelector: t > 28.02 ? BTN_CINEMA.selector : null,
      anchorA: LIGHT,
      anchorB: BTN_CINEMA,
      blend: smootherstep(27.60, 28.08, t),
      arcLiftPx: 16,
    };
  }
  if (t < 28.26) {
    return {
      opacity: 0.96,
      pointerBlend: 1.0,
      clickPulse,
      pressing: t >= 28.10 && t <= 28.20,
      hoverSelector: BTN_CINEMA.selector,
      anchorA: BTN_CINEMA,
      anchorB: BTN_CINEMA,
      blend: 0.0,
      arcLiftPx: 0,
    };
  }
  return {
    opacity: 0.96 * (1.0 - smootherstep(28.55, 29.10, t)),
    pointerBlend: 1.0 - smootherstep(28.32, 28.75, t),
    clickPulse,
    pressing: false,
    hoverSelector: null,
    anchorA: BTN_CINEMA,
    anchorB: LIGHT,
    blend: smootherstep(28.26, 29.15, t),
    arcLiftPx: 16,
  };
}

export function evaluateCinema(rawTime, manifest, { reducedMotion = false } = {}) {
  const t = clamp(rawTime, 0, CINEMA_DURATION);
  const keyframes = buildCinemaKeyframes(manifest);
  const lightUv = evalSpline2D(keyframes, t, 0.04, 0.96, 0.06, 0.94);

  // Opening title: crisp over dark upper plaster 0..1.45s, smoothly fades out by 2.35s
  const titleOpacity = 1.0 - smootherstep(1.45, 2.35, t);
  const dockOpacity = evalDockOpacity(t);
  const kelvin = evalKelvin(t);
  const intensity = evalIntensity(t);

  // Active light mode & smooth Spot->Point crossfade
  let mode = 'spot';
  let spotPointBlend = 0.0;
  let lightZ = 1.08;

  if (t < 8.08) {
    mode = 'spot';
    spotPointBlend = 0.0;
    lightZ = 1.08;
  } else if (t < 12.90) {
    mode = 'point';
    spotPointBlend = smootherstep(8.08, 8.42, t);
    lightZ = lerp(1.08, 1.01, spotPointBlend);
  } else if (t < 18.08) {
    mode = 'neon';
    spotPointBlend = 0.0;
    lightZ = 1.02;
  } else if (t < 23.18) {
    mode = 'lightning';
    spotPointBlend = 0.0;
    lightZ = 1.00;
  } else {
    mode = 'spot';
    spotPointBlend = 0.0;
    lightZ = 1.08;
  }

  // Depth Drift 2.5D parallax (strictly disabled under reducedMotion)
  const parallaxEnabled = !reducedMotion && t >= 23.88;
  const parallaxStrength = parallaxEnabled ? smootherstep(23.88, 24.42, t) : 0.0;
  const parallaxOffset = parallaxEnabled
    ? evalSpline2D(PARALLAX_KEYFRAMES, t, -0.48, 0.48, -0.35, 0.35)
    : [0, 0];

  // Cinema auto-sweep toggle active in Act 7 finale
  const cinemaActive = t >= 28.12;

  const cursor = evalCursor(t);

  return {
    time: t,
    lightUv,
    lightZ,
    kelvin,
    intensity,
    mode,
    spotPointBlend,
    titleOpacity,
    dockOpacity,
    dockOpen: dockOpacity > 0.08,
    parallaxEnabled,
    parallaxStrength,
    parallaxOffset,
    cinemaActive,
    cursor,
  };
}
