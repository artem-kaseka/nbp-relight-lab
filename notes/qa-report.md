# ESCAPEMENT (nbp-relight-lab) - 30s All-Functions Showcase QA & Demo Video Report

## 1. Executive Summary

- **Overall Status:** **PASS (100% Green)** across asset audit, multi-viewport live WebGL2 QA, WCAG 2.1 pixel-contrast audits (desktop + mobile + open dock + capture stops), virtual demo cursor verification, reduced-motion verification, WebGL2 fallback verification, static hygiene audit, synced 30.00s theatrical soundscape synthesis, and 1080p60 MP4 demo recording & frame-by-frame visual inspection.
- **Hardware WebGL2 Renderer:** `ANGLE (AMD, AMD Radeon 780M Graphics (radeonsi phoenix ACO), OpenGL ES 3.2)` via headless Chromium flags `--use-gl=angle --use-angle=gl-egl --enable-webgl --ignore-gpu-blocklist` (`TMPDIR=/tmp`).
- **30s Showcase QA Iterations:** 2 passes. Pass 1 verified all 7 acts, Neon foreground occlusion, Storm lightning surge, Depth Drift 2.5D parallax separation, and dead-center virtual cursor alignment, and caught 1 mobile active-pill `p15` contrast issue (`mobile390_dock` `Mode: Neon` `p15=3.15:1` caused by bright border alpha inside compact 29px pill). `@showcase-eng` patched active pill styling cleanly in `#28`, and Pass 2 passed **10/10 skill + 12/12 comprehensive WCAG contrast audits** (`mobile390_dock` `Mode: Neon` `p15=5.36:1`, `med=13.08:1`) with `0` total errors before recording `demo/relight-lab.mp4`.

---

## 2. Asset & Map Audit (`assets/layers/` & `assets/manifest.json`)

- **Total production assets:** 10 unified `1920x1080` maps (`9.43 MB` total), audited via `qa/audit_assets.mjs`, `layer_pipeline.mjs inspect-alpha`, and full visual inspection:
  - `scene-albedo.webp` (349.8 KB), `scene-depth.png` (720.9 KB, `[0.05..0.95]`), `scene-normal.png` (3,613.0 KB, OpenGL Z+), `scene-material.png` (3,363.8 KB, pixel-exact 12-pane Window Rain Mask covering `5.99%`).
  - `mid-albedo.webp` (102.6 KB, `88.8%` transparent, anchored `left/right/bottom`, `0.000%` green spill), `mid-depth.png` (253.6 KB), `mid-normal.png` (697.8 KB).
  - `near-albedo.webp` (49.2 KB, `94.0%` transparent, anchored `right/top`, `0.000%` green spill), `near-depth.png` (136.9 KB), `near-normal.png` (367.5 KB).

---

## 3. Site & 30s Showcase QA Results (Pass 2 - Final Build)

### 3.1 Canonical Skill Runner (`qa_capture.mjs`)
- **Command:** `TMPDIR=/tmp node /home/artem/.gemini/config/skills/nano-banana-parallax/scripts/qa_capture.mjs --url http://127.0.0.1:8126 --out-dir qa/skill-captures-30s --chapters "0.00,0.31,0.65,0.82,0.97" --reduced-motion-p "0.00,0.65,0.97"`
- **Result:** **18/18 captures**, **10/10 desktop WCAG pixel-contrast audits PASSED**, **0 runtime/asset errors**.
  - `1440x900` arrival (`p=0.00`): Title `ESCAPEMENT` `16.43:1` (std `0.07`), Subtitle `14.92:1` (std `0.12`), Controls toggle `15.75:1` (std `0.06`).
  - `1366x768` arrival (`p=0.00`): Title `16.48:1` (std `0.06`), Subtitle `14.94:1` (std `0.12`), Controls toggle `15.75:1` (std `0.07`).
  - Virtual demo cursor confirmed strictly hidden (`display: none`) in `?screenshot=1` and normal interactive browsing.

### 3.2 Comprehensive Runner (`qa/run_qa.mjs`)
- **Result:** **20/20 captures**, **12/12 WCAG pixel-contrast audits PASSED** across `1920x1080`, `1440x900`, `1366x768`, `390x844` mobile portrait (arrival & open dock), `?capture=1` opening title (`t=0.4s`), `1800K` candle dock (`t=4.2s`), `7500K` moonlight dock (`t=5.5s`), and `?reducedMotion=1`, with **0 total errors**.
  - Active brass pill contrast after `#28` fix: `desk1080_dock` `Mode: Neon` `med=13.08:1` (`p15=5.44:1`), `mobile390_dock` `Mode: Neon` `med=13.08:1` (`p15=5.36:1`, all 9 mobile dock controls `12.99:1..14.07:1`).
- **Network & Runtime Hygiene:** `0` console errors, `0` page errors, `0` failed requests, `0` external requests (100% self-contained local static bundle).
- **Layout Overflow:** `0 px` horizontal overflow across `1920x1080`, `1440x900`, `1366x768`, and `390x844`.
- **30s Timeline Responsiveness (`?capture=1` via `window.__setTime(t)`):** Consecutive mean absolute pixel diffs `9.15` to `49.60` across all 11 stops (`0.4s` through `29.4s`).
- **Interactive Modes (`1`-`4` keys):** Verified distinct rendering for `Spot`, `Point` (`MAD 12.71`), `Neon` (`MAD 26.72`), and `Storm` (`MAD 23.47`).
- **Reduced Motion (`?reducedMotion=1` + `prefers-reduced-motion: reduce`):** Storm mode 180ms frame delta = **`0.424`** (zero strobe/flicker, parallax disabled cleanly).
- **WebGL2 Fallback:** Intercepting `getContext('webgl2') -> null` renders clean styled fallback message with `0` page errors.
- **Static Code & Copy Audit:** `0` issues across `index.html`, `styles.css`, and all `src/*.js` modules (zero em/en-dashes, pure `#000000`/`#ffffff`, external URLs, `Date.now()`/`Math.random()`, or cliché copy).

