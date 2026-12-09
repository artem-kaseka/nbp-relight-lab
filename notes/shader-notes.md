# ESCAPEMENT - WebGL2 Shader & Interactive Architecture Notes

## Architecture Overview
Self-contained static site using plain ES modules and WebGL2 (GLSL ES 3.00) with zero external requests, zero CDNs, zero remote fonts, and zero npm runtime dependencies.

- `index.html`: Semantic stage canvas, WebGL2 fallback panel, opening title card, discreet corner controls toggle, and frosted charcoal bottom-center control dock.
- `styles.css`: Responsive viewport layout (`390x844` mobile portrait through `3840x2160` 4K, zero horizontal overflow), local serif display typography, WCAG AA high-contrast tokens (warm ivory `#f1ece2` / `#dfd7c8` on warm charcoal `#14161c` with muted brass borders), focus-visible rings, and reduced-motion rules.
- `src/manifest.js`: Resilient loader for `assets/manifest.json` with automatic fallback to procedural placeholder textures (`src/procedural.js`) when production textures are not yet present.
- `src/shaders.js`: GLSL ES 3.00 vertex + fragment shaders.
- `src/engine.js`: WebGL2 setup, 10-texture sampler pipeline, adaptive DPR controller (`0.65..1.5` interactive; locked `1.0x` in `?capture=1` / `?screenshot=1`), cover-fit 16:9 coordinate projection, and synchronous `renderFrame(state)`.
- `src/cinema.js`: Deterministic 30.0-second 7-act showcase timeline referencing landmark coordinates from `assets/manifest.json`, demonstrating all 4 light modes, Warmth (1800K..7500K), Beam (0.52..1.60), Depth Drift 2.5D parallax, and Cinema auto-sweep.
- `src/ui.js`: Critically damped pointer/touch light tracking, auto-hiding dock (2.8s idle), keyboard shortcuts (`1-4`, `Space`, `H`, `Escape`), opening title pocket placement, `window.__QA_TEXT_BOXES__` reporting, and live-DOM-anchored virtual demo cursor (`?capture=1` only).
- `src/main.js`: Bootstrapping, query-param handling (`?capture=1`, `?screenshot=1`, `?p=`, `?t=`, `?dock=1`, `?reducedMotion=1`, `?light=`), `window.__setTime(t)` and `window.__setProgress(p)`, and `#screenshot-ready` handshaking.

## Multi-Layer 2.5D Relighting & Ray-Marched Shadows
1. **Layer Compositing Without Depth-Edge Halos**: Rather than blending surface Z across translucent/anti-aliased boundaries, the fragment shader evaluates `shadeSurface()` independently per visible layer (`z-scene`, `z-mid`, `z-near`) and alpha-composites the lit results. Over 97% of pixels remain strictly opaque and execute only a single shading pass, while anti-aliased silhouettes and glass edges composite cleanly with zero haloing.
2. **56-Step Multi-Layer 3D Ray-Marched Shadows**:
   - Marches from `(uv, surfaceZ)` toward `(lightUv, lightZ)` using deterministic Interleaved Gradient Noise (`ign(gl_FragCoord.xy)`) to eliminate step banding without frame shimmer or nondeterministic RNG.
   - `z-scene` acts as a continuous heightfield (`[0, sceneZ]`) with a smooth near-start self-ramp and slope-aware normal bias to eliminate brick micro-acne.
   - `z-mid` and `z-near` act as bounded 3D depth slabs (`[occZ - thickness, occZ]`), with branch skipping outside each layer's Z band to reduce texture bandwidth. Foreground pendulums and midground clock/tool clusters cast shifting, perspective-accurate soft-penumbra shadows across rear shelves and walls.
   - Distance-dependent penumbra widens naturally with receiver-to-caster separation.
