# ESCAPEMENT - Art Direction & Relighting Map Methodology

## 1. Visual & Lighting Architecture

The workshop base plate (`work/z_scene_raw.jpg`) was deliberately authored under **very flat, soft, dim, shadowless diffuse ambient night fill** with zero glowing lamps, zero strong rim lights, and zero baked directional cast shadows. That neutral albedo foundation lets the WebGL2 relighting shader establish 100% of directional light falloff, color temperature shifts (1800K candle to 7500K moonlight), specular highlights, and moving ray-marched shadows without any visual contradiction from baked photography lighting.

Three physically separated depth planes compose the `16:9` stage:
- **`z-scene` (`zRange: [0.04, 0.56]`):** Complete workshop environment: left rain-streaked leaded mullion window, calm dark upper-center weathered plaster and brick pocket, back-wall mahogany shelves with pendulum clocks, weights, glass apothecary jars, and coiled mainsprings, and the scarred foreground oak workbench holding brass watch movements, gears, tools, glass bell jar escapement, and brass armillary globe.
- **`z-mid` (`zRange: [0.56, 0.80]`):** Grounded foreground midground bench props anchored along the bottom-left (mahogany watchmaker's file/divider block) and bottom-right (openwork Roman-numeral brass/iron skeleton table clock and articulated brass magnifier bezel). Openwork spokes and the open magnifier ring let the lit background show directly through and cast intricate skeletal shadows onto the rear shelves.
- **`z-near` (`zRange: [0.80, 0.98]`):** Ultra-close hanging elements anchored along the top-left (two brass disc pendulums + hanging cast-iron teardrop weight on chain) and top-right (aged timber ceiling bracket + ornate sunburst lyre pendulum + cylindrical brass counterweight), leaving the center 72%+ completely open while sweeping dramatic foreground occlusion shadows across the workshop.

## 2. Honest Audit: What Worked in Generated Maps & Local Refinement Needed

### `z_scene_depth_raw.jpg` -> `assets/layers/scene-depth.png`
- **What worked remarkably well:** Nano Banana 3 produced an extraordinarily accurate, sub-pixel-aligned grayscale depth map referencing `z_scene_raw.jpg`. Every armillary globe ring, apothecary bottle, hanging chain weight, clock spire, workbench gear, and recessed exterior window pane lined up cleanly without affine offset or inversion.
- **What needed local refinement:**
  1. Our first pass applied a wide `radius=12` Guided Filter guided by scene albedo luminance; visual inspection immediately revealed that where dark wooden clocks sat over dark brick, low luminance variance caused the guided filter to degrade into a soft blur halo around silhouettes.
  2. Replacing the wide guided filter with a light `sigma=0.75` Gaussian de-block pass preserved 100% of the razor-sharp silhouette steps needed for crisp ray-marched shadows, while adding subtle high-frequency albedo luminance relief (`0.018`, masked to zero on window glass panes) and normalizing robustly via 0.5th-99.5th percentile stretch to `[0.05 .. 0.95]`.

### `z_scene_normal_raw.jpg` -> `assets/layers/scene-normal.png`
- **What worked remarkably well:** Nano Banana 3 generated a true 3D OpenGL tangent-space normal map (`+X right` pink on the left window wall, `+Y up` green on the horizontal oak workbench top and shelf tops, `+Z out` violet-blue on the back brick wall, rounded cylindrical normals on jars and bell jar). Those planar 3D orientations (especially flat horizontal tabletop `+Y` and side wall `+X`) are dramatically more physically believable under grazing flashlight angles than normals estimated purely from a 2.5D depth gradient.
- **What needed local refinement:**
  1. Visual inspection caught an AI normal polarity mistake on a subset of left-facing inner vertical boards on the right-hand shelves and the left vertical face of the right mantle clock (`u > 0.66`), which leaned salmon-pink (`+X`) instead of cyan (`-X`).
  2. In `scripts/build_maps.mjs`, we cross-checked strong sideways normals (`ax > 0.36`, `|ay| < 0.38`) in `u > 0.66, 0.16 < v < 0.70` against the macro signed depth slope `d(depth)/dx` (width `sigma=10` + `sigma=4`), smoothly flipping `28,150` inverted pixels to true `-X` cyan while preserving the bell jar (`u ~ 0.60`) and all crisp brick/wood micro-normals untouched.
  3. Blended `84%` corrected AI normal with `16%` multi-scale Sobel depth + albedo micro-relief (and `96%` flat AI normal inside window glass panes so wet panes stay optically flat) and re-normalized cleanly to unit length.

### Foreground Keying (`z_mid_raw.jpg`, `z_near_raw.jpg`) -> `mid-albedo.webp`, `near-albedo.webp`
- **What worked & what required careful engineering:**
  1. Because built-in `image-generator` outputs `.jpg` without native RGBA alpha, both foreground layers were generated on flat shadowless `#00ff00` chroma green.
  2. Initial naive green-excess keying + `layer_pipeline.mjs clean-rgba` (`minNeighbors=20`) ate the 4 ultra-thin harp/lyre suspension wires on the top-right sunburst pendulum and broke thin chain links on the top-left weight due to JPEG `4:2:0` green blending.
  3. Switching the keyer to **Euclidean RGB distance to pure screen green `(0, 0.99, 0)`** paired with green un-premultiplication, aggressive warm-metal green despill (`G <= max(R, B) * 0.95`), and `cleanRgbaLayer(minNeighbors=4, windowRadius=5, bleedRgb=[12,16,14])` followed by 10-pass nearest-opaque RGB dilation into `alpha == 0` pixels kept every 2px lyre wire and chain link 100% continuous with zero green fringe even over bright ivory (`#dcd7cd`).
  4. **Compositional micro-tucks:** Visual inspection of the initial composite (`work/composite_preview.png`) showed the top-right sunburst pendulum overlapping the skeleton clock crest and a ~1% green gap along the right border of the timber ceiling bracket. Tucking `z-mid`'s right cluster (`+3.8% X, +6.2% Y`, bleeding cleanly off the right/bottom borders) and `z-near`'s top-right cluster (`+1.6% X, -4.8% Y`, bleeding cleanly off the top/right borders) opened clean brick breathing room between `z-near` and `z-mid`, left the glass bell jar and brass armillary globe 100% unobstructed, and anchored `near-albedo.webp` cleanly to `right, top` and `mid-albedo.webp` cleanly to `left, right, bottom`.

### Foreground Depth & Normals (`mid-depth.png`, `near-depth.png`, `mid-normal.png`, `near-normal.png`)
- Computed exact **2D border-clamped Euclidean Distance Transforms** (Felzenszwalb & Huttenlocher `O(N)` with 128px clamp-to-edge padding so objects bled off the viewport borders remain full-depth instead of artificially beveling down at the screen cut!).
- Shaped into smooth quarter-circle dome pillows (`sqrt(1 - (1 - d)^2)`) via normalized convolution inside opaque pixels, blended `74/26` with multi-band local albedo luminance relief, then differentiated with multi-scale alpha-clamped Sobel filters and 6px outward normal dilation into transparent edges for clean WebGL2 bilinear filtering.

### Material Packed Map (`scene-material.png`, 1920x1080 RGBA)
- **R (Ambient Occlusion):** Multi-scale depth concavity (`r = 6, 18, 48` px) + local albedo crevice darkening (`[0.22 .. 1.0]`), carving authentic contact occlusion under shelves, inside brick mortar, and around gears/bell jar.
- **G (Roughness):** Physically separated material classes with zero floating mask halos: exact 3D depth-gated oak workbench silhouette (`~0.63`), depth-protrusion-gated glass bell jar and apothecary jars (`~0.17`), warm antique brass gears/clocks/armillary globe (`~0.26`), wet leaded window panes (`~0.11`), and matte aged brick & plaster walls (`~0.88`).
- **B (Metallic / Specular Hint):** High warm metallic sheen (`0.72-0.92`) on brass hardware and crisp dielectric specular hints (`0.68-0.70`) on glass jars and wet window panes; low matte baseline (`0.05`) on aged masonry.
- **A (Window Rain Mask):** Extracted across **all 3 columns (12 leaded panes)** inside exact perspective sash quads by combining pitch-black exterior night panes (`rawDepth < 0.24`) with the flat right-facing glass plane normal from `z_scene_normal_raw.jpg` (capturing the 3rd narrow column facing an exterior brick wall while excluding every wooden mullion and frame bar with sub-pixel accuracy, covering `5.99%` of the frame).

## 3. Title Pocket & Landmark Verification

Verified directly on `work/composite_preview.png` via `layer_pipeline.mjs check-contrast` against warm ivory `#efeae0`:
- **`titlePocket`: `{ x0: 0.37, y0: 0.03, x1: 0.73, y1: 0.185 }`** (weathered dark plaster/brick wall cleanly above both mantle clocks):
  - Display headline (64px): median **10.69:1**, cell min **9.82:1**, worst-15% **8.94:1**, `bg_std = 0.01`.
  - Subtitle band (16px, `0.39, 0.125 .. 0.71, 0.185`): median **10.22:1**, cell min **9.58:1**, worst-15% **8.78:1**, `bg_std = 0.01`.
- **Verified Landmarks `[u, v]`:**
  - `window`: `[0.056, 0.340]` (leaded rain-streaked glass panes)
  - `nearPendulum`: `[0.168, 0.285]` (top-left twin brass pendulums & iron teardrop weight)
  - `hangingClocks`: `[0.372, 0.275]` (antique wooden shelf pendulum clock)
  - `workbenchGears`: `[0.455, 0.835]` (oak workbench brass movements, gears, tools & pocket watch)
  - `glassJars`: `[0.596, 0.745]` (hero glass cloche bell jar with brass escapement)
  - `globe`: `[0.686, 0.685]` (brass celestial armillary globe)
  - `skeletonClock`: `[0.918, 0.675]` (foreground open-gear Roman-numeral skeleton table clock)
