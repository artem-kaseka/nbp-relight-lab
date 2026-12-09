# ESCAPEMENT - Image Generation & Asset Provenance

All 5 raw source images in `work/` were generated using **Antigravity's built-in `image-generator` subagent (Nano Banana 3)** invoked directly by the coordinator. Zero external API keys (`GEMINI_API_KEY` / `GOOGLE_API_KEY`), zero Gemini API scripts, and zero stock images or hand-drawn substitutes were used.

All post-processing (chroma-green keying, green despill, canonical `layer_pipeline.mjs clean-rgba` and `inspect-alpha`, depth/normal fusion, foreground Euclidean distance-transform dome heightfields, material packing, and window rain mask extraction) is deterministic and reproducible via `node scripts/build_maps.mjs`.

## Raw Generated Sources (`work/`)

| File | Generator / Model | Raw Size | File Size | Role |
| :--- | :--- | :--- | :--- | :--- |
| `work/z_scene_raw.jpg` | Antigravity built-in `image-generator` (Nano Banana 3) | 1344x756 (16:9) | 815.4 KB | Flat-lit opaque base workshop interior |
| `work/z_scene_depth_raw.jpg` | Antigravity built-in `image-generator` (Nano Banana 3, ref `z_scene_raw.jpg`) | 1344x756 (16:9) | 405.4 KB | Pixel-aligned grayscale depth map |
| `work/z_scene_normal_raw.jpg` | Antigravity built-in `image-generator` (Nano Banana 3, ref `z_scene_raw.jpg`) | 1344x756 (16:9) | 974.2 KB | Pixel-aligned OpenGL tangent-space normal map |
| `work/z_mid_raw.jpg` | Antigravity built-in `image-generator` (Nano Banana 3, ref `z_scene_raw.jpg`) | 1344x756 (16:9) | 402.4 KB | Grounded foreground midground layer on flat `#00ff00` chroma green |
| `work/z_near_raw.jpg` | Antigravity built-in `image-generator` (Nano Banana 3, ref `z_scene_raw.jpg`) | 1344x756 (16:9) | 291.2 KB | Near-lens top-border hanging framing layer on flat `#00ff00` chroma green |

### Prompt Specifications

1. **`work/z_scene_raw.jpg`** (opaque base plate):
   > Photoreal 16:9 eye-level straight-on abandoned antique watchmaker's workshop at night under very even, flat, soft, shadowless diffuse dim ambient lighting (no harsh baked directional shadows, no bright glowing lamps, no strong rim lights). Tall rain-streaked leaded mullion window on the left looking out into dark stormy night; calm dark weathered plaster and aged brick upper-center title pocket (~upper 32% height); tiered dark mahogany shelves across the back wall holding antique wooden pendulum clocks, hanging weights, glass apothecary jars full of gears, and coiled mainsprings; scarred heavy oak foreground workbench spanning the lower frame filled with disassembled brass watch movements, toothed gears, fine tools, pocket watch, tall glass cloche bell jar holding brass escapement, and mid-right brass celestial armillary globe. Outer upper flanks and bottom-right corner understated for foreground overlays.

2. **`work/z_scene_depth_raw.jpg`** (referencing `z_scene_raw.jpg`):
   > Pixel-for-pixel aligned 16:9 grayscale depth map of `z_scene_raw.jpg`: pure white on the closest scarred front workbench edge, light gray across the tabletop props, glass cloche, and brass armillary globe, medium gray on the timber shelves, wall clocks, and leaded window mullions, dark charcoal on the recessed back brick/plaster wall, and near-black through the exterior night window panes. Smooth continuous depth gradients, zero text.

3. **`work/z_scene_normal_raw.jpg`** (referencing `z_scene_raw.jpg`):
   > Pixel-for-pixel aligned 16:9 OpenGL tangent-space RGB normal map of `z_scene_raw.jpg`: RGB(128, 128, 255) flat camera-facing surfaces, +X right in pink/red (left window wall), -X left in cyan, +Y up in green (horizontal oak workbench top, window sill, shelf tops), -Y down in purple, preserving brick courses, plaster peeling, turned jars, glass bell jar, and brass armillary rings.

