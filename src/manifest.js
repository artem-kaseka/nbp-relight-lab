/**
 * Manifest loader with resilient schema normalization and procedural fallback.
 * Reads assets/manifest.json when present; otherwise signals procedural mode.
 */

export const DEFAULT_MANIFEST = {
  procedural: true,
  aspect: 16 / 9,
  zRanges: {
    scene: [0.04, 0.56],
    mid: [0.56, 0.80],
    near: [0.80, 0.98],
  },
  titlePocket: {
    x0: 0.30,
    y0: 0.05,
    x1: 0.76,
    y1: 0.30,
  },
  landmarks: {
    window: [0.14, 0.42],
    hangingClocks: [0.46, 0.29],
    workbenchGears: [0.48, 0.68],
    skeletonClock: [0.76, 0.72],
    glassJars: [0.68, 0.62],
    globe: [0.82, 0.56],
    nearPendulum: [0.16, 0.28],
  },
  layers: {
    scene: {
      albedo: './assets/layers/scene-albedo.webp',
      depth: './assets/layers/scene-depth.png',
      normal: './assets/layers/scene-normal.png',
      material: './assets/layers/scene-material.png',
    },
    mid: {
      albedo: './assets/layers/mid-albedo.webp',
      depth: './assets/layers/mid-depth.png',
      normal: './assets/layers/mid-normal.png',
    },
    near: {
      albedo: './assets/layers/near-albedo.webp',
      depth: './assets/layers/near-depth.png',
      normal: './assets/layers/near-normal.png',
    },
  },
  tuning: {
    depthScale: 0.82,
    normalStrength: 1.0,
    normalYSign: -1.0,
    shadowStrength: 0.94,
    ambientLift: 1.0,
  },
};

function resolveAssetPath(p) {
  if (!p || typeof p !== 'string') return null;
  if (p.startsWith('./') || p.startsWith('/')) return p;
  if (p.startsWith('assets/')) return `./${p}`;
  return `./assets/layers/${p}`;
}

function readRange(obj, fallback) {
  if (Array.isArray(obj) && obj.length === 2) {
    const a = Number(obj[0]);
    const b = Number(obj[1]);
    if (Number.isFinite(a) && Number.isFinite(b) && b > a) return [a, b];
  }
  if (obj && typeof obj === 'object') {
    const a = Number(obj.min ?? obj.zMin ?? obj.near ?? obj.start);
    const b = Number(obj.max ?? obj.zMax ?? obj.far ?? obj.end);
    if (Number.isFinite(a) && Number.isFinite(b) && b > a) return [a, b];
  }
  return fallback;
}

function readPoint(pt, fallback) {
  if (Array.isArray(pt) && pt.length >= 2) {
    const u = Number(pt[0]);
    const v = Number(pt[1]);
    if (Number.isFinite(u) && Number.isFinite(v)) return [u, v];
  }
  if (pt && typeof pt === 'object') {
    const u = Number(pt.u ?? pt.x);
    const v = Number(pt.v ?? pt.y);
    if (Number.isFinite(u) && Number.isFinite(v)) return [u, v];
  }
  return fallback;
}

function readBox(box, fallback) {
  if (!box || typeof box !== 'object') return fallback;
  const x0 = Number(box.x0 ?? box.left ?? box.u0);
  const y0 = Number(box.y0 ?? box.top ?? box.v0);
  const x1 = Number(box.x1 ?? box.right ?? box.u1);
  const y1 = Number(box.y1 ?? box.bottom ?? box.v1);
  if ([x0, y0, x1, y1].every(Number.isFinite) && x1 > x0 && y1 > y0) {
    return { x0, y0, x1, y1 };
  }
  return fallback;
}

function normalizeManifest(raw) {
  const m = structuredClone(DEFAULT_MANIFEST);
  m.procedural = false;

  if (raw.width && raw.height) {
    m.aspect = Number(raw.width) / Number(raw.height);
  } else if (raw.aspect) {
    m.aspect = Number(raw.aspect);
  }

  const rawLayers = raw.layers || raw.assets || {};
  const sceneL = rawLayers.scene || rawLayers['z-scene'] || raw.scene || {};
  const midL = rawLayers.mid || rawLayers['z-mid'] || raw.mid || {};
  const nearL = rawLayers.near || rawLayers['z-near'] || raw.near || {};

  m.layers.scene = {
    albedo: resolveAssetPath(sceneL.albedo || sceneL.color || raw.sceneAlbedo) || m.layers.scene.albedo,
    depth: resolveAssetPath(sceneL.depth || raw.sceneDepth) || m.layers.scene.depth,
    normal: resolveAssetPath(sceneL.normal || raw.sceneNormal) || m.layers.scene.normal,
    material: resolveAssetPath(sceneL.material || raw.sceneMaterial) || m.layers.scene.material,
  };
  m.layers.mid = {
    albedo: resolveAssetPath(midL.albedo || midL.color || raw.midAlbedo) || m.layers.mid.albedo,
    depth: resolveAssetPath(midL.depth || raw.midDepth) || m.layers.mid.depth,
    normal: resolveAssetPath(midL.normal || raw.midNormal) || m.layers.mid.normal,
  };
  m.layers.near = {
    albedo: resolveAssetPath(nearL.albedo || nearL.color || raw.nearAlbedo) || m.layers.near.albedo,
    depth: resolveAssetPath(nearL.depth || raw.nearDepth) || m.layers.near.depth,
    normal: resolveAssetPath(nearL.normal || raw.nearNormal) || m.layers.near.normal,
  };

  const zSrc = raw.zRanges || raw.z_ranges || raw.depthRanges || {};
  m.zRanges.scene = readRange(zSrc.scene || zSrc['z-scene'] || sceneL.zRange || sceneL.z_range, m.zRanges.scene);
  m.zRanges.mid = readRange(zSrc.mid || zSrc['z-mid'] || midL.zRange || midL.z_range, m.zRanges.mid);
  m.zRanges.near = readRange(zSrc.near || zSrc['z-near'] || nearL.zRange || nearL.z_range, m.zRanges.near);

  m.titlePocket = readBox(raw.titlePocket || raw.title_pocket || raw.calmPocket, m.titlePocket);

  const lm = raw.landmarks || {};
  for (const key of Object.keys(m.landmarks)) {
    const snake = key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
    if (lm[key] !== undefined || lm[snake] !== undefined) {
      m.landmarks[key] = readPoint(lm[key] ?? lm[snake], m.landmarks[key]);
    }
  }

  if (raw.tuning && typeof raw.tuning === 'object') {
    Object.assign(m.tuning, raw.tuning);
  }

  // Convert standard OpenGL +Y-up normal maps into top-down UV screen space (-Y is up)
  if (raw.normalConvention === 'opengl_y_up') {
    m.tuning.normalYSign = -1.0;
  } else if (raw.normalConvention === 'directx_y_down') {
    m.tuning.normalYSign = 1.0;
  }

  return m;
}

export async function loadManifest() {
  try {
    const res = await fetch('./assets/manifest.json', { cache: 'no-cache' });
    if (!res.ok) {
      return structuredClone(DEFAULT_MANIFEST);
    }
    const raw = await res.json();
    return normalizeManifest(raw);
  } catch {
    return structuredClone(DEFAULT_MANIFEST);
  }
}