### 3.3 Dedicated 7-Act Showcase Visual & Alignment Audit (`qa/inspect_showcase.mjs`)
- Visually inspected all 14 full-res `1920x1080` captures + four `1:1` dock/cursor alignment crops (`4.20s`, `5.50s`, `6.50s`, `28.12s`):
  - **Act 1 (`0.40s`, `2.10s`):** Crisp `ESCAPEMENT` title fades smoothly into dynamic warm `2900K` figure-eight shadow sweep.
  - **Act 2 (`4.20s`, `5.50s`, `6.50s`):** Virtual pointer lands dead-center on Warmth thumb (`1800K` molten candle amber & `7500K` silver-blue moonlight) and Beam thumb (`0.52` tight spyglass pin-spot on glass cloche & workbench).
  - **Act 3 (`11.70s`):** Warm `3300K` Point lantern swoops near twin brass pendulums & iron teardrop weight casting 360-degree radial shadows across brick & clocks; dock cleanly hidden.
  - **Act 4 (`14.95s`, `16.85s`):** Glowing cool-white tilted Neon strip passes cleanly **BEHIND** both the right `z-near` sunburst pendulum (`14.95s`) and left `z-near` twin brass pendulums & iron teardrop weight (`16.85s`), with crisp elongated specular streaks and zero halo bleed.
  - **Act 5 (`19.00s` -> `19.98s`, `22.30s`):** Brooding midnight rain (`meanL 34.72`) erupts into main lightning flash peak (`meanL 81.54`, `+46.82` luminance surge) ripping raking storm shadows rightward across the workshop, followed by the `22.30s` distant sheet flash.
  - **Act 6 (`25.05s` vs `26.55s`):** Unmistakable 2.5D multi-plane parallax (`MAD 29.27` across 1.50s) across `z-near` pendulums, `z-mid` skeleton clock & magnifier, and `z-scene` brick workshop with `1.055` overscan and zero border clamping artifacts.
  - **Act 7 (`28.12s`, `29.40s`):** Virtual pointer clicks `Cinema` dead-center with golden click-pulse ring, then dock and cursor fade cleanly out into an iconic warm `2900K` workbench hero frame.

---

## 4. 30s Demo Video Recording & MP4 QA (`demo/relight-lab.mp4`)

- **Recorder:** `scripts/record_demo.mjs` run under `flock /tmp/ai-inspo-50-render.lock` driving `http://127.0.0.1:8126/?capture=1` via `window.__setTime(frame / 60)` for `1800` frames (`16.7 fps` hardware EGL capture, `111.8s` total capture + encode).
- **Synced 7-Act Soundscape:** Offline deterministic synthesis via `scripts/synth_audio.py` -> `qa/escapement-ambient-30s.wav` (`30.00s`, 48 kHz stereo, zero downloads):
  - Continuous dark wooden watchmaker room tone + antique mechanical escapement ticking (`2 Hz` bench skeleton clock right-biased + `1 Hz` distant wall pendulum left-biased) + left-biased leaded-glass rain.
  - Act 4 Neon Strip shimmer (`13.40-17.60s`): subtle airy glass / 120Hz ballast hum shimmer gently panning with the tube.
  - Act 5 Storm & Thunder (`18.00-23.00s`): intensified rain + synthesized distant rolling thunder synced to lightning strikes (`19.85s` & `20.10s` main double-strike roll following `19.72s`/`19.98s` flashes, plus softer distant sheet-thunder rumble at `22.40s` following `22.30s` flash).
- **Exact Verified MP4 Specs (`demo/relight-lab-ffprobe.txt`):**
  - **File:** `/home/artem/.t3/projects/nbp-relight-lab/demo/relight-lab.mp4`
  - **Size:** `21,580,958` bytes (**`20.58 MB`**, well under `40 MB` limit)
  - **Video Stream:** `h264 (High)` (`avc1`, level `4.2`), **`1920x1080`**, **`60/1 fps`**, **`pix_fmt=yuv420p`** (`color_range=tv`, `color_space=bt709`, `color_transfer=bt709`, `color_primaries=bt709`, progressive), **`1800` frames**, **`30.000s`**, `5,549 kb/s`, `-crf 20 -movflags +faststart`.
  - **Audio Stream:** `aac (LC)` (`mp4a`), **`48000 Hz`**, stereo, `192 kb/s`, **Integrated `-18.1 LUFS`**, **`LRA 3.5 LU`**, **True Peak `-2.5 dBFS`** (`<= -1.5 dBFS`).
- **Post-Encode Frame-by-Frame MP4 Visual QA (`qa/qa_video.mjs`):**
  - Generated 16-frame 4x4 labelled contact sheet: `demo/relight-lab-sheet.png` (`1980x1184`).
  - Extracted 12 full-res `1920x1080` frames across all 7 acts into `/tmp/mp4-qa-30s/` (`t=0.40s..29.40s`) and visually inspected all 12 frames + contact sheet via `read_file`.
  - Confirmed zero black/frozen/corrupt frames (consecutive diffs `9.33` to `31.12`), razor-sharp UI & virtual cursor alignment, all 4 modes + both sliders + Depth Drift 2.5D parallax + Cinema finale clearly demonstrated, and crisp readable text throughout.
