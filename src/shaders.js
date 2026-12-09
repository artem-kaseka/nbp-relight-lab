/**
 * WebGL2 GLSL ES 3.00 shaders for ESCAPEMENT.
 * Multi-layer 2.5D PBR-ish relighting, 56-step ray-marched shadows + 8-step micro-contact shadows,
 * Planckian blackbody Kelvin color temperature, 4 light types (Spot, Point, Neon, Storm),
 * volumetric shadow-attenuated dust motes, and window rain droplets.
 * 100% deterministic from uTime and gl_FragCoord (zero randomness or wall-clock calls).
 */

export const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

out vec2 vScreenUv;

void main() {
  // Full-screen triangle with zero vertex buffer overhead
  vec2 pos = vec2(
    (gl_VertexID == 1) ? 3.0 : -1.0,
    (gl_VertexID == 2) ? 3.0 : -1.0
  );
  gl_Position = vec4(pos, 0.0, 1.0);
  // Top-left (0,0), bottom-right (1,1) matching manifest & DOM coordinates
  vScreenUv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);
}
`;

export const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 vScreenUv;
out vec4 fragColor;

// Layer textures (10 units total, well within WebGL2 minimum 16)
uniform sampler2D uSceneAlbedo;
uniform sampler2D uSceneDepth;
uniform sampler2D uSceneNormal;
uniform sampler2D uSceneMaterial; // R=AO, G=Roughness, B=Metallic, A=WindowRainMask

uniform sampler2D uMidAlbedo;
uniform sampler2D uMidDepth;
uniform sampler2D uMidNormal;

uniform sampler2D uNearAlbedo;
uniform sampler2D uNearDepth;
uniform sampler2D uNearNormal;

// Viewport & layer geometry
uniform vec2 uResolution;
uniform float uImageAspect;
uniform vec2 uSceneZRange;
uniform vec2 uMidZRange;
uniform vec2 uNearZRange;
uniform float uDepthScale;
uniform float uNormalStrength;
uniform float uNormalYSign;
uniform float uShadowStrength;
uniform float uAmbientLift;

// Optional Depth Drift parallax (OFF by default)
uniform float uParallaxStrength;
uniform vec2 uParallaxOffset;

// Light & animation uniforms
uniform vec2 uLightUv;
uniform float uLightZ;
uniform float uKelvin;
uniform float uIntensity;
uniform int uLightMode;        // 0=spot, 1=point, 2=neon, 3=lightning
uniform float uSpotPointBlend; // 0=spot, 1=point (smooth cinema crossfade)
uniform vec2 uWindowUv;
uniform float uTime;
uniform float uReducedMotion;

const float PI = 3.14159265359;

// Deterministic Interleaved Gradient Noise (zero shimmer, zero banding)
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Accurate Planckian blackbody Kelvin (1800K..7500K) to normalized linear RGB
vec3 kelvinToLinearRgb(float kelvin) {
  float t = clamp(kelvin, 1500.0, 12000.0) / 100.0;
  vec3 c;
  if (t <= 66.0) {
    c.r = 1.0;
  } else {
    c.r = clamp(1.292936186 * pow(max(t - 60.0, 0.001), -0.1332047592), 0.0, 1.0);
  }
  if (t <= 66.0) {
    c.g = clamp(0.3900815788 * log(max(t, 1.0)) - 0.6318414438, 0.0, 1.0);
  } else {
    c.g = clamp(1.129890861 * pow(max(t - 60.0, 0.001), -0.0755148492), 0.0, 1.0);
  }
  if (t >= 66.0) {
    c.b = 1.0;
  } else if (t <= 19.0) {
    c.b = 0.0;
  } else {
    c.b = clamp(0.5432067891 * log(max(t - 10.0, 1.0)) - 1.1962540891, 0.0, 1.0);
  }
  vec3 lin = pow(max(c, vec3(0.002)), vec3(2.2));
  // Subtle cool moonlight blue tint above 5600K so 6800K reads unmistakably cool
  float coolPush = smoothstep(5400.0, 7500.0, kelvin);
  lin = mix(lin, lin * vec3(0.70, 0.90, 1.32), coolPush * 0.72);
  float lum = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  return lin / max(lum, 0.08);
}

vec3 toRoomPos(vec2 uv, float z) {
  return vec3(uv.x * uImageAspect, uv.y, z * uDepthScale);
}

vec3 decodeNormal(vec3 encoded) {
  vec3 n = encoded * 2.0 - 1.0;
  n.y *= uNormalYSign;
  n.xy *= uNormalStrength;
  n.z = max(n.z, 0.14);
  return normalize(n);
}

// GGX Microfacet BRDF helpers
float distGGX(float NdotH, float roughness) {
  float a = roughness * roughness;
  float a2 = a * a;
  float denom = (NdotH * NdotH) * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 0.0001);
}

float geomSchlickGGX(float NdotV, float roughness) {
  float r = roughness + 1.0;
  float k = (r * r) / 8.0;
  return NdotV / max(NdotV * (1.0 - k) + k, 0.0001);
}

float geomSmith(float NdotV, float NdotL, float roughness) {
  return geomSchlickGGX(NdotV, roughness) * geomSchlickGGX(NdotL, roughness);
}

vec3 fresnelSchlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

// Closest point on 3D segment [a, b] to point p
vec3 closestPointOnSegment(vec3 p, vec3 a, vec3 b) {
  vec3 ab = b - a;
  float lenSq = max(dot(ab, ab), 0.00001);
  float t = clamp(dot(p - a, ab) / lenSq, 0.0, 1.0);
  return a + ab * t;
}

// Procedural deterministic rain rivulets & elongated glistening teardrops on window glass panes
vec3 evalWindowRain(vec2 uv, float time, float reducedMotion) {
  float speed = mix(1.0, 0.05, reducedMotion);
  vec2 dropNorm = vec2(0.0);
  float wetness = 0.0;

  // Layer 1: elongated vertical sliding teardrops with meandering wet rivulet trails
  vec2 grid1 = vec2(74.0, 8.5);
  vec2 st1 = uv * grid1;
  st1.y -= time * 0.24 * speed;
  vec2 id1 = floor(st1);
  vec2 f1 = fract(st1) - 0.5;
  vec2 rnd1 = hash22(id1 + 17.3);
  if (rnd1.x > 0.36) {
    float phase = time * (0.58 + rnd1.y * 0.72) * speed + rnd1.x * 6.2831;
    float dropY = sin(phase + sin(phase) * 0.42) * 0.30;
    float wiggle = sin(st1.y * 4.2 + rnd1.y * 12.0) * 0.055;
    float dropX = (rnd1.x - 0.5) * 0.46 + wiggle;

    // Elongated teardrop head (narrower in X, taller in Y)
    vec2 dVec1 = f1 - vec2(dropX, dropY);
    dVec1.x *= 2.15;
    dVec1.y *= 1.05;
    float r1 = length(dVec1);
    float mask1 = smoothstep(0.125, 0.022, r1);
    dropNorm += dVec1 * mask1 * 7.2;
    wetness += mask1 * 0.78;

    // Long slender glistening rain streak trailing above the teardrop
    float trailX = abs(f1.x - dropX);
    float trailMask = smoothstep(0.028, 0.004, trailX)
                    * smoothstep(dropY + 0.02, dropY - 0.58, f1.y)
                    * smoothstep(-0.49, -0.18, f1.y);
    wetness += trailMask * 0.44;
    dropNorm.x += (f1.x - dropX) * trailMask * 5.2;
    dropNorm.y += -0.15 * trailMask;
  }

  // Layer 2: slender secondary vertical rain streaks (drives specular normal glints, zero polka dots)
  vec2 grid2 = vec2(138.0, 16.0);
  vec2 st2 = uv * grid2;
  st2.y -= time * 0.14 * speed;
  vec2 id2 = floor(st2);
  vec2 f2 = fract(st2) - 0.5;
  vec2 rnd2 = hash22(id2 + 91.7);
  if (rnd2.x > 0.54) {
    float sx = (rnd2.x - 0.5) * 0.5 + sin(st2.y * 5.0 + rnd2.y * 9.0) * 0.04;
    float sy = (rnd2.y - 0.5) * 0.42;
    vec2 dVec2 = f2 - vec2(sx, sy);
    dVec2.x *= 2.6;
    dVec2.y *= 0.85;
    float r2 = length(dVec2);
    float mask2 = smoothstep(0.11, 0.02, r2);
    dropNorm += dVec2 * mask2 * 4.8;
    wetness += mask2 * 0.32;

    float fineTrail = smoothstep(0.022, 0.004, abs(f2.x - sx))
                    * smoothstep(sy, sy - 0.48, f2.y)
                    * smoothstep(-0.48, -0.22, f2.y);
    dropNorm.x += (f2.x - sx) * fineTrail * 3.4;
    wetness += fineTrail * 0.22;
  }

  return vec3(dropNorm, clamp(wetness, 0.0, 1.0));
}

// Deterministic Storm / Lightning envelope (strictly calm under reducedMotion)
float evalStormIntensity(float time, float reducedMotion) {
  if (reducedMotion >= 0.5) {
    return 0.84 + 0.08 * sin(time * 0.52);
  }
  float cycle = mod(time, 4.8);
  float bolt1 = exp(-pow((cycle - 0.52) / 0.075, 2.0)) * 1.45;
  float bolt2 = exp(-pow((cycle - 0.78) / 0.14, 2.0)) * 2.05;
  float afterglow = exp(-max(0.0, cycle - 0.80) * 2.2) * step(0.76, cycle) * 0.58;
  float sheet = exp(-pow((cycle - 3.10) / 0.32, 2.0)) * 0.82;
  return 0.28 + bolt1 + bolt2 + afterglow + sheet;
}

// Analytical PCSS soft shadow projection for a foreground RGBA layer (zero ray-step banding!)
float projectForegroundShadow(
  sampler2D layerAlbedo,
  vec2 startUv,
  float startZ,
  vec2 lightUv,
  float lightZ,
  float planeZ,
  vec2 layerDelta,
  float lightRadius,
  float jitter
) {
  float denom = lightZ - startZ;
  if (denom <= 0.025 || startZ >= planeZ - 0.01) return 0.0;

  float tHit = (planeZ - startZ) / denom;
  if (tHit <= 0.015 || tHit >= 0.992) return 0.0;

  vec2 hitUv = mix(startUv, lightUv, tHit) + layerDelta;
  // Physical PCSS penumbra radius: crisp near contact, lush cinematic blur on distant walls
  float sepRatio = tHit / max(1.0 - tHit, 0.32);
  float penR = clamp(lightRadius * 0.056 * sepRatio, 0.0022, 0.026);

  // Early out if projection + penumbra radius lies completely outside image bounds
  if (hitUv.x < -penR || hitUv.x > 1.0 + penR || hitUv.y < -penR || hitUv.y > 1.0 + penR) {
    return 0.0;
  }

  // 12-tap IGN-rotated Vogel disk PCF for buttery-smooth soft penumbra (zero Moire/stripes)
  const int TAPS = 12;
  const float GOLDEN_ANGLE = 2.39996323;
  float rot = jitter * 6.2831853;
  vec2 aspectInv = vec2(1.0 / uImageAspect, 1.0);

  float occSum = 0.0;
  float weightSum = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float r = sqrt((float(i) + 0.5) / float(TAPS));
    float theta = float(i) * GOLDEN_ANGLE + rot;
    vec2 ofs = vec2(cos(theta), sin(theta)) * (r * penR) * aspectInv;
    vec2 sUv = hitUv + ofs;
    float w = 1.0 - r * 0.35;
    weightSum += w;
    if (sUv.x > 0.001 && sUv.x < 0.999 && sUv.y > 0.001 && sUv.y < 0.999) {
      float a = texture(layerAlbedo, sUv).a;
      occSum += smoothstep(0.08, 0.56, a) * w;
    }
  }

  // Subtle depth attenuation keeps distant foreground shadows bold and unmistakable
  float distFade = mix(1.0, 0.92, clamp(tHit, 0.0, 1.0));
  return clamp((occSum / max(weightSum, 0.001)) * distFade, 0.0, 1.0);
}

// 60-step tMax-clamped z-scene ray march + analytical PCSS z-mid/z-near shadows + 8-step micro-contact shadow
float computeShadow(
  vec2 startUv,
  float startZ,
  vec3 N,
  vec3 lightPos3D,
  vec2 lightUv,
  float lightZ,
  float lightRadius,
  int surfaceLayer,
  vec2 midDelta,
  vec2 nearDelta,
  float jitter
) {
  vec3 fragPos3D = toRoomPos(startUv, startZ);
  vec3 toLight = lightPos3D - fragPos3D;
  float dist3D = length(toLight);
  if (dist3D < 0.002) return 1.0;

  vec3 L = toLight / dist3D;
  float ndotl = max(dot(N, L), 0.0);
  float baseBias = 0.015 + 0.022 * (1.0 - ndotl);

  float maxOcc = 0.0;

  // 1. Exact analytical PCSS soft shadows from foreground z-near & z-mid layers
  // Effective projection lightZ sits naturally forward of z-near so throw stays ~2.2-2.6x across room walls
  float fgLightZ = max(lightZ + 0.24, 1.24);
  if (surfaceLayer < 2) {
    float nearPlaneZ = mix(uNearZRange.x, uNearZRange.y, 0.12);
    float nearOcc = projectForegroundShadow(
      uNearAlbedo, startUv, startZ, lightUv, fgLightZ, nearPlaneZ, nearDelta, lightRadius, jitter
    );
    maxOcc = max(maxOcc, nearOcc * 0.96);
  }
  if (surfaceLayer < 1) {
    float midPlaneZ = mix(uMidZRange.x, uMidZRange.y, 0.32);
    float midOcc = projectForegroundShadow(
      uMidAlbedo, startUv, startZ, lightUv, fgLightZ, midPlaneZ, midDelta, lightRadius, jitter
    );
    maxOcc = max(maxOcc, midOcc * 0.96);
  }

  // 2. 60-step tMax-clamped z-scene heightfield ray march with 3-tap perpendicular soft penumbra
  if (surfaceLayer == 0 && maxOcc < 0.98) {
    // Clamp march strictly to where ray can still intersect z-scene (doubles effective step density!)
    float tMax = clamp((uSceneZRange.y + 0.07 - startZ) / max(lightZ - startZ, 0.06), 0.10, 1.0);
    const int SHADOW_STEPS = 60;
    float dt = tMax / float(SHADOW_STEPS);

    vec2 rayDir2D = lightUv - startUv;
    float rayLen2D = length(rayDir2D);
    vec2 perpUv = (rayLen2D > 0.001)
      ? (vec2(-rayDir2D.y, rayDir2D.x) / rayLen2D) * vec2(1.0 / uImageAspect, 1.0)
      : vec2(0.0, 1.0);

    for (int i = 0; i < SHADOW_STEPS; i++) {
      float t = (float(i) + jitter) * dt;
      if (t < 0.014) continue;

      vec2 rayUv = mix(startUv, lightUv, t);
      if (rayUv.x < 0.001 || rayUv.x > 0.999 || rayUv.y < 0.001 || rayUv.y > 0.999) {
        break;
      }

      float rayZ = mix(startZ, lightZ, t) + baseBias * (1.0 - t * 0.45);
      // Generous distance-dependent vertical penumbra removes hard triangle cliffs & IGN stipple
      float penumbra = max(0.034, lightRadius * t * 0.90);

      if (rayZ > uSceneZRange.y + penumbra) {
        break;
      }

      float sD0 = texture(uSceneDepth, rayUv).r;
      float sZ0 = mix(uSceneZRange.x, uSceneZRange.y, sD0);
      float occStep = smoothstep(0.0, penumbra, sZ0 - rayZ);

      // Smooth 3-tap perpendicular XY filter widens cast-shadow edges across steep object silhouettes
      if (t > 0.032) {
        float sp = clamp(lightRadius * t * 0.052, 0.0010, 0.0090);
        vec2 uvA = clamp(rayUv + perpUv * sp, vec2(0.001), vec2(0.999));
        vec2 uvB = clamp(rayUv - perpUv * sp, vec2(0.001), vec2(0.999));
        float sZA = mix(uSceneZRange.x, uSceneZRange.y, texture(uSceneDepth, uvA).r);
        float sZB = mix(uSceneZRange.x, uSceneZRange.y, texture(uSceneDepth, uvB).r);
        float occA = smoothstep(0.0, penumbra, sZA - rayZ);
        float occB = smoothstep(0.0, penumbra, sZB - rayZ);
        occStep = occStep * 0.50 + (occA + occB) * 0.25;
      }

      if (occStep > 0.001) {
        float selfRamp = smoothstep(0.014, 0.055, t);
        // Translucent dielectric glass (bell jar, apothecary bottles) transmits partial light cleanly
        vec4 occMat = texture(uSceneMaterial, rayUv);
        float isGlass = smoothstep(0.24, 0.12, occMat.g) * smoothstep(0.28, 0.12, occMat.b) * (1.0 - occMat.a);
        float density = mix(0.96, 0.64, isGlass);
        maxOcc = max(maxOcc, occStep * selfRamp * density);
        if (maxOcc > 0.985) break;
      }
    }
  }

  // 3. 8-step velvety micro-contact shadow pass for crisp grounding on gears, tools, and masonry
  vec2 dir2D = lightUv - startUv;
  float dist2D = length(dir2D);
  float contactOcc = 0.0;
  if (dist2D > 0.004 && maxOcc < 0.96) {
    vec2 stepDir = dir2D / dist2D;
    float maxReach = min(dist2D, 0.036);
    float dzPerUv = (lightZ - startZ) / max(dist2D, 0.001);
    float contactBias = 0.011 + 0.012 * (1.0 - ndotl);
    float cAccum = 0.0;

    const int CONTACT_STEPS = 8;
    for (int k = 1; k <= CONTACT_STEPS; k++) {
      float f = (float(k) - 0.35 + (jitter - 0.5) * 0.32) / float(CONTACT_STEPS);
      float dStep = f * maxReach;
      vec2 cUv = startUv + stepDir * dStep;
      if (cUv.x < 0.001 || cUv.x > 0.999 || cUv.y < 0.001 || cUv.y > 0.999) break;
      float cRayZ = startZ + dzPerUv * dStep + contactBias;

      float cOccZ = 0.0;
      float cAlpha = 1.0;
      if (surfaceLayer == 0) {
        cOccZ = mix(uSceneZRange.x, uSceneZRange.y, texture(uSceneDepth, cUv).r);
      } else if (surfaceLayer == 1) {
        vec2 mUv = clamp(cUv + midDelta, vec2(0.0005), vec2(0.9995));
        cAlpha = smoothstep(0.08, 0.5, texture(uMidAlbedo, mUv).a);
        cOccZ = mix(uMidZRange.x, uMidZRange.y, texture(uMidDepth, mUv).r);
      } else {
        vec2 nUv = clamp(cUv + nearDelta, vec2(0.0005), vec2(0.9995));
        cAlpha = smoothstep(0.08, 0.5, texture(uNearAlbedo, nUv).a);
        cOccZ = mix(uNearZRange.x, uNearZRange.y, texture(uNearDepth, nUv).r);
      }

      float cDiff = cOccZ - cRayZ;
      if (cDiff > 0.0) {
        float falloff = 1.0 - f * 0.4;
        cAccum += smoothstep(0.0, 0.022, cDiff) * cAlpha * falloff;
      }
    }
    contactOcc = clamp(cAccum * 0.38, 0.0, 1.0);
  }

  float totalOcc = clamp(max(maxOcc, contactOcc * 0.65), 0.0, 1.0);
  return 1.0 - totalOcc * uShadowStrength;
}

// Coarse shadow check for volumetric dust motes (12 steps)
float computeDustShadow(vec2 uv, float z, vec2 lightUv, float lightZ, vec2 midDelta, vec2 nearDelta, float jitter) {
  float midThick = max(0.24, (uMidZRange.y - uMidZRange.x) * 1.15);
  float nearThick = max(0.20, (uNearZRange.y - uNearZRange.x) * 1.25);
  float occ = 0.0;
  for (int i = 1; i <= 12; i++) {
    float t = (float(i) - 0.5 + jitter * 0.6) / 12.0;
    vec2 rUv = mix(uv, lightUv, t);
    if (rUv.x < 0.002 || rUv.x > 0.998 || rUv.y < 0.002 || rUv.y > 0.998) break;
    float rZ = mix(z, lightZ, t);
    if (rZ < uNearZRange.y && rZ > uNearZRange.x - nearThick) {
      float nA = texture(uNearAlbedo, clamp(rUv + nearDelta, vec2(0.001), vec2(0.999))).a;
      if (nA > 0.25) occ = max(occ, nA * 0.85);
    }
    if (rZ < uMidZRange.y && rZ > uMidZRange.x - midThick) {
      float mA = texture(uMidAlbedo, clamp(rUv + midDelta, vec2(0.001), vec2(0.999))).a;
      if (mA > 0.35) occ = max(occ, mA * 0.75);
    }
    if (occ > 0.8) break;
  }
  return 1.0 - occ;
}

// Compute active light contribution at a shaded surface
vec3 shadeSurface(
  vec2 baseUv,
  vec3 albedoSrgb,
  vec3 N,
  float z,
  float ao,
  float roughness,
  float metallic,
  float windowMask,
  int surfaceLayer,
  vec2 midDelta,
  vec2 nearDelta,
  float jitter
) {
  vec3 albedoLin = pow(max(albedoSrgb, vec3(0.002)), vec3(2.2));
  vec3 fragPos = toRoomPos(baseUv, z);
  vec3 camPos = vec3(0.5 * uImageAspect, 0.5, 2.35);
  vec3 V = normalize(camPos - fragPos);

  // Window glass rain perturbation on z-scene panes
  float rainSparkle = 0.0;
  if (surfaceLayer == 0 && windowMask > 0.04) {
    vec3 rain = evalWindowRain(baseUv, uTime, uReducedMotion);
    N = normalize(N + vec3(rain.xy * windowMask * 0.42, 0.0));
    rainSparkle = rain.z * windowMask;
    roughness = mix(roughness, 0.06, rainSparkle * 0.85);
  }

  float NdotV = max(dot(N, V), 0.04);
  vec3 F0 = mix(vec3(0.04), albedoLin * vec3(1.12, 0.98, 0.78), metallic);

  vec3 lightRgb = kelvinToLinearRgb(uKelvin);

  // Determine effective light position, shadow target, beam attenuation, and specular point
  vec3 lightPosDiff;
  vec3 lightPosSpec;
  vec2 shadowUv;
  float shadowZ;
  float lightRadius;
  float beamFactor = 1.0;
  float lightPower = 1.0;

  if (uLightMode == 0 || uLightMode == 1) {
    // Spot (0) and Point (1) blend continuously via uSpotPointBlend with zero pop
    float ptBlend = clamp(uSpotPointBlend, 0.0, 1.0);

    // Handheld spot emitter slightly offset toward center-bottom so beam angles naturally into cursor
    vec2 spotOffset = (vec2(0.5, 0.56) - uLightUv) * 0.16;
    vec2 spotEmitUv = clamp(uLightUv + spotOffset, vec2(0.03), vec2(0.97));
    float spotZ = max(uLightZ, 1.06);
    vec3 spotEmitPos = toRoomPos(spotEmitUv, spotZ);
    vec3 spotAimPos = toRoomPos(uLightUv, 0.34);
    vec3 spotDir = normalize(spotAimPos - spotEmitPos);
    vec3 emitToFrag = normalize(fragPos - spotEmitPos);
    float cosAngle = dot(emitToFrag, spotDir);

    // Cone angular radii controlled by intensity/radius slider
    float coneScale = mix(0.76, 1.32, clamp((uIntensity - 0.45) / 1.2, 0.0, 1.0));
    float innerCos = cos(0.24 * coneScale);
    float outerCos = cos(0.46 * coneScale);
    float spillCos = cos(0.72 * coneScale);
    float coreBeam = smoothstep(outerCos, innerCos, cosAngle);
    float spillBeam = smoothstep(spillCos, outerCos, cosAngle) * 0.24;
    float spotCone = coreBeam + spillBeam;

    // Point lantern hovers just forward of hanging pendulums so all 3 planes cast clean 360-degree radial shadows
    float pointZ = mix(1.01, 1.05, clamp((uIntensity - 0.45) / 1.2, 0.0, 1.0));
    vec3 pointPos = toRoomPos(uLightUv, pointZ);

    lightPosDiff = mix(spotEmitPos, pointPos, ptBlend);
    lightPosSpec = lightPosDiff;
    shadowUv = mix(spotEmitUv, uLightUv, ptBlend);
    shadowZ = mix(spotZ, pointZ, ptBlend);
    lightRadius = mix(0.095, 0.145, ptBlend);
    beamFactor = mix(spotCone, 1.0, ptBlend);
    lightPower = mix(2.75, 2.35, ptBlend);
  } else if (uLightMode == 2) {
    // Neon: elongated glowing workshop tube strip (closest-point-on-segment area lighting)
    vec3 center = toRoomPos(uLightUv, 1.02);
    vec3 tubeAxis = normalize(vec3(0.96, -0.24, 0.0));
    float halfLen = 0.24 * mix(0.8, 1.25, clamp((uIntensity - 0.45) / 1.2, 0.0, 1.0));
    vec3 segA = center - tubeAxis * halfLen;
    vec3 segB = center + tubeAxis * halfLen;

    lightPosDiff = closestPointOnSegment(fragPos, segA, segB);

    // Karis representative-point specular along segment for linear streaks on brass & glass
    vec3 R = reflect(-V, N);
    vec3 L0 = segA - fragPos;
    vec3 Ld = segB - segA;
    float RdotLd = dot(R, Ld);
    float L0dotR = dot(L0, R);
    float L0dotLd = dot(L0, Ld);
    float LdLenSq = dot(Ld, Ld);
    float tSpec = clamp((L0dotR * RdotLd - L0dotLd) / max(LdLenSq - RdotLd * RdotLd, 0.0001), 0.0, 1.0);
    lightPosSpec = segA + Ld * tSpec;

    shadowUv = clamp(vec2(lightPosDiff.x / uImageAspect, lightPosDiff.y), vec2(0.01), vec2(0.99));
    shadowZ = lightPosDiff.z / max(uDepthScale, 0.001);
    lightRadius = 0.22;
    beamFactor = 1.0;
    lightPower = 2.45;
  } else {
    // Storm / Lightning sweeping from left window across entire workshop
    float stormEnv = evalStormIntensity(uTime, uReducedMotion);
    vec2 stormUv = vec2(clamp(uWindowUv.x + 0.04, 0.04, 0.30), clamp(uWindowUv.y - 0.03, 0.15, 0.65));
    float stormZ = 1.00;
    lightPosDiff = toRoomPos(stormUv, stormZ);
    lightPosSpec = lightPosDiff;
    shadowUv = stormUv;
    shadowZ = stormZ;
    lightRadius = 0.18;
    // Directional sweep across room from left window
    float sweep = smoothstep(-0.25, 0.35, baseUv.x - uWindowUv.x + 0.32);
    beamFactor = sweep * stormEnv;
    lightPower = 2.85;
    vec3 stormBlue = vec3(0.66, 0.86, 1.38);
    lightRgb = mix(lightRgb, stormBlue, 0.58);
  }

  // Inverse-square smooth distance attenuation (slightly tighter sculptural falloff in Point mode)
  vec3 diffVec = lightPosDiff - fragPos;
  float dist = length(diffVec);
  vec3 L = diffVec / max(dist, 0.0001);

  float isPoint = (uLightMode == 0 || uLightMode == 1) ? clamp(uSpotPointBlend, 0.0, 1.0) : 0.0;
  float radiusScale = mix(0.65, 1.45, clamp((uIntensity - 0.45) / 1.2, 0.0, 1.0));
  float falloffTight = mix(1.0, 1.55, isPoint);
  float atten = 1.0 / (0.24 + (dist * dist * falloffTight) / max(0.32 * radiusScale * radiusScale, 0.08));
  // Smooth far edge falloff so Point mode stays moody around outer corners while radial shadows pop
  float maxRange = mix(2.35, 1.78, isPoint);
  float rangeFade = clamp(1.0 - pow(dist / (maxRange * radiusScale), 2.6), 0.0, 1.0);
  atten *= rangeFade;

  // Real-time 3D ray-marched shadow + analytical PCSS foreground shadows + micro-contact shadow
  float shadowVis = 1.0;
  if (beamFactor * atten > 0.004) {
    shadowVis = computeShadow(
      baseUv, z, N, lightPosDiff, shadowUv, shadowZ, lightRadius, surfaceLayer, midDelta, nearDelta, jitter
    );
  }
  // Rich sculpted shadow contrast with subtle indirect room bounce
  float shadowTerm = mix(0.045, 1.0, shadowVis);

  // Diffuse & GGX Specular shading
  float NdotL = max(dot(N, L), 0.0);
  float wrapNdotL = clamp((dot(N, L) + 0.14) / 1.14, 0.0, 1.0);

  vec3 Lspec = normalize(lightPosSpec - fragPos);
  float NdotLSpec = max(dot(N, Lspec), 0.0);
  vec3 H = normalize(Lspec + V);
  float NdotH = max(dot(N, H), 0.0);
  float HdotV = max(dot(H, V), 0.0);

  float D = distGGX(NdotH, roughness);
  float G = geomSmith(NdotV, max(NdotLSpec, 0.001), roughness);
  vec3 F = fresnelSchlick(HdotV, F0);

  vec3 specNum = D * G * F;
  float specDen = max(4.0 * NdotV * max(NdotLSpec, 0.02), 0.001);
  vec3 specular = (specNum / specDen) * NdotLSpec;
  // Boost warm brass & crisp glass response slightly so craftsmanship sparkles
  float specBoost = mix(1.0, 1.48, metallic) + rainSparkle * 1.15;
  specular *= specBoost;

  // Subtle specular glints restricted strictly to polished brass & wet window glass
  float glintEligible = clamp(smoothstep(0.52, 0.85, metallic) + rainSparkle * 0.8, 0.0, 1.0);
  float glintMask = smoothstep(0.965, 0.999, NdotH) * smoothstep(0.32, 0.10, roughness) * glintEligible;
  vec3 glint = mix(vec3(1.0), F0, metallic) * glintMask * 0.95;

  vec3 kD = (vec3(1.0) - F) * (1.0 - metallic * 0.78);
  vec3 diffuse = (kD * albedoLin / PI) * wrapNdotL * 2.85;

  vec3 radiance = lightRgb * (lightPower * uIntensity * beamFactor * atten);
  vec3 directLit = (diffuse + specular + glint) * radiance * shadowTerm;

  // Secondary gentle cursor fill in Storm mode so user pointer stays responsive between strikes
  if (uLightMode == 3) {
    vec3 cursorPos = toRoomPos(uLightUv, 0.98);
    vec3 cVec = cursorPos - fragPos;
    float cDist = length(cVec);
    vec3 cL = cVec / max(cDist, 0.001);
    float cAtten = 1.0 / (0.35 + cDist * cDist * 4.5);
    float cWrap = clamp((dot(N, cL) + 0.15) / 1.15, 0.0, 1.0);
    vec3 cH = normalize(cL + V);
    float cSpec = pow(max(dot(N, cH), 0.0), mix(12.0, 64.0, 1.0 - roughness)) * 0.25;
    vec3 cursorCol = kelvinToLinearRgb(uKelvin);
    directLit += (albedoLin * cWrap * 0.75 + F0 * cSpec) * cursorCol * (cAtten * uIntensity * 0.42);
  }

  // Rich low-level cool midnight ambient fill (never crushed pure black)
  float winGlowDist = length((baseUv - uWindowUv) * vec2(uImageAspect, 1.0));
  float windowAmbient = exp(-winGlowDist * 1.95);
  vec3 midnightBase = vec3(0.032, 0.042, 0.068) * uAmbientLift;
  vec3 windowMoonFill = vec3(0.048, 0.072, 0.118) * windowAmbient * uAmbientLift;
  // Subtle directional normal lift from upper-left moon window
  float ambDir = clamp(dot(N, normalize(vec3(-0.55, -0.45, 0.70))) * 0.5 + 0.5, 0.25, 1.0);
  vec3 ambient = albedoLin * (midnightBase + windowMoonFill) * ao * ambDir * 1.35;

  // Subtle moonlight sheen + directional specular glints on wet window rain streaks (zero flat polka dots)
  if (surfaceLayer == 0 && windowMask > 0.04) {
    float moonRim = pow(1.0 - NdotV, 2.6);
    vec3 moonDir = normalize(vec3(-0.35, -0.58, 0.74));
    vec3 moonHalf = normalize(moonDir + V);
    float dropMoonGlint = pow(max(dot(N, moonHalf), 0.0), 42.0) * rainSparkle;
    vec3 paneGlow = vec3(0.015, 0.028, 0.056) * (0.34 + rainSparkle * 0.16 + moonRim * 0.55)
                  + vec3(0.14, 0.21, 0.34) * dropMoonGlint * 1.15;
    if (uLightMode == 3) {
      paneGlow *= (0.75 + evalStormIntensity(uTime, uReducedMotion) * 1.65);
    }
    ambient += paneGlow * windowMask;
  }

  // Subtle ambient floor so dark areas settle into rich midnight charcoal (#0c0d12)
  vec3 shadowFloor = vec3(0.0045, 0.0052, 0.0085) * ao;

  return directLit + ambient + shadowFloor;
}

// Estimate PBR material properties for z-mid & z-near layers from albedo & depth
void estimateForegroundMaterial(vec3 albedo, float alpha, float rawDepth, out float ao, out float roughness, out float metallic) {
  float maxC = max(albedo.r, max(albedo.g, albedo.b));
  float minC = min(albedo.r, min(albedo.g, albedo.b));
  float chroma = maxC - minC;

  // Antique brass detection (warm gold/ochre hue)
  float warmBrass = smoothstep(0.04, 0.24, albedo.r - albedo.b)
                  * smoothstep(0.01, 0.16, albedo.g - albedo.b)
                  * smoothstep(0.10, 0.36, albedo.r);

  // Translucent glass or specular glass rim detection
  float glassBody = smoothstep(0.08, 0.35, alpha) * (1.0 - smoothstep(0.65, 0.94, alpha));
  float glassHighlight = smoothstep(0.42, 0.72, maxC) * (1.0 - smoothstep(0.08, 0.22, chroma));
  float glassFactor = clamp(glassBody + glassHighlight * 0.55, 0.0, 1.0);

  metallic = clamp(warmBrass * 0.86 * (1.0 - glassBody * 0.85) + 0.06, 0.0, 0.90);
  roughness = clamp(mix(0.64, 0.24, warmBrass) * mix(1.0, 0.20, glassFactor), 0.08, 0.88);
  ao = mix(0.64, 1.0, smoothstep(0.04, 0.50, rawDepth));
}

// Volumetric floating dust motes illuminated strictly where light hits and attenuated by shadows
vec3 evalDustMotes(vec2 baseUv, float surfaceZ, float nearAlpha, vec2 midDelta, vec2 nearDelta, float jitter) {
  float speed = mix(1.0, 0.05, uReducedMotion);
  vec3 lightRgb = kelvinToLinearRgb(uKelvin);
  if (uLightMode == 3) {
    lightRgb = mix(lightRgb, vec3(0.66, 0.86, 1.38), 0.55);
  }

  vec2 activeUv = (uLightMode == 3)
    ? vec2(clamp(uWindowUv.x + 0.04, 0.04, 0.30), clamp(uWindowUv.y - 0.03, 0.15, 0.65))
    : uLightUv;
  float activeZ = (uLightMode == 0) ? max(uLightZ, 1.06) : 0.96;
  vec3 activePos = toRoomPos(activeUv, activeZ);

  float dustAccum = 0.0;
  float layerZs[3] = float[3](0.42, 0.68, 0.88);
  float layerScales[3] = float[3](26.0, 19.0, 13.5);

  for (int l = 0; l < 3; l++) {
    float mz = layerZs[l];
    // Only render dust motes floating IN FRONT of the visible surface at this pixel
    if (mz <= surfaceZ + 0.02) continue;

    float sc = layerScales[l];
    vec2 drift = vec2(
      uTime * (0.012 + float(l) * 0.005) * speed,
      -uTime * (0.018 + float(l) * 0.007) * speed
    );
    vec2 p = (baseUv + drift) * vec2(sc * uImageAspect, sc);
    vec2 cell = floor(p);
    vec2 f = fract(p) - 0.5;
    vec2 rnd = hash22(cell + float(l) * 43.17);

    // Sparse natural distribution of delicate floating dust motes
    if (rnd.x < 0.83) continue;

    vec2 wobble = vec2(
      sin(uTime * (0.42 + rnd.y * 0.45) * speed + rnd.x * 6.2831),
      cos(uTime * (0.35 + rnd.x * 0.38) * speed + rnd.y * 6.2831)
    ) * 0.16;
    vec2 offset = (rnd - 0.5) * 0.54 + wobble;
    float d = length(f - offset);
    float radius = mix(0.022, 0.044, float(l) * 0.5);
    float mote = smoothstep(radius, radius * 0.10, d);
    mote = mote * mote;
    if (mote <= 0.001) continue;

    // Evaluate illumination at mote's 3D position
    vec3 motePos = toRoomPos(baseUv, mz);
    float dist = length(activePos - motePos);
    float radiusScale = mix(0.65, 1.45, clamp((uIntensity - 0.45) / 1.2, 0.0, 1.0));
    float atten = 1.0 / (0.32 + (dist * dist) / max(0.20 * radiusScale * radiusScale, 0.06));
    float beamRange = smoothstep(1.35 * radiusScale, 0.15, dist);

    float cone = 1.0;
    if ((uLightMode == 0 || uLightMode == 1) && uSpotPointBlend < 0.99) {
      vec2 spotOffset = (vec2(0.5, 0.56) - uLightUv) * 0.16;
      vec3 emitPos = toRoomPos(clamp(uLightUv + spotOffset, vec2(0.03), vec2(0.97)), max(uLightZ, 1.06));
      vec3 aimPos = toRoomPos(uLightUv, 0.34);
      float cosA = dot(normalize(motePos - emitPos), normalize(aimPos - emitPos));
      float spotCone = smoothstep(cos(0.46), cos(0.16), cosA);
      cone = mix(spotCone, 1.0, uSpotPointBlend);
    } else if (uLightMode == 3) {
      cone = evalStormIntensity(uTime, uReducedMotion) * 0.65;
    }

    float sh = computeDustShadow(baseUv, mz, activeUv, activeZ, midDelta, nearDelta, jitter);
    float twinkle = 0.68 + 0.32 * sin(uTime * 1.2 * speed + rnd.y * 19.0);
    dustAccum += mote * atten * beamRange * cone * sh * twinkle * (0.048 + float(l) * 0.015);
  }

  // Very subtle atmospheric beam haze for depth airiness
  float hazeDist = length((baseUv - activeUv) * vec2(uImageAspect, 1.0));
  float haze = exp(-hazeDist * 2.8) * 0.022 * uIntensity;
  if (uLightMode == 3) {
    haze *= evalStormIntensity(uTime, uReducedMotion) * 0.85;
  }

  // Subtle crisp physical filament bloom for Point lantern and Neon tube strip
  vec3 sourceGlow = vec3(0.0);
  // Smooth occlusion mask so Point lantern & Neon tube pass realistically BEHIND z-near pendulums/weights
  float frontOcc = max(smoothstep(0.81, 0.90, surfaceZ), smoothstep(0.12, 0.82, nearAlpha));
  if ((uLightMode == 0 || uLightMode == 1) && uSpotPointBlend > 0.05) {
    float ptW = clamp(uSpotPointBlend, 0.0, 1.0);
    float dBulb = length((baseUv - uLightUv) * vec2(uImageAspect, 1.0));
    float bulb = (exp(-dBulb * 44.0) * 0.22 + exp(-dBulb * 12.0) * 0.030) * ptW;
    sourceGlow += lightRgb * bulb * (1.0 - frontOcc * 0.95) * uIntensity;
  } else if (uLightMode == 2) {
    vec3 p2 = vec3(baseUv.x * uImageAspect, baseUv.y, 0.0);
    vec3 c2 = vec3(uLightUv.x * uImageAspect, uLightUv.y, 0.0);
    vec3 axis2 = normalize(vec3(0.96, -0.24, 0.0));
    float halfLen = 0.24 * mix(0.8, 1.25, clamp((uIntensity - 0.45) / 1.2, 0.0, 1.0));
    vec3 q = closestPointOnSegment(p2, c2 - axis2 * halfLen, c2 + axis2 * halfLen);
    float dTube = length(p2 - q);
    float tubeCore = exp(-dTube * 65.0) * 0.55 + exp(-dTube * 14.0) * 0.10;
    sourceGlow += lightRgb * tubeCore * (1.0 - frontOcc * 0.96) * uIntensity;
  }

  return lightRgb * (dustAccum * uIntensity + haze) + sourceGlow;
}

// ACES-inspired filmic tone mapping keeping warm brass & highlights rich
vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  // Cover-fit 16:9 workshop inside arbitrary viewport (390x844 to 3840x2160)
  float viewAspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 coverScale = (viewAspect > uImageAspect)
    ? vec2(1.0, uImageAspect / viewAspect)
    : vec2(viewAspect / uImageAspect, 1.0);

  // Zero camera movement by default; 5.5% overscan only when Depth Drift is ON
  // Guarantees zero border clamping or edge detachment up to |drift| = 0.50 across all 3 planes
  float overscan = mix(1.0, 1.0 / 1.055, uParallaxStrength);
  vec2 baseUv = (vScreenUv - 0.5) * coverScale * overscan + 0.5;
  vec2 drift = uParallaxOffset * uParallaxStrength;

  // Pivot around mid-room plane so background & foreground separate in silky 2.5D parallax
  vec2 uvScene = clamp(baseUv + drift * 0.014, vec2(0.0005), vec2(0.9995));
  vec2 uvMidRaw = baseUv - drift * 0.016;
  vec2 uvNearRaw = baseUv - drift * 0.048;

  vec2 midDelta = uvMidRaw - uvScene;
  vec2 nearDelta = uvNearRaw - uvScene;

  float midInBounds = step(0.0, uvMidRaw.x) * step(uvMidRaw.x, 1.0) * step(0.0, uvMidRaw.y) * step(uvMidRaw.y, 1.0);
  float nearInBounds = step(0.0, uvNearRaw.x) * step(uvNearRaw.x, 1.0) * step(0.0, uvNearRaw.y) * step(uvNearRaw.y, 1.0);

  vec4 midTex = texture(uMidAlbedo, clamp(uvMidRaw, vec2(0.0005), vec2(0.9995)));
  midTex.a *= midInBounds;
  vec4 nearTex = texture(uNearAlbedo, clamp(uvNearRaw, vec2(0.0005), vec2(0.9995)));
  nearTex.a *= nearInBounds;

  float jitter = ign(gl_FragCoord.xy);

  vec3 litColor = vec3(0.0);
  float topZ = uSceneZRange.x;

  // Shade visible layers cleanly and alpha-composite at anti-aliased edges / glass
  // Avoids depth-interpolation silhouette halos and keeps 98% of pixels to a single shadeSurface call
  bool needBg = nearTex.a < 0.985;
  bool needScene = needBg && (midTex.a < 0.985);
  bool needMid = needBg && (midTex.a > 0.015);
  bool needNear = nearTex.a > 0.015;

  vec3 bgColor = vec3(0.0);
  float bgZ = uSceneZRange.x;

  if (needScene) {
    vec3 sAlb = texture(uSceneAlbedo, uvScene).rgb;
    float sRawD = texture(uSceneDepth, uvScene).r;
    float sZ = mix(uSceneZRange.x, uSceneZRange.y, sRawD);
    vec3 sN = decodeNormal(texture(uSceneNormal, uvScene).rgb);
    vec4 sMat = texture(uSceneMaterial, uvScene);
    float sAo = mix(0.32, 1.0, sMat.r);
    float sRough = clamp(sMat.g, 0.07, 0.96);
    float sMetal = clamp(sMat.b, 0.0, 0.94);
    float sWin = sMat.a;

    bgColor = shadeSurface(
      uvScene, sAlb, sN, sZ, sAo, sRough, sMetal, sWin, 0, midDelta, nearDelta, jitter
    );
    bgZ = sZ;
  }

  if (needMid) {
    vec2 mUvClamped = clamp(uvMidRaw, vec2(0.0005), vec2(0.9995));
    float mRawD = texture(uMidDepth, mUvClamped).r;
    float mZ = mix(uMidZRange.x, uMidZRange.y, mRawD);
    vec3 mN = decodeNormal(texture(uMidNormal, mUvClamped).rgb);
    float mAo, mRough, mMetal;
    estimateForegroundMaterial(midTex.rgb, midTex.a, mRawD, mAo, mRough, mMetal);

    vec3 midLit = shadeSurface(
      uvScene, midTex.rgb, mN, mZ, mAo, mRough, mMetal, 0.0, 1, midDelta, nearDelta, jitter
    );
    bgColor = needScene ? mix(bgColor, midLit, midTex.a) : midLit;
    bgZ = needScene ? mix(bgZ, mZ, step(0.45, midTex.a)) : mZ;
  }

  litColor = bgColor;
  topZ = bgZ;

  if (needNear) {
    vec2 nUvClamped = clamp(uvNearRaw, vec2(0.0005), vec2(0.9995));
    float nRawD = texture(uNearDepth, nUvClamped).r;
    float nZ = mix(uNearZRange.x, uNearZRange.y, nRawD);
    vec3 nN = decodeNormal(texture(uNearNormal, nUvClamped).rgb);
    float nAo, nRough, nMetal;
    estimateForegroundMaterial(nearTex.rgb, nearTex.a, nRawD, nAo, nRough, nMetal);

    vec3 nearLit = shadeSurface(
      uvScene, nearTex.rgb, nN, nZ, nAo, nRough, nMetal, 0.0, 2, midDelta, nearDelta, jitter
    );
    litColor = needBg ? mix(litColor, nearLit, nearTex.a) : nearLit;
    topZ = needBg ? mix(topZ, nZ, step(0.45, nearTex.a)) : nZ;
  }

  // Volumetric shadow-attenuated dust motes & physical lantern/neon glow
  litColor += evalDustMotes(uvScene, topZ, nearTex.a, midDelta, nearDelta, jitter);

  // Subtle edge vignette for natural optical framing without crushing borders to pure black
  vec2 vigUv = vScreenUv - 0.5;
  float vig = 1.0 - dot(vigUv, vigUv) * 0.24;
  litColor *= clamp(vig, 0.72, 1.0);

  // Filmic tone mapping + gamma + subtle deterministic dither to prevent 8-bit shadow banding
  vec3 mapped = acesToneMap(litColor * 1.18);
  vec3 srgb = pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2));
  // Ensure midnight floor never crushes to pure black (keeps subtle deep slate tone)
  srgb = max(srgb, vec3(0.036, 0.040, 0.056));
  srgb += (jitter - 0.5) * (1.2 / 255.0);

  fragColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
}
`;