4. **`work/z_mid_raw.jpg`** (referencing `z_scene_raw.jpg`):
   > 16:9 foreground midground workshop objects matching the exact eye-level camera perspective, real-world physical scale, and flat shadowless dim ambient lighting of `z_scene_raw.jpg`, isolated on a flat shadowless `#00ff00` chroma green backdrop: bottom-right open-frame tarnished brass and cast-iron skeleton table clock with articulated brass watchmaker's bench magnifier bezel (no glass); bottom-left dark mahogany tool block holding fine steel files and brass dividers. Upper and center 85%+ completely empty `#00ff00` chroma green.

5. **`work/z_near_raw.jpg`** (referencing `z_scene_raw.jpg`):
   > 16:9 close-up near-lens hanging workshop framing props matching the exact flat dim neutral lighting of `z_scene_raw.jpg`, isolated on a flat shadowless `#00ff00` chroma green backdrop: top-left two antique tarnished brass circular disc pendulums on suspension rods alongside a hanging cast-iron teardrop clock weight on a fine link chain; top-right weathered timber ceiling bracket with an ornate antique brass lyre/sunburst pendulum on suspension wires and cylindrical brass counterweight. Center 72%+ and lower half completely empty `#00ff00` chroma green.

## Production Textures (`assets/layers/`)

All 10 production textures are unified at `1920x1080` (total `9.43 MB`):

| File | Dimensions | Format | Size | Channel / Usage Notes |
| :--- | :--- | :--- | ---: | :--- |
| `scene-albedo.webp` | 1920x1080 | Opaque WebP (q=90) | 349.8 KB | Flat diffuse night workshop base plate |
| `mid-albedo.webp` | 1920x1080 | RGBA WebP (q=90, exact alpha) | 102.6 KB | 88.8% transparent; anchored `left, right, bottom` |
| `near-albedo.webp` | 1920x1080 | RGBA WebP (q=90, exact alpha) | 49.2 KB | 94.0% transparent; anchored `right, top` |
| `scene-depth.png` | 1920x1080 | 8-bit grayscale PNG | 720.9 KB | Range `[0.05..0.95]`, sharp silhouettes + subtle micro-relief |
| `mid-depth.png` | 1920x1080 | 8-bit grayscale PNG | 253.6 KB | Border-clamped 2D EDT dome pillow + luminance relief |
| `near-depth.png` | 1920x1080 | 8-bit grayscale PNG | 136.9 KB | Border-clamped 2D EDT dome pillow + luminance relief |
| `scene-normal.png` | 1920x1080 | 24-bit RGB PNG | 3,613.0 KB | OpenGL `+X right, +Y up, +Z out`; AI normal + Sobel fusion + right-shelf X-fix |
| `mid-normal.png` | 1920x1080 | 24-bit RGB PNG | 697.8 KB | Multi-scale Sobel from `mid-depth` + micro-relief + 6px edge dilation |
| `near-normal.png` | 1920x1080 | 24-bit RGB PNG | 367.5 KB | Multi-scale Sobel from `near-depth` + micro-relief + 6px edge dilation |
| `scene-material.png` | 1920x1080 | 32-bit RGBA PNG | 3,363.8 KB | `R`=AO, `G`=Roughness, `B`=Metallic/Specular, `A`=Window Rain Mask (12 panes) |

## Alpha Inspection Verification (`layer_pipeline.mjs inspect-alpha`)

```text
mid-albedo.webp: 1920x1080, transparent=88.8%
  anchored outer borders: left, right, bottom
  visible X span (>5%):  0.00% .. 99.95%
  visible Y span (>5%):  44.17% .. 99.91%

near-albedo.webp: 1920x1080, transparent=94.0%
  anchored outer borders: right, top
  visible X span (>5%):  11.56% .. 99.95%
  visible Y span (>5%):  0.00% .. 40.56%
```
