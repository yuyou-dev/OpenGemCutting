import { FRAGMENT_SHADER } from './opticsWebglRenderer.js';

const replaceOnce = (source, anchor, replacement) => {
  if (source.split(anchor).length !== 2) throw new Error(`Optics shader anchor must occur once: ${anchor}`);
  return source.replace(anchor, replacement);
};

export const MAX_STUDIO_BOUNCES = 32;
/** Uniform-block capacity (16 KB, the WebGL 2 minimum). Larger solids read the
 * same layout from the plane texture instead; nothing is dropped. */
export const STUDIO_BLOCK_TEXELS = 1024;

// Shared with the other polished environments: Fresnel, half-space entry, the
// mesh tracer and the light field. The convex path below is specific to this renderer.
let base = FRAGMENT_SHADER.slice(0, FRAGMENT_SHADER.indexOf('vec3 sceneBackground('));
base = replaceOnce(base, 'uniform vec2 uResolution;', `uniform sampler2D uPrevious;
uniform float uBlend;            // weight of this pass in the running mean
uniform vec2 uJitter;            // subpixel offset
uniform mat3 uLightFrame;        // gem to studio; turns the stone under fixed lights
uniform vec4 uOrbitLight;        // direction and radiance of the travelling softbox
uniform vec3 uIors;
uniform mat3 uBasis;             // columns: RGB light seen by each wavelength
uniform mat3 uResolve;           // three spectral samples to linear RGB
uniform vec3 uAbsorptions;       // per wavelength
uniform int uRingCount;
uniform int uGroupStart;         // every plane first, then rings, then mirror groups
uniform ivec4 uGroupEnds;        // ends of quads, x pairs, y pairs, singles
uniform vec2 uResolution;`);
base = replaceOnce(base, 'vec3 worldDirection = normalize(rawDirection);', 'vec3 worldDirection = normalize(uLightFrame * rawDirection);');
base = replaceOnce(base, 'if (uEnvironment == 4) return studioField(direction);', `if (uEnvironment == 4) {
    vec3 field = studioField(direction);
    if (uOrbitLight.w > 0.0) field += vec3(1.0, 1.008, 1.03) * uOrbitLight.w * studioBox(worldDirection, uOrbitLight.xyz, vec2(0.32, 0.20));
    return field;
  }`);

base = replaceOnce(base, `vec4 planeAt(int index) {
  int width = textureSize(uPlanes, 0).x;
`, `#ifdef STUDIO_BLOCK
layout(std140) uniform StudioPlanes { vec4 studioPlanes[${STUDIO_BLOCK_TEXELS}]; };
#endif
vec4 planeAt(int index) {
#ifdef STUDIO_BLOCK
  return studioPlanes[index];
#endif
  int width = textureSize(uPlanes, 0).x;
`);

/** One pass: a jittered camera ray at three wavelengths, blended into the mean.
 * RGB holds gem radiance weighted by coverage; alpha holds coverage. */
