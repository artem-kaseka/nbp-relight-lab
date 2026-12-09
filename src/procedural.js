/**
 * Deterministic procedural placeholder textures for the abandoned watchmaker's workshop.
 * Used automatically only when assets/manifest.json has not yet been generated.
 * Purely hash-seeded with zero nondeterministic RNG or wall-clock calls.
 */

function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function createCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function depthBufferToNormalCanvas(depth, w, h, strength = 6.0) {
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;

  for (let y = 0; y < h; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(w - 1, x + 1);
      const dx = (depth[y * w + xp] - depth[y * w + xm]) * strength;
      const dy = (depth[yp * w + x] - depth[ym * w + x]) * strength;
      let nx = -dx;
      // OpenGL tangent-space convention: +Y green points upward
      let ny = dy;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const idx = (y * w + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function depthBufferToGrayCanvas(depth, w, h) {
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let i = 0; i < w * h; i++) {
    const v = Math.round(clamp01(depth[i]) * 255);
    d[i * 4] = v;
    d[i * 4 + 1] = v;
    d[i * 4 + 2] = v;
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function drawGear(ctx, cx, cy, outerR, teeth, fill, stroke) {
  ctx.save();
  ctx.beginPath();
  const innerR = outerR * 0.78;
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i * Math.PI) / teeth;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1.5, outerR * 0.06);
    ctx.stroke();
  }
  // Cutout inner hub
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(cx, cy, outerR * 0.26, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function buildProceduralAssets() {
  const W = 960;
  const H = 540;

  // --- 1. Z-SCENE ---
  const sceneAlbedo = createCanvas(W, H);
  const sCtx = sceneAlbedo.getContext('2d');

  // Flat dim moody base brick/plaster wall
  sCtx.fillStyle = '#2c2724';
  sCtx.fillRect(0, 0, W, H);

  // Subtle brick mortar courses across lower & mid wall, calmer plaster in upper title pocket
  for (let row = 0; row < 28; row++) {
    const y = Math.round(row * 14);
    const offset = (row % 2) * 24;
    for (let col = -1; col < 22; col++) {
      const x = col * 48 + offset;
      const n = hash2(col * 3.1, row * 7.3);
      const pocketFade = y < 175 && x > 260 && x < 740 ? 0.35 : 1.0;
      const shade = Math.round(36 + n * 20 * pocketFade);
      sCtx.fillStyle = `rgb(${shade + 10}, ${shade + 4}, ${shade})`;
      sCtx.fillRect(x + 2, y + 2, 44, 10);
    }
  }

  // Calm dark aged plaster pocket in upper-center/upper-right for opening title
  const pocketGrad = sCtx.createRadialGradient(W * 0.54, H * 0.17, 20, W * 0.54, H * 0.17, 280);
  pocketGrad.addColorStop(0, 'rgba(26, 25, 29, 0.85)');
  pocketGrad.addColorStop(1, 'rgba(26, 25, 29, 0)');
  sCtx.fillStyle = pocketGrad;
  sCtx.fillRect(220, 0, 560, 210);

  // Left leaded storm window recess
  const winX = 48;
  const winY = 74;
  const winW = 166;
  const winH = 264;
  sCtx.fillStyle = '#182130';
  sCtx.fillRect(winX, winY, winW, winH);
  // Window timber frame & leaded mullions
  sCtx.strokeStyle = '#332922';
  sCtx.lineWidth = 10;
  sCtx.strokeRect(winX, winY, winW, winH);
  sCtx.lineWidth = 5;
  for (let i = 1; i < 3; i++) {
    sCtx.beginPath();
    sCtx.moveTo(winX + (winW * i) / 3, winY);
    sCtx.lineTo(winX + (winW * i) / 3, winY + winH);
    sCtx.stroke();
  }
  for (let j = 1; j < 4; j++) {
    sCtx.beginPath();
    sCtx.moveTo(winX, winY + (winH * j) / 4);
    sCtx.lineTo(winX + winW, winY + (winH * j) / 4);
    sCtx.stroke();
  }

  // Back wall timber shelves
  sCtx.fillStyle = '#3d2d22';
  sCtx.fillRect(250, 224, 660, 14);
  sCtx.fillRect(250, 310, 660, 14);

  // Wall clocks on rear wall
  const wallClocks = [
    { x: 350, y: 174, r: 34 },
    { x: 465, y: 162, r: 40 },
    { x: 640, y: 182, r: 30 },
    { x: 785, y: 170, r: 36 },
  ];
  for (const wc of wallClocks) {
    sCtx.fillStyle = '#5c4629';
    sCtx.beginPath();
    sCtx.arc(wc.x, wc.y, wc.r, 0, Math.PI * 2);
    sCtx.fill();
    sCtx.fillStyle = '#b9ad94';
    sCtx.beginPath();
    sCtx.arc(wc.x, wc.y, wc.r * 0.78, 0, Math.PI * 2);
    sCtx.fill();
    sCtx.strokeStyle = '#2b241d';
    sCtx.lineWidth = 2.5;
    sCtx.beginPath();
    sCtx.moveTo(wc.x, wc.y);
    sCtx.lineTo(wc.x + wc.r * 0.4, wc.y - wc.r * 0.3);
    sCtx.moveTo(wc.x, wc.y);
    sCtx.lineTo(wc.x - wc.r * 0.25, wc.y + wc.r * 0.45);
    sCtx.stroke();
  }

  // Shelf bottles & brass weights
  for (let i = 0; i < 9; i++) {
    const bx = 285 + i * 68;
    const bh = 38 + (i % 3) * 14;
    sCtx.fillStyle = i % 2 === 0 ? '#7b6236' : '#4a646e';
    sCtx.fillRect(bx, 224 - bh, 22, bh);
  }

  // Scarred oak workbench across lower third
  const benchY = 342;
  sCtx.fillStyle = '#4a3626';
  sCtx.fillRect(0, benchY, W, H - benchY);
  sCtx.fillStyle = '#38271b';
  sCtx.fillRect(0, benchY + 128, W, H - (benchY + 128));
  for (let g = 0; g < 18; g++) {
    sCtx.fillStyle = 'rgba(28, 19, 13, 0.35)';
    sCtx.fillRect(0, benchY + g * 8, W, 2);
  }

  // Brass watch gears & calipers on workbench
  drawGear(sCtx, 430, 392, 34, 14, '#a88446', '#735728');
  drawGear(sCtx, 488, 408, 26, 12, '#c09a54', '#7e602c');
  drawGear(sCtx, 382, 424, 20, 10, '#8e6d36', '#5c441e');
  drawGear(sCtx, 540, 386, 22, 11, '#b58f4d', '#6d5125');
  drawGear(sCtx, 285, 412, 24, 12, '#99773f', '#634b24');

  // Brass celestial armillary globe on mid-right bench
  sCtx.strokeStyle = '#b48d4a';
  sCtx.lineWidth = 4;
  sCtx.beginPath();
  sCtx.arc(782, 312, 48, 0, Math.PI * 2);
  sCtx.stroke();
  sCtx.beginPath();
  sCtx.ellipse(782, 312, 48, 18, 0.4, 0, Math.PI * 2);
  sCtx.stroke();
  sCtx.beginPath();
  sCtx.ellipse(782, 312, 18, 48, -0.35, 0, Math.PI * 2);
  sCtx.stroke();

  // Compute scene depth + material buffers
  const sceneDepthArr = new Float32Array(W * H);
  const sceneMat = createCanvas(W, H);
  const mCtx = sceneMat.getContext('2d');
  const mImg = mCtx.createImageData(W, H);
  const md = mImg.data;
  const sData = sCtx.getImageData(0, 0, W, H).data;

  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const i = y * W + x;
      const r = sData[i * 4] / 255;
      const g = sData[i * 4 + 1] / 255;
      const b = sData[i * 4 + 2] / 255;
      const lum = r * 0.3 + g * 0.59 + b * 0.11;

      // Base room depth: back wall ~0.18, shelves ~0.34, workbench slopes 0.55 -> 0.92
      let d = 0.16 + 0.04 * smoothNoise(x * 0.06, y * 0.06);
      let ao = 0.86;
      let rough = 0.82;
      let metal = 0.08;
      let winMask = 0.0;

      // Window recess (deepest)
      if (x > winX + 6 && x < winX + winW - 6 && y > winY + 6 && y < winY + winH - 6) {
        const mullionX = Math.abs(((x - winX) % (winW / 3)) - 0) < 4;
        const mullionY = Math.abs(((y - winY) % (winH / 4)) - 0) < 4;
        if (!mullionX && !mullionY) {
          d = 0.06;
          rough = 0.12;
          metal = 0.12;
          winMask = 1.0;
        } else {
          d = 0.24;
          rough = 0.72;
        }
      }

      // Wall clocks bump out from wall
      for (const wc of wallClocks) {
        const dist = Math.hypot(x - wc.x, y - wc.y);
        if (dist < wc.r) {
          d = Math.max(d, 0.34 + 0.08 * Math.sqrt(Math.max(0, 1 - (dist / wc.r) ** 2)));
          rough = dist > wc.r * 0.76 ? 0.28 : 0.62;
          metal = dist > wc.r * 0.76 ? 0.82 : 0.1;
        }
      }

      // Shelves protrude
      if ((y >= 220 && y <= 240 && x >= 248 && x <= 912) || (y >= 306 && y <= 326 && x >= 248 && x <= 912)) {
        d = Math.max(d, 0.42);
        rough = 0.74;
      }

      // Workbench top slopes forward
      if (y >= benchY) {
        const bt = (y - benchY) / (H - benchY);
        d = Math.max(d, 0.52 + bt * 0.40);
        rough = 0.64;
        if (y < benchY + 12) ao = 0.65;
      }

      // Brass detection on scene (gears, armillary globe)
      const isWarmBrass = r > b * 1.35 && r > 0.35 && g > 0.25;
      if (isWarmBrass) {
        d = Math.min(0.96, d + 0.09);
        rough = 0.24;
        metal = 0.86;
      }

      // Micro relief from luminance
      d = clamp01(d + (lum - 0.25) * 0.08);
      sceneDepthArr[i] = d;

      md[i * 4] = Math.round(clamp01(ao) * 255);
      md[i * 4 + 1] = Math.round(clamp01(rough) * 255);
      md[i * 4 + 2] = Math.round(clamp01(metal) * 255);
      md[i * 4 + 3] = Math.round(clamp01(winMask) * 255);
    }
  }
  mCtx.putImageData(mImg, 0, 0);

  const sceneDepth = depthBufferToGrayCanvas(sceneDepthArr, W, H);
  const sceneNormal = depthBufferToNormalCanvas(sceneDepthArr, W, H, 10.0);

  // --- 2. Z-MID (Bottom-right grounded skeleton clock + tall glass jar) ---
  const midAlbedo = createCanvas(W, H);
  const midCtx = midAlbedo.getContext('2d');
  // Tall glass specimen jar (semi-transparent glass body + solid brass lid & interior gears)
  midCtx.fillStyle = 'rgba(130, 152, 162, 0.32)';
  midCtx.beginPath();
  midCtx.roundRect(626, 266, 74, 190, [22, 22, 6, 6]);
  midCtx.fill();
  midCtx.strokeStyle = 'rgba(198, 212, 218, 0.75)';
  midCtx.lineWidth = 3;
  midCtx.stroke();
  midCtx.fillStyle = '#9c793e';
  midCtx.fillRect(634, 250, 58, 18);
  drawGear(midCtx, 662, 370, 20, 10, '#ad8644', '#6c5124');
  drawGear(midCtx, 654, 412, 16, 9, '#c49d56', '#7b5d2b');

  // Open-gear antique brass skeleton table clock anchored at bottom-right
  midCtx.fillStyle = '#523b22';
  midCtx.fillRect(692, 466, 218, 74);
  midCtx.strokeStyle = '#b9924c';
  midCtx.lineWidth = 10;
  midCtx.beginPath();
  midCtx.moveTo(726, 470);
  midCtx.lineTo(758, 294);
  midCtx.lineTo(846, 294);
  midCtx.lineTo(878, 470);
  midCtx.stroke();
  // Clock ring & exposed gears
  midCtx.strokeStyle = '#cda760';
  midCtx.lineWidth = 9;
  midCtx.beginPath();
  midCtx.arc(802, 344, 66, 0, Math.PI * 2);
  midCtx.stroke();
  drawGear(midCtx, 802, 348, 42, 16, '#b7904b', '#6d5225');
  drawGear(midCtx, 772, 408, 30, 12, '#c8a159', '#7d5f2d');
  drawGear(midCtx, 834, 408, 26, 12, '#a37e3f', '#644b21');

  const midData = midCtx.getImageData(0, 0, W, H).data;
  const midDepthArr = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const a = midData[i * 4 + 3] / 255;
      if (a > 0.02) {
        const lum = (midData[i * 4] * 0.3 + midData[i * 4 + 1] * 0.59 + midData[i * 4 + 2] * 0.11) / 255;
        const radial = 1.0 - clamp01(Math.hypot((x - 796) / 140, (y - 385) / 160));
        midDepthArr[i] = clamp01(0.28 + radial * 0.45 + lum * 0.22);
      }
    }
  }
  const midDepth = depthBufferToGrayCanvas(midDepthArr, W, H);
  const midNormal = depthBufferToNormalCanvas(midDepthArr, W, H, 8.0);

  // --- 3. Z-NEAR (Hanging antique brass pendulums & weights along top-left & top-right flanks) ---
  const nearAlbedo = createCanvas(W, H);
  const nCtx = nearAlbedo.getContext('2d');

  const pendulums = [
    { x: 112, y: 215, r: 44, rodW: 7 },
    { x: 192, y: 142, r: 28, rodW: 5 },
    { x: 868, y: 196, r: 40, rodW: 7 },
    { x: 922, y: 120, r: 24, rodW: 5 },
  ];
  for (const p of pendulums) {
    nCtx.fillStyle = '#6f552c';
    nCtx.fillRect(p.x - p.rodW / 2, 0, p.rodW, p.y);
    const g = nCtx.createRadialGradient(p.x - p.r * 0.25, p.y - p.r * 0.25, 3, p.x, p.y, p.r);
    g.addColorStop(0, '#c8a25b');
    g.addColorStop(0.65, '#967238');
    g.addColorStop(1, '#58411f');
    nCtx.fillStyle = g;
    nCtx.beginPath();
    nCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    nCtx.fill();
    nCtx.strokeStyle = '#3f2e16';
    nCtx.lineWidth = 3;
    nCtx.stroke();
  }

  // Hanging iron weight on outer-left
  nCtx.fillStyle = '#4e4842';
  nCtx.fillRect(36, 0, 5, 165);
  nCtx.fillStyle = '#3d3935';
  nCtx.beginPath();
  nCtx.roundRect(18, 160, 40, 118, 10);
  nCtx.fill();

  const nearData = nCtx.getImageData(0, 0, W, H).data;
  const nearDepthArr = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const a = nearData[i * 4 + 3] / 255;
      if (a > 0.02) {
        let hVal = 0.45;
        for (const p of pendulums) {
          const dist = Math.hypot(x - p.x, y - p.y);
          if (dist < p.r) {
            hVal = Math.max(hVal, 0.35 + 0.62 * Math.sqrt(Math.max(0, 1 - (dist / p.r) ** 2)));
          }
        }
        nearDepthArr[i] = clamp01(hVal);
      }
    }
  }
  const nearDepth = depthBufferToGrayCanvas(nearDepthArr, W, H);
  const nearNormal = depthBufferToNormalCanvas(nearDepthArr, W, H, 9.0);

  return {
    scene: { albedo: sceneAlbedo, depth: sceneDepth, normal: sceneNormal, material: sceneMat },
    mid: { albedo: midAlbedo, depth: midDepth, normal: midNormal },
    near: { albedo: nearAlbedo, depth: nearDepth, normal: nearNormal },
  };
}