3. **8-Step Velvety Micro-Contact Shadows**: Short local ray march (`0.036` UV reach) with accumulated soft occlusion grounds watch gears, tools, jars, and masonry crevices cleanly.
4. **Physically Inspired Material Response**:
   - Linear-space GGX microfacet BRDF with Schlick Fresnel (`F0` tinted warm for metallic brass, dielectric `0.04` for glass and wet window panes), wrap diffuse for rich brick/wood falloff, depth-cavity AO, subtle cool midnight ambient fill + left-window moon gradient, and ACES-inspired filmic tone mapping.
   - Planckian blackbody Kelvin-to-linear-RGB conversion (`1800K..7500K`) with luminous energy normalization and a subtle cool moonlight bias above `5400K`.
5. **Four Light Types**:
   - `spot`: Handheld flashlight beam with slight natural offset toward viewer, tight core + outer spill cone, continuous `uSpotPointBlend` crossfade to `point`.
   - `point`: 360-degree suspended workshop lantern casting wide radial shadows with subtle occluded filament glow.
   - `neon`: Tilted linear tube strip using closest-point-on-segment diffuse lighting and Karis representative-point specular streaks.
   - `lightning` (Storm): Raking storm light sweeping from the left window with deterministic multi-strike waveform (strictly calmed to a slow steady overcast pulse under `prefers-reduced-motion: reduce` or `?reducedMotion=1`).
6. **Deterministic Workshop Atmosphere**:
   - Three depth planes of sparse floating dust motes illuminated strictly where the active light strikes and attenuated by a 12-step shadow occlusion test.
   - Procedural sliding rain droplets and vertical streaks masked exclusively to `scene-material.a` (window glass panes), perturbing glass normals for glistening specular highlights.

## Real-Asset Integration & Tuning Log
Integrated with all 10 production 1920x1080 textures from `assets/layers/` and `assets/manifest.json` (`normalConvention: "opengl_y_up"`, `zRanges`: scene `[0.04, 0.56]`, mid `[0.56, 0.80]`, near `[0.80, 0.98]`, `depthScale: 0.84`).

Key tuning passes verified visually across 1920x1080, 1440x900, 1366x768, and 390x844:
1. **OpenGL Normal Map Axis Alignment**: Mapped `normalConvention: "opengl_y_up"` to `uNormalYSign = -1.0` in `src/manifest.js` so upward-facing green normals (workbench oak tabletop, shelf tops, pendulum upper domes) align physically with top-down screen UV (`v = 0` at top, `v = 1` at bottom).
2. **Eliminating Brick Micro-Acne & Foreground Ray-Step Banding**:
   - Added a smooth near-start self-ramp (`smoothstep(0.018, 0.058, t)`) + slope-aware bias in the 56-step `z-scene` ray march and accumulated soft micro-contact occlusion in the 8-step contact pass, removing salt-and-pepper shadow speckle on high-detail brickwork and oak grain.
   - Replaced discrete slab ray-marching for `z-mid` and `z-near` with exact analytical ray-plane intersection (`tHit = (planeZ - startZ) / (lightZ - startZ)`) + a 12-tap IGN-rotated Vogel-disk PCSS soft penumbra filter (`projectForegroundShadow`). This eliminated Moire striping completely when the Point lantern sweeps near the hanging `z-near` pendulums while letting real light pass cleanly through the open magnifier bezel and skeleton clock gear cutouts.