const traceShader = `${base}
void clip(vec4 plane, vec3 origin, vec3 direction, inout float nearest, inout vec3 normal) {
  float cosine = dot(plane.xyz, direction);
  if (cosine <= 1e-6) return;
  float distance = max(0.0, plane.w - dot(plane.xyz, origin)) / cosine;
  if (distance < nearest) { nearest = distance; normal = plane.xyz; }
}

// Same traversal as nextGroupedFace() in opticsSymmetry.js: only the plane that
// can bound the current trial point is tested in each ring or mirror group.
void nextFace(vec3 origin, vec3 direction, out float nearest, out vec3 normal) {
  nearest = 1e5;
  normal = vec3(0.0);
  for (int index = uGroupEnds.z; index < uGroupEnds.w; index += 1) clip(planeAt(index), origin, direction, nearest, normal);
  if (uRingCount == 0 && uGroupEnds.z == uGroupStart) return;
  vec3 slope = vec3(
    abs(direction.x) < 1e-9 ? 1e5 : ((direction.x > 0.0 ? 1.0001 : -1.0001) - origin.x) / direction.x,
    abs(direction.y) < 1e-9 ? 1e5 : ((direction.y > 0.0 ? 1.0001 : -1.0001) - origin.y) / direction.y,
    abs(direction.z) < 1e-9 ? 1e5 : ((direction.z > 0.0 ? 1.0001 : -1.0001) - origin.z) / direction.z);
  float trial = min(nearest, max(0.0, min(slope.x, min(slope.y, slope.z))));
  for (int step = 0; step < 8; step += 1) {
    float previous = nearest;
    vec2 point = origin.xy + trial * direction.xy;
    if (uRingCount > 0) {
      float turns = atan(point.y, point.x) / 6.28318531 + 1.0;
      for (int ring = 0; ring < uRingCount; ring += 1) {
        vec4 entry = planeAt(uGroupEnds.w + ring);
        float slot = mod(floor(turns * entry.y - entry.z + 0.5), entry.y);
        clip(planeAt(int(entry.x + slot)), origin, direction, nearest, normal);
      }
      if (nearest == previous) return;
    } else {
      vec2 side = vec2(point.x < 0.0 ? -1.0 : 1.0, point.y < 0.0 ? -1.0 : 1.0);
      for (int index = uGroupStart; index < uGroupEnds.x; index += 1) clip(planeAt(index) * vec4(side, 1.0, 1.0), origin, direction, nearest, normal);
      for (int index = uGroupEnds.x; index < uGroupEnds.y; index += 1) clip(planeAt(index) * vec4(side.x, 1.0, 1.0, 1.0), origin, direction, nearest, normal);
      for (int index = uGroupEnds.y; index < uGroupEnds.z; index += 1) clip(planeAt(index) * vec4(1.0, side.y, 1.0, 1.0), origin, direction, nearest, normal);
      vec2 landing = origin.xy + nearest * direction.xy;
      if ((landing.x < 0.0) == (side.x < 0.0) && (landing.y < 0.0) == (side.y < 0.0)) return;
    }
    trial = nearest;
  }
}

float traceWavelength(vec3 point, vec3 rayDirection, vec3 normal, float ior, vec3 basis, float absorption) {
  float fresnel = dielectricFresnel(dot(-rayDirection, normal), 1.0, ior);
  float radiance = fresnel * dot(basis, environmentRadiance(reflect(rayDirection, normal)));
  float throughput = 1.0 - fresnel;
  vec3 direction = refract(rayDirection, normal, 1.0 / ior);
  for (int bounce = 0; bounce < ${MAX_STUDIO_BOUNCES}; bounce += 1) {
    if (bounce >= uMaxBounces) break;
    float distance;
    vec3 face;
    nextFace(point, direction, distance, face);
    if (distance > 1e4) break;
    point += direction * distance;
    throughput *= exp(-absorption * distance);
    float cosine = dot(direction, face);
    // A transmitted share exists only inside the critical cone.
    if (ior * ior * (1.0 - cosine * cosine) < 1.0) {
      float reflected = dielectricFresnel(cosine, ior, 1.0);
      radiance += throughput * (1.0 - reflected) * dot(basis, environmentRadiance(refract(direction, -face, ior)));
      throughput *= reflected;
    }
    direction = reflect(direction, face);
    if (throughput < 0.012) break;
  }
  // The last share still inside leaves along its last direction instead of vanishing.
  return radiance + throughput * dot(basis, environmentRadiance(direction));
}

void main() {
  vec2 centered = ((gl_FragCoord.xy + uJitter) / uResolution - 0.5) * 2.0;
  centered.x *= uResolution.x / max(uResolution.y, 1.0);
  centered.x += uFocalOffset;
  centered -= uPan;
  vec3 direction = normalize(uCameraForward + uCameraRight * centered.x * uCameraScale + uCameraUp * centered.y * uCameraScale);
  vec4 value = vec4(0.0);
  vec3 samples = vec3(-1.0);
  if (uMeshMode) {
    for (int band = 0; band < 3; band += 1) {
      vec3 traced = traceMeshGem(uCameraPosition, direction, uIors[band], vec3(uAbsorptions[band]));
      if (traced.r < 0.0) break;
      samples[band] = dot(uBasis[band], traced);
    }
  } else {
    float nearT;
    float farT;
    vec3 normal;
    if (intersectConvex(uCameraPosition, direction, nearT, farT, normal) && nearT >= 0.0) {
      vec3 entry = uCameraPosition + direction * nearT;
      for (int band = 0; band < 3; band += 1) {
        samples[band] = traceWavelength(entry, direction, normal, uIors[band], uBasis[band], uAbsorptions[band]);
      }
    }
  }
  if (samples.r >= 0.0) value = vec4(uResolve * samples, 1.0);
  outColor = uBlend >= 1.0 ? value : mix(texelFetch(uPrevious, ivec2(gl_FragCoord.xy), 0), value, uBlend);
}`;

