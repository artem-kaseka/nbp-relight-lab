# Escapement (nbp-relight-lab) - Final Status

## Status: COMPLETE & VERIFIED (30s All-Functions Showcase)
- **Demo Video**: `demo/relight-lab.mp4` (`1920x1080`, `60 fps`, `30.000 s`, `1800` frames, `h264 High` level 4.2, `yuv420p` `bt709` `tv`, CRF 20, `+faststart`, `20.58 MB`).
- **Synced Offline Audio**: `qa/escapement-ambient-30s.wav` -> `aac (LC)` `48000 Hz` stereo `192 kb/s`, `-18.1 LUFS` (`LRA 3.5 LU`, true peak `-2.5 dBFS`): wooden room bed, 2 Hz + 1 Hz mechanical escapement ticking, leaded-window rain, Act 4 Neon ballast/glass shimmer, Act 5 intensified rain + distant rolling thunder synced to lightning strikes (`19.72s`/`19.98s` & `22.30s`).
- **7-Act Showcase (`src/cinema.js`, `CINEMA_DURATION = 30.0`)**:
  1. `0.00-2.60s`: Opening title + warm 2900K Spot + shadow-whipping figure-eight sweep.
  2. `2.60-7.80s`: Auto-hiding dock + virtual pointer dragging `Warmth` (`1800K` candle -> `7500K` moonlight) & `Beam` (`0.52` tight spyglass -> `1.60` wide flood -> `1.18`).
  3. `7.80-12.40s`: `Point` 360-degree lantern swooping behind skeleton clock, armillary globe, and twin hanging pendulums.
  4. `12.40-17.60s`: `Neon` linear strip gliding across glass jars & passing cleanly behind both `z-near` sunburst and twin pendulums.
  5. `17.60-22.80s`: `Storm` midnight thunderstorm through the 12-pane leaded window (`19.72s`/`19.98s` double lightning strike + `22.30s` sheet flash) with synced thunder.
  6. `22.80-27.60s`: `Depth Drift` 2.5D multi-plane parallax (`>105px` near-vs-scene shift) with warm `2650K` Spot sweep.
  7. `27.60-30.00s`: `Cinema` toggle + warm `2900K` closing hero frame.
- **QA**: Skill `qa_capture.mjs` (18/18 captures, 10/10 desktop WCAG contrast PASS), `qa/run_qa.mjs` (20/20 captures, 12/12 contrast PASS incl. mobile `390x844` active `Mode: Neon` pill `p15=5.36:1`), 0 console/page/network/external/overflow/static errors, `#demo-cursor` strictly hidden outside `?capture=1`, 12 extracted MP4 frames + 16-frame contact sheet visually verified.
