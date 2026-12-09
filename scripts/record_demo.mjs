#!/usr/bin/env node
/**
 * Deterministic frame-by-frame 1920x1080 60fps MP4 demo recorder for ESCAPEMENT.
 *
 * Drives ?capture=1 via window.__setTime(t) for 1800 frames (30.0s @ 60fps)
 * using hardware ANGLE/EGL WebGL2 in headless Chromium, piping frames directly
 * to ffmpeg (H.264 High, yuv420p, CRF 20, +faststart) with optional AAC audio.
 *
 * Usage:
 *   flock /tmp/ai-inspo-50-render.lock node scripts/record_demo.mjs \
 *     --url http://127.0.0.1:8126 \
 *     --out demo/relight-lab.mp4 \
 *     --audio qa/escapement-ambient-30s.wav \
 *     --frames 1800 --fps 60 --crf 20
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';

const skillReq = createRequire('/home/artem/.gemini/config/skills/nano-banana-parallax/scripts/package.json');
const { chromium } = skillReq('playwright');

if (!process.env.TMPDIR) process.env.TMPDIR = '/tmp';

const GPU_ARGS = ['--use-gl=angle', '--use-angle=gl-egl', '--enable-webgl', '--ignore-gpu-blocklist'];
const SWIFTSHADER_ARGS = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
];

function parseCli(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      url: { type: 'string', default: 'http://127.0.0.1:8124' },
      out: { type: 'string', default: '/home/artem/.t3/projects/nbp-relight-lab/demo/relight-lab.mp4' },
      audio: { type: 'string', default: '' },
      width: { type: 'string', default: '1920' },
      height: { type: 'string', default: '1080' },
      fps: { type: 'string', default: '60' },
      frames: { type: 'string', default: '1800' },
      crf: { type: 'string', default: '20' },
      preset: { type: 'string', default: 'medium' },
      format: { type: 'string', default: 'jpeg' },
      quality: { type: 'string', default: '97' },
      raf: { type: 'boolean', default: true },
      swiftshader: { type: 'boolean', default: false },
    },
    strict: true,
  });
  return {
    url: values.url.replace(/\/+$/, ''),
    out: path.resolve(values.out),
    audio: values.audio ? path.resolve(values.audio) : '',
    width: Number(values.width),
    height: Number(values.height),
    fps: Number(values.fps),
    frames: Number(values.frames),
    crf: String(values.crf),
    preset: String(values.preset),
    format: values.format === 'png' ? 'png' : 'jpeg',
    quality: Number(values.quality),
    waitRaf: values.raf,
    swiftshader: values.swiftshader,
  };
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  await fsp.mkdir(path.dirname(opts.out), { recursive: true });

  const captureUrl = new URL(opts.url);
  captureUrl.searchParams.set('capture', '1');

  console.log(`Recording ESCAPEMENT demo -> ${opts.out}`);
  console.log(`  Source: ${captureUrl.toString()}`);
  console.log(`  Video:  ${opts.width}x${opts.height} @ ${opts.fps}fps, ${opts.frames} frames (${(opts.frames / opts.fps).toFixed(2)}s)`);
  console.log(`  Pipe:   ${opts.format}${opts.format === 'jpeg' ? ` (q=${opts.quality})` : ''}, crf=${opts.crf}, preset=${opts.preset}`);
  if (opts.audio) console.log(`  Audio:  ${opts.audio}`);

  const browser = await chromium.launch({
    headless: true,
    args: opts.swiftshader ? SWIFTSHADER_ARGS : GPU_ARGS,
  });

  const ffArgs = [
    '-y',
    '-loglevel', 'warning',
    '-f', 'image2pipe',
    '-vcodec', opts.format === 'png' ? 'png' : 'mjpeg',
    '-framerate', String(opts.fps),
    '-i', 'pipe:0',
  ];

  if (opts.audio) {
    if (!fs.existsSync(opts.audio)) {
      await browser.close();
      throw new Error(`Audio file not found: ${opts.audio}`);
    }
    ffArgs.push('-i', opts.audio);
  }

  ffArgs.push(
    '-map', '0:v:0',
    '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv',
    '-c:v', 'libx264',
    '-profile:v', 'high',
    '-level:v', '4.2',
    '-pix_fmt', 'yuv420p',
    '-color_range', 'tv',
    '-colorspace', 'bt709',
    '-color_primaries', 'bt709',
    '-color_trc', 'bt709',
    '-crf', opts.crf,
    '-preset', opts.preset,
    '-r', String(opts.fps),
    '-movflags', '+faststart'
  );

  if (opts.audio) {
    ffArgs.push(
      '-map', '1:a:0',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '48000',
      '-ac', '2',
      '-shortest'
    );
  }

  ffArgs.push(opts.out);

  let ffmpeg;
  const pageErrors = [];
  const consoleErrors = [];

  try {
    const context = await browser.newContext({
      viewport: { width: opts.width, height: opts.height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });

    const resp = await page.goto(captureUrl.toString(), { waitUntil: 'networkidle', timeout: 30000 });
    if (!resp || !resp.ok()) {
      throw new Error(`HTTP ${resp ? resp.status() : 'no-response'} for ${captureUrl.toString()}`);
    }

    await page.waitForSelector('#screenshot-ready', { state: 'attached', timeout: 30000 });
    await page.evaluate(() => document.fonts.ready);

    const hasHook = await page.evaluate(() => typeof window.__setTime === 'function');
    if (!hasHook) {
      throw new Error('window.__setTime is missing on capture page');
    }

    // Warm up frame 0 & shaders
    await page.evaluate(() => {
      window.__setTime(0);
    });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    const cdp = await context.newCDPSession(page);

    ffmpeg = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'inherit', 'inherit'] });
    let ffClosed = false;
    const ffExitPromise = new Promise((resolve, reject) => {
      ffmpeg.on('error', reject);
      ffmpeg.on('close', (code) => {
        ffClosed = true;
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited with code ${code}`));
      });
    });

    const tStart = Date.now();
    for (let frame = 0; frame < opts.frames; frame++) {
      const t = frame / opts.fps;
      if (opts.waitRaf) {
        await page.evaluate((time) => new Promise((resolve) => {
          window.__setTime(time);
          requestAnimationFrame(() => resolve());
        }), t);
      } else {
        await page.evaluate((time) => {
          window.__setTime(time);
        }, t);
      }

      const captureParams = opts.format === 'png'
        ? { format: 'png', fromSurface: true }
        : { format: 'jpeg', quality: opts.quality, fromSurface: true };

      const { data } = await cdp.send('Page.captureScreenshot', captureParams);
      const buf = Buffer.from(data, 'base64');

      if (ffClosed) throw new Error('ffmpeg exited prematurely while piping frames');
      if (!ffmpeg.stdin.write(buf)) {
        await once(ffmpeg.stdin, 'drain');
      }

      if ((frame + 1) % 120 === 0 || frame + 1 === opts.frames) {
        const elapsed = (Date.now() - tStart) / 1000;
        const rate = (frame + 1) / elapsed;
        const rem = (opts.frames - (frame + 1)) / Math.max(rate, 0.01);
        console.log(
          `  [${String(frame + 1).padStart(4, ' ')}/${opts.frames}] t=${t.toFixed(2)}s | ` +
          `${rate.toFixed(1)} fps capture | elapsed ${elapsed.toFixed(1)}s | ETA ${rem.toFixed(1)}s`
        );
      }
    }

    ffmpeg.stdin.end();
    await ffExitPromise;

    if (pageErrors.length > 0 || consoleErrors.length > 0) {
      throw new Error(`Runtime errors during capture: pageErrors=${JSON.stringify(pageErrors)}, consoleErrors=${JSON.stringify(consoleErrors)}`);
    }

    const stat = await fsp.stat(opts.out);
    const mb = stat.size / (1024 * 1024);
    const totalSec = (Date.now() - tStart) / 1000;
    console.log(`Done! ${opts.out} (${mb.toFixed(2)} MB) captured + encoded in ${totalSec.toFixed(1)}s.`);
  } finally {
    if (ffmpeg && !ffmpeg.killed) {
      try { ffmpeg.stdin.end(); } catch {}
    }
    await browser.close();
  }
}

main().catch((err) => {
  console.error(`record_demo error: ${err.stack || err.message}`);
  process.exit(1);
});