export const studioTraceShader = (block = true) => block
  ? traceShader.replace('#version 300 es\n', '#version 300 es\n#define STUDIO_BLOCK\n') : traceShader;

/** Bright facets only, at quarter size, for a restrained lens glare. */
export const studioGlareShader = `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec2 uStep;       // zero: extract highlights; otherwise blur along it
in vec2 vUv;
out vec4 outColor;
void main() {
  if (uStep == vec2(0.0)) {
    vec2 texel = 1.0 / vec2(textureSize(uImage, 0));
    vec3 sum = vec3(0.0);
    for (int y = -1; y <= 1; y += 2) for (int x = -1; x <= 1; x += 2) {
      vec3 color = max(texture(uImage, vUv + vec2(x, y) * texel).rgb, vec3(0.0));
      float peak = max(color.r, max(color.g, color.b));
      sum += color * smoothstep(1.4, 4.0, peak) * min(1.0, 8.0 / max(peak, 1e-3));
    }
    outColor = vec4(sum * 0.25, 1.0);
    return;
  }
  vec3 sum = texture(uImage, vUv).rgb * 0.1964;
  for (int offset = 1; offset <= 6; offset += 1) {
    float weight = 0.1964 * exp(-float(offset * offset) / 8.25);
    sum += weight * (texture(uImage, vUv + uStep * float(offset)).rgb + texture(uImage, vUv - uStep * float(offset)).rgb);
  }
  outColor = vec4(sum, 1.0);
}`;

/** Backdrop, contact shadow, tone mapping and glare. */
export const studioDisplayShader = `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform sampler2D uGlare;
uniform vec3 uCameraPosition;
uniform vec3 uCameraForward;
uniform vec3 uCameraRight;
uniform vec3 uCameraUp;
uniform float uCameraScale;
uniform vec2 uResolution;
uniform float uFocalOffset;
uniform vec2 uPan;
uniform float uExposure;
uniform vec3 uBackground;
uniform float uFloor;        // height of the paper under the stone
uniform vec2 uFootprint;     // half width and depth of the stone
uniform mat3 uLightFrame;
in vec2 vUv;
out vec4 outColor;

// Khronos PBR Neutral: keeps body colour while rolling off highlights.
vec3 neutral(vec3 color) {
  float low = min(color.r, min(color.g, color.b));
  float offset = low < 0.08 ? low - 6.25 * low * low : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < 0.76) return color;
  float compressed = 1.0 - 0.0576 / (peak + 0.24 - 0.76);
  color *= compressed / peak;
  return mix(color, vec3(compressed), 1.0 - 1.0 / (0.15 * (peak - compressed) + 1.0));
}

void main() {
  vec4 gem = texelFetch(uImage, ivec2(gl_FragCoord.xy), 0);
  vec2 centered = (vUv - 0.5) * 2.0;
  float vignette = dot(centered, centered);
  vec3 backdrop = pow(uBackground, vec3(2.2)) * mix(1.24, 0.72, smoothstep(0.0, 2.0, vignette + 0.35 * (1.0 - vUv.y)));
  centered.x *= uResolution.x / max(uResolution.y, 1.0);
  centered.x += uFocalOffset;
  centered -= uPan;
  vec3 direction = normalize(uCameraForward + uCameraRight * centered.x * uCameraScale + uCameraUp * centered.y * uCameraScale);
  // The paper stays level while the stone turns above it.
  vec3 origin = uLightFrame * uCameraPosition;
  direction = uLightFrame * direction;
  if (direction.z < -0.0001 && origin.z > uFloor) {
    vec3 hit = origin + direction * ((uFloor - origin.z) / direction.z);
    vec2 local = (hit.xy - vec2(0.10, 0.06)) / (uFootprint * 1.05);
    float contact = exp(-1.9 * dot(local, local));
    backdrop *= 1.0 - 0.5 * contact;
  }
  float exposure = exp2(uExposure) * 0.56;
  vec3 color = gem.a > 0.0 ? neutral(max(gem.rgb / gem.a, vec3(0.0)) * exposure) : vec3(0.0);
  color = mix(backdrop, color, gem.a) + texture(uGlare, vUv).rgb * 0.10 * exposure;
  color = pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2));
  // Half a code value of ordered noise keeps the wide gradient free of bands.
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  outColor = vec4(color + noise / 255.0, 1.0);
}`;
