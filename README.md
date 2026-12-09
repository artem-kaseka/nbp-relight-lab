# ESCAPEMENT - Interactive 2.5D WebGL2 Relighting Lab

**Live Demo:** https://artem-kaseka.github.io/nbp-relight-lab/

An interactive WebGL2 2.5D relighting experience set inside an abandoned antique watchmaker's workshop at night. Built with **Nano Banana 3** and **Neon** in **Antigravity** using zero 3D meshes and zero external runtime dependencies.

![ESCAPEMENT 30s All-Functions Contact Sheet](./demo/relight-lab-sheet.png)

## Highlights
- **3-Layer Photoreal 2.5D Architecture (`z-scene`, `z-mid`, `z-near`)**: Flat-lit workshop plate, foreground open-frame skeleton clock and magnifier ring, and near-lens hanging brass pendulums and weights generated with Nano Banana 3, plus pixel-aligned depth and tangent-space normal maps.
- **Real-Time WebGL2 Ray-Marched Shadows**: 60-step IGN-jittered ray marching over `z-scene`, analytical 12-tap Vogel-disk PCSS soft shadows for `z-mid` and `z-near`, and an 8-step micro-contact shadow pass.
- **Physically Inspired Relighting**: GGX/Blinn-Phong shading with Fresnel brass/glass glints, depth-cavity AO, Planckian color temperature (`1800K` candle to `7500K` moonlight), volumetric shadow-attenuated dust motes, and animated rain streaks masked to the 12 leaded window panes.
- **4 Light Modes**:
  - `Spot` (`1`): Warm flashlight cone (default)
  - `Point` (`2`): 360-degree workshop lantern
  - `Neon` (`3`): Linear tube strip with elongated specular streaks, occluded behind foreground pendulums
  - `Storm` (`4`): Midnight lightning sweeping from the left window (calmed automatically under `prefers-reduced-motion: reduce`)
- **Controls & Shortcuts**: Move cursor or drag on touch to steer the light. Press `H` (or hover near the bottom edge / tap `Light`) for the auto-hiding dock (`Spot/Point/Neon/Storm`, `Warmth`, `Beam`, `Cinema`, `Depth Drift`), `Space` to toggle cinema sweep, `1`-`4` to switch light modes.

## Run Locally
```bash
python3 -m http.server 8124
```
Open `http://127.0.0.1:8124/`.

- Deterministic 30 s capture mode: `http://127.0.0.1:8124/?capture=1` (`window.__setTime(t)` / `window.__setProgress(p)`)
- Asset prompts & provenance: [`assets/PROMPTS.md`](./assets/PROMPTS.md)