3. **Seamless Cinema Spot-to-Point Transition**: Removed the shader branch jump at `uLightMode == 1` so `uSpotPointBlend` crossfades continuously from `0.0` to `1.0`, and disabled CSS button transitions under `body.mode-capture` / `body.mode-instant` so 60 fps deterministic captures reflect active pill state instantaneously.
4. **WCAG AA Contrast & Title Pocket Alignment**: Positioned the opening title inside the verified calm plaster pocket (`{x0: 0.37, y0: 0.03, x1: 0.73, y1: 0.185}`) with subtle padding on dock labels. Preflight `check-contrast` passed 100% across `1920x1080`, `1440x900`, `1366x768`, and `390x844` (opening title 16.27-16.43:1, subtitle 14.68-14.89:1, all dock controls 10.47-15.65:1, zero console errors, zero horizontal overflow).
5. **1:1 Crop Visual Polish Pass (post-QA #13 & #15)**:
   - Clamped the `z-scene` ray march to `tMax = clamp((uSceneZRange.y + 0.07 - startZ) / max(lightZ - startZ, 0.06), 0.10, 1.0)` across 60 steps (doubling effective step density), widened vertical penumbra (`max(0.034, lightRadius * t * 0.90)`), added a 3-tap perpendicular XY depth soften across steep silhouette edges, and added partial light transmission (`density = 0.64`) through smooth dielectric glass (bell jar and apothecary jars). Eliminated IGN checkerboard stipple and sharp shadow cliffs completely.
   - Calibrated foreground PCSS shadow projection depth (`fgLightZ = max(lightZ + 0.24, 1.24)`, `nearPlaneZ` at 12% of `z-near`, `midPlaneZ` at 32% of `z-mid`) so cast throw stays ~2.3x across the rear brickwork, and tuned the 18.5-20.6s cool Point cinema sweep past the left window so the hanging twin brass pendulums and iron teardrop weight visibly sweep a bold, soft-edged shadow across the upper-left wall and hanging wall clock.
   - Tightened Point lantern halo bloom (`exp(-dBulb * 44) * 0.22 + exp(-dBulb * 12) * 0.03`), lowered `frontOcc` occlusion threshold to `smoothstep(0.81, 0.90, surfaceZ)` so `z-near` brass stays crisp, moved the `t=15.2s` lantern waypoint into open plaster above the jars, tightened Point-mode inverse-square perimeter falloff, and deepened cast shadow floor (`0.045`) for dramatic radial depth.
   - Replaced fine circular window rain beads with elongated vertical sliding teardrops and meandering rivulet trails driven by directional moonlight and active-light specular glints (`paneGlow` flat wetness reduced to `0.16`), eliminating static polka-dot sheen on dark window panes.
   - Verified 1080p hardware ANGLE/EGL WebGL2 + CDP JPEG q=97 capture throughput at ~68.6 ms/frame (14.6 fps) with zero errors.
6. **30.0-Second All-Functions Showcase Upgrade**:
   - Upgraded `src/cinema.js` to `CINEMA_DURATION = 30.0` across 7 choreographed acts covering Opening + Shadow Hook (`0.0-2.6s`), Auto-Hiding Dock + Warmth `1800K->7500K` + Beam `0.52->1.60->1.18` (`2.6-7.8s`), Point Lantern 360-degree radial shadows (`7.8-12.4s`), Neon Strip `6600K` linear streaks & foreground occlusion (`12.4-17.6s`), Storm Lightning + rain window drama (`17.6-22.8s`, double strike `19.72s`/`19.98s`, sheet `22.30s`), Depth Drift 2.5D parallax (`22.8-27.6s`), and Cinema Finale (`27.6-30.0s`).
   - Added `z-near` foreground occlusion (`max(smoothstep(0.81, 0.90, surfaceZ), smoothstep(0.12, 0.82, nearAlpha))`) to the Neon tube visual glow in `src/shaders.js` so the glowing strip glides behind the brass pendulums and iron teardrop weight with smooth anti-aliased silhouettes.
   - Upgraded Depth Drift overscan to `1.055` (applied smoothly via `uParallaxStrength`, zero zoom when Depth Drift is OFF) with mid-plane pivoted offsets (`z-scene +0.014`, `z-mid -0.016`, `z-near -0.048`), giving >105px horizontal multi-plane separation across Act 6 with zero border clamping or edge detachment up to `|drift| = 0.50`.
   - Added a sleek, minimal virtual demo cursor (`#demo-cursor`, strictly gated to `body.mode-capture:not(.mode-screenshot)`) resolving exact live DOM rects for dock buttons/sliders and cover-fit workshop coordinates for the optical reticle.


