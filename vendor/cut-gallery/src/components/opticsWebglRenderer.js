import { packOpticsPlaneTexture, packOpticsMeshTextures } from "../domain/opticsGeometry.js";
import { STUDIO_MAP_RANGE, STUDIO_SPOT, STUDIO_SPOTS } from "../domain/opticsStudio.js";
import { bindStudioMap, STUDIO_MAP_UNIT } from "./opticsStudioMap.js";
import { opticsViewFrame } from "./opticsViewFrame.js";
import { createOpticsRenderScheduler } from "./opticsRenderScheduler.js";

/** Ray splitting keeps nine pending paths, so these tracers stop at eight. */
export const MAX_SPLIT_BOUNCES = 8;
/** Without the baked light map the jewelry studio falls back to the analytic softbox rig. */
export const analyticEnvironment = id => id === 4 ? 0 : id;

const VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
out vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 outColor;

uniform vec2 uResolution;
uniform vec3 uCameraPosition;
uniform vec3 uCameraForward;
uniform vec3 uCameraRight;
uniform vec3 uCameraUp;
uniform float uCameraScale;
uniform sampler2D uPlanes;
uniform int uPlaneCount;
uniform bool uMeshMode;
uniform sampler2D uBvhNodes;
uniform sampler2D uTriangles;
uniform int uBvhNodeCount;
uniform float uIor;
uniform float uDispersion;
uniform vec3 uBodyColor;
uniform float uAbsorption;
uniform float uExposure;
uniform float uEnvironmentRotation;
uniform int uEnvironment;
uniform vec3 uObserverDirection;
uniform vec3 uBackground;
uniform int uMaxBounces;
uniform float uFocalOffset;
uniform vec2 uPan;
uniform sampler2D uStudioMap;

const int MAX_BOUNCES = 8;
const float EPSILON = 0.0012;
const vec3 STUDIO_SPOTS[${STUDIO_SPOTS.length}] = vec3[${STUDIO_SPOTS.length}](${STUDIO_SPOTS.map(spot => `vec3(${spot.join(", ")})`).join(", ")});
const float STUDIO_RANGE = ${STUDIO_MAP_RANGE}.0;

vec4 planeAt(int index) {
  int width = textureSize(uPlanes, 0).x;
  return texelFetch(uPlanes, ivec2(index % width, index / width), 0);
}

bool intersectConvex(vec3 origin, vec3 direction, out float nearT, out float farT, out vec3 nearNormal) {
  nearT = -1e5;
  farT = 1e5;
  nearNormal = vec3(0.0, 0.0, 1.0);
  for (int index = 0; index < uPlaneCount; index += 1) {
    vec4 plane = planeAt(index);
    float denominator = dot(plane.xyz, direction);
    float signedDistance = plane.w - dot(plane.xyz, origin);
    if (abs(denominator) < 1e-6) {
      if (signedDistance < 0.0) return false;
      continue;
    }
    float distance = signedDistance / denominator;
    if (denominator < 0.0 && distance > nearT) {
      nearT = distance;
      nearNormal = plane.xyz;
    } else if (denominator > 0.0) {
      farT = min(farT, distance);
    }
    if (nearT > farT) return false;
  }
  return farT > max(nearT, 0.0);
}

bool nextBoundary(vec3 origin, vec3 direction, out float hitT, out vec3 hitNormal) {
  hitT = 1e5;
  hitNormal = vec3(0.0, 0.0, 1.0);
  for (int index = 0; index < uPlaneCount; index += 1) {
    vec4 plane = planeAt(index);
    float denominator = dot(plane.xyz, direction);
    if (denominator <= 1e-6) continue;
    float distance = (plane.w - dot(plane.xyz, origin)) / denominator;
    if (distance > EPSILON && distance < hitT) {
      hitT = distance;
      hitNormal = plane.xyz;
    }
  }
  return hitT < 1e4;
}

float dielectricFresnel(float cosineIncident, float n1, float n2) {
  float cosI = clamp(abs(cosineIncident), 0.0, 1.0);
  float ratio = n1 / n2;
  float sinTSquared = ratio * ratio * max(0.0, 1.0 - cosI * cosI);
  if (sinTSquared >= 1.0) return 1.0;
  float cosT = sqrt(max(0.0, 1.0 - sinTSquared));
  float parallel = ((n2 * cosI) - (n1 * cosT)) / max(1e-6, (n2 * cosI) + (n1 * cosT));
  float perpendicular = ((n1 * cosI) - (n2 * cosT)) / max(1e-6, (n1 * cosI) + (n2 * cosT));
  return 0.5 * (parallel * parallel + perpendicular * perpendicular);
}

vec3 rotateEnvironment(vec3 direction) {
  float angle = radians(uEnvironmentRotation);
  float cosine = cos(angle);
  float sine = sin(angle);
  return vec3(
    cosine * direction.x - sine * direction.y,
    sine * direction.x + cosine * direction.y,
    direction.z
  );
}

// Finite angular softboxes give polished facets readable bright/dark boundaries.
float studioBox(vec3 direction, vec3 axis, vec2 halfSize) {
  vec3 normal = normalize(axis);
  vec3 right = normalize(cross(normal, vec3(0.0, 0.0, 1.0)));
  vec3 up = cross(right, normal);
  float forward = dot(direction, normal);
  if (forward <= 0.0) return 0.0;
  vec2 local = abs(vec2(dot(direction, right), dot(direction, up)) / forward);
  vec2 edge = 1.0 - smoothstep(halfSize - vec2(0.025), halfSize + vec2(0.025), local);
  return edge.x * edge.y * (1.0 - 0.55 * smoothstep(0.20, 1.0, local.y / halfSize.y));
}

// The baked jewelry studio stores (radiance / range)^(1/4), Z up.
vec3 studioField(vec3 direction) {
  vec2 uv = vec2(atan(direction.y, direction.x) / 6.28318531 + 0.5, acos(clamp(direction.z, -1.0, 1.0)) / 3.14159265);
  vec3 encoded = textureLod(uStudioMap, uv, 0.0).rgb;
  encoded *= encoded;
  vec3 radiance = encoded * encoded * STUDIO_RANGE;
  if (direction.z > 0.5) {
    for (int spot = 0; spot < STUDIO_SPOTS.length(); spot += 1) {
      radiance += ${STUDIO_SPOT.radiance}.0 * smoothstep(${STUDIO_SPOT.outer}, ${STUDIO_SPOT.inner}, dot(direction, STUDIO_SPOTS[spot]));
    }
  }
  return radiance;
}

vec3 environmentRadiance(vec3 rawDirection) {
  vec3 worldDirection = normalize(rawDirection);
  vec3 direction = rotateEnvironment(worldDirection);
  if (uEnvironment == 4) return studioField(direction);
  float horizon = smoothstep(-0.6, 0.85, direction.z);
  if (uEnvironment == 0) {
    // Broad feathered key, narrow rim and negative fill for polished facets.
    float key = studioBox(direction, vec3(-0.72, -0.36, 0.58), vec2(0.66, 0.48));
    float strip = studioBox(direction, vec3(0.78, 0.18, 0.52), vec2(0.14, 0.76));
    float fill = studioBox(direction, vec3(-0.15, 0.96, 0.44), vec2(0.58, 0.21));
    float flag = smoothstep(0.55, 0.92, dot(direction, normalize(vec3(0.18, -0.92, 0.34))));
    float dome = mix(0.055, 0.34, horizon) * (1.0 - 0.87 * flag);
    float observer = smoothstep(0.963, 0.99, dot(worldDirection, normalize(uObserverDirection)));
    return (vec3(dome) + vec3(3.8, 3.72, 3.6) * key + vec3(5.2, 5.35, 5.6) * strip
      + vec3(1.5) * fill) * mix(1.0, 0.14, observer);
  }
  vec3 base = mix(vec3(0.12, 0.14, 0.16), vec3(0.92, 0.91, 0.88), horizon);
  if (uEnvironment == 1) base = mix(vec3(0.035, 0.045, 0.06), vec3(0.82, 0.76, 0.66), horizon);
  if (uEnvironment == 2) base = mix(vec3(0.012, 0.016, 0.022), vec3(0.42, 0.50, 0.60), horizon);

  float leftPanel = pow(max(0.0, dot(direction, normalize(vec3(-0.72, -0.36, 0.58)))), 42.0);
  float rightPanel = pow(max(0.0, dot(direction, normalize(vec3(0.78, 0.18, 0.52)))), 70.0);
  float crownPanel = pow(max(0.0, dot(direction, normalize(vec3(0.08, 0.18, 0.98)))), 110.0);
  float warmStrip = pow(max(0.0, dot(direction, normalize(vec3(-0.15, 0.96, 0.22)))), 95.0);
  float darkCard = pow(max(0.0, dot(direction, normalize(vec3(0.18, -0.92, 0.34)))), 4.0);
  float darkCardTwo = pow(max(0.0, dot(direction, normalize(vec3(-0.64, 0.68, 0.35)))), 5.0);

  vec3 panels = leftPanel * vec3(5.6, 6.0, 6.6)
    + rightPanel * vec3(7.2, 6.4, 5.8)
    + crownPanel * vec3(4.0, 4.4, 5.2)
    + warmStrip * vec3(3.3, 1.9, 0.8);
  float darkStrength = uEnvironment == 2 ? 1.2 : 0.88;
  float observerCard = smoothstep(0.91, 0.985, dot(worldDirection, normalize(uObserverDirection)));
  vec3 radiance = max(vec3(0.006), base + panels - (darkCard + darkCardTwo) * darkStrength);

  if (uEnvironment == 3) {
    float azimuth = atan(worldDirection.y, worldDirection.x);
    float eightFold = 0.5 + 0.5 * cos(8.0 * azimuth);
    float polar = dot(worldDirection, normalize(uObserverDirection));
    float scopeRing = smoothstep(0.22, 0.72, polar) * (1.0 - smoothstep(0.88, 0.97, polar));
    float scopeSegments = mix(0.12, 1.0, smoothstep(0.35, 0.78, eightFold));
    vec3 scopeWhite = vec3(1.55, 1.48, 1.38) * mix(0.34, 1.0, scopeSegments * scopeRing);
    vec3 scopeRed = vec3(1.2, 0.055, 0.11) * (1.0 - scopeSegments) * scopeRing;
    radiance = vec3(0.035) + scopeWhite + scopeRed;
    observerCard = smoothstep(0.84, 0.975, polar);
  }

  return max(vec3(0.004), radiance * mix(1.0, uEnvironment == 3 ? 0.035 : 0.16, observerCard));
}

vec3 traceGem(vec3 rayOrigin, vec3 rayDirection, float ior, vec3 absorptionColor) {
  float nearT;
  float farT;
  vec3 entryNormal;
  if (!intersectConvex(rayOrigin, rayDirection, nearT, farT, entryNormal) || nearT < 0.0) {
    return vec3(-1.0);
  }

  vec3 entryPoint = rayOrigin + rayDirection * nearT;
  float entryFresnel = dielectricFresnel(dot(-rayDirection, entryNormal), 1.0, ior);
  vec3 radiance = environmentRadiance(reflect(rayDirection, entryNormal)) * entryFresnel;
  vec3 insideDirection = refract(rayDirection, entryNormal, 1.0 / ior);
  if (dot(insideDirection, insideDirection) < 1e-7) return radiance;

  vec3 throughput = vec3(1.0 - entryFresnel);
  vec3 insideOrigin = entryPoint + insideDirection * EPSILON;
  for (int bounce = 0; bounce < MAX_BOUNCES; bounce += 1) {
    if (bounce >= uMaxBounces) break;
    float boundaryT;
    vec3 boundaryNormal;
    if (!nextBoundary(insideOrigin, insideDirection, boundaryT, boundaryNormal)) break;
    vec3 boundaryPoint = insideOrigin + insideDirection * boundaryT;
    throughput *= exp(-absorptionColor * boundaryT);
    float fresnel = dielectricFresnel(dot(insideDirection, boundaryNormal), ior, 1.0);
    vec3 exitDirection = refract(insideDirection, -boundaryNormal, ior);
    if (dot(exitDirection, exitDirection) > 1e-7) {
      radiance += throughput * (1.0 - fresnel) * environmentRadiance(exitDirection);
    }
    throughput *= fresnel;
    if (max(throughput.r, max(throughput.g, throughput.b)) < 0.002) break;
    insideDirection = reflect(insideDirection, boundaryNormal);
    insideOrigin = boundaryPoint + insideDirection * EPSILON;
  }
  return radiance;
}

vec4 meshTexel(sampler2D source, int index) {
  int width = textureSize(source, 0).x;
  return texelFetch(source, ivec2(index % width, index / width), 0);
}

bool meshBounds(vec3 origin, vec3 direction, vec3 minimum, vec3 maximum, float limit) {
  float nearT = 0.0;
  float farT = limit;
  for (int axis = 0; axis < 3; axis += 1) {
    if (abs(direction[axis]) < 1e-12) {
      if (origin[axis] < minimum[axis] || origin[axis] > maximum[axis]) return false;
    } else {
      float a = (minimum[axis] - origin[axis]) / direction[axis];
      float b = (maximum[axis] - origin[axis]) / direction[axis];
      nearT = max(nearT, min(a, b));
      farT = min(farT, max(a, b));
      if (nearT > farT) return false;
    }
  }
  return true;
}

bool intersectMesh(vec3 origin, vec3 direction, out float hitT, out vec3 hitNormal, out vec3 hitPoint) {
  hitT = 1e20;
  hitNormal = vec3(0.0);
  hitPoint = vec3(0.0);
  int node = 0;
  while (node < uBvhNodeCount) {
    vec4 minimum = meshTexel(uBvhNodes, node * 3);
    vec4 maximum = meshTexel(uBvhNodes, node * 3 + 1);
    if (!meshBounds(origin, direction, minimum.xyz, maximum.xyz, hitT)) {
      node = int(minimum.w);
      continue;
    }
    int start = int(maximum.w);
    int count = int(meshTexel(uBvhNodes, node * 3 + 2).x);
    for (int index = start; index < start + count; index += 1) {
      vec3 a = meshTexel(uTriangles, index * 4).xyz;
      vec3 ab = meshTexel(uTriangles, index * 4 + 1).xyz;
      vec3 ac = meshTexel(uTriangles, index * 4 + 2).xyz;
      vec3 p = cross(direction, ac);
      float determinant = dot(ab, p);
      if (abs(determinant) < 1e-12) continue;
      vec3 relative = origin - a;
      float u = dot(relative, p) / determinant;
      if (u < -1e-6 || u > 1.000001) continue;
      vec3 q = cross(relative, ab);
      float v = dot(direction, q) / determinant;
      if (v < -1e-6 || u + v > 1.000001) continue;
      float distance = dot(ac, q) / determinant;
      if (distance > 1e-7 && distance < hitT) {
        hitT = distance;
        // Stay on the triangle surface. Advancing origin + t * direction can
        // magnify distance error at grazing angles and put the next ray back
        // inside this boundary even after its normal offset.
        hitPoint = a + (u * ab + v * ac);
        hitNormal = meshTexel(uTriangles, index * 4 + 3).xyz;
      }
    }
    node += 1;
  }
  return hitT < 1e19;
}

// Depth-first Fresnel splitting retains both reflection and transmission paths.
// Air paths also query the mesh: a concavity or a second component may be hit.
// Eight user-selected interactions need at most nine pending paths, independent
// of triangle count; the existing bounce limit truncates energy, not geometry.
vec3 traceMeshGem(vec3 origin, vec3 direction, float ior, vec3 absorptionColor) {
  float firstT;
  vec3 firstNormal;
  vec3 firstPoint;
  if (!intersectMesh(origin, direction, firstT, firstNormal, firstPoint)) return vec3(-1.0);
  vec3 origins[9];
  vec3 directions[9];
  vec3 weights[9];
  int depths[9];
  bool interiors[9];
  origins[0] = origin;
  directions[0] = direction;
  weights[0] = vec3(1.0);
  depths[0] = 0;
  interiors[0] = false;
  int pending = 1;
  vec3 radiance = vec3(0.0);
  const float MESH_EPSILON = 0.000002;
  // A complete binary tree of depth eight has 511 paths.
  for (int path = 0; path < 511; path += 1) {
    if (pending == 0) break;
    pending -= 1;
    vec3 rayOrigin = origins[pending];
    vec3 rayDirection = directions[pending];
    vec3 weight = weights[pending];
    int depth = depths[pending];
    bool inside = interiors[pending];
    float distance;
    vec3 normal;
    vec3 point;
    if (!intersectMesh(rayOrigin, rayDirection, distance, normal, point)) {
      radiance += weight * environmentRadiance(rayDirection);
      continue;
    }
    if (depth >= uMaxBounces) continue;
    if (inside) weight *= exp(-absorptionColor * distance);
    bool entering = dot(rayDirection, normal) < 0.0;
    vec3 incidentNormal = entering ? normal : -normal;
    float n1 = entering ? 1.0 : ior;
    float n2 = entering ? ior : 1.0;
    float fresnel = dielectricFresnel(dot(-rayDirection, incidentNormal), n1, n2);
    vec3 reflectionWeight = weight * fresnel;
    if (max(reflectionWeight.r, max(reflectionWeight.g, reflectionWeight.b)) >= 0.002) {
      origins[pending] = point + incidentNormal * MESH_EPSILON;
      directions[pending] = reflect(rayDirection, incidentNormal);
      weights[pending] = reflectionWeight;
      depths[pending] = depth + 1;
      interiors[pending] = !entering;
      pending += 1;
    }
    vec3 transmission = refract(rayDirection, incidentNormal, n1 / n2);
    vec3 transmissionWeight = weight * (1.0 - fresnel);
    if (dot(transmission, transmission) > 1e-7 && max(transmissionWeight.r, max(transmissionWeight.g, transmissionWeight.b)) >= 0.002) {
      origins[pending] = point - incidentNormal * MESH_EPSILON;
      directions[pending] = transmission;
      weights[pending] = transmissionWeight;
      depths[pending] = depth + 1;
      interiors[pending] = entering;
      pending += 1;
    }
  }
  return radiance;
}

vec3 sceneBackground(vec3 rayOrigin, vec3 rayDirection) {
  float vertical = smoothstep(0.0, 1.0, vUv.y);
  vec3 color = uBackground * mix(0.84, 1.22, vertical);
  if (rayDirection.z < -0.0001) {
    float floorT = (-1.08 - rayOrigin.z) / rayDirection.z;
    if (floorT > 0.0) {
      vec3 floorPoint = rayOrigin + rayDirection * floorT;
      float shadow = exp(-2.0 * dot(floorPoint.xy, floorPoint.xy));
      color *= 1.0 - shadow * 0.26;
    }
  }
  vec2 centered = vUv - 0.5;
  color *= 1.0 - 0.055 * dot(centered, centered);
  return color;
}

void main() {
  vec2 centered = (gl_FragCoord.xy / uResolution - 0.5) * 2.0;
  centered.x *= uResolution.x / max(uResolution.y, 1.0);
  centered.x += uFocalOffset;
  centered -= uPan;
  vec3 rayOrigin = uCameraPosition;
  vec3 rayDirection = normalize(
    uCameraForward
    + uCameraRight * centered.x * uCameraScale
    + uCameraUp * centered.y * uCameraScale
  );

  float redIor = max(1.001, uIor - uDispersion * 0.48);
  float blueIor = uIor + uDispersion * 0.52;
  vec3 absorptionColor = vec3(uAbsorption) - log(max(uBodyColor, vec3(0.02))) * 0.9;
  vec3 colorR = uMeshMode ? traceMeshGem(rayOrigin, rayDirection, redIor, absorptionColor) : traceGem(rayOrigin, rayDirection, redIor, absorptionColor);
  if (colorR.r < 0.0) {
    outColor = vec4(sceneBackground(rayOrigin, rayDirection), 1.0);
    return;
  }
  vec3 color = colorR;
  if (uDispersion > 0.0) {
    vec3 colorG = uMeshMode ? traceMeshGem(rayOrigin, rayDirection, uIor, absorptionColor) : traceGem(rayOrigin, rayDirection, uIor, absorptionColor);
    vec3 colorB = uMeshMode ? traceMeshGem(rayOrigin, rayDirection, blueIor, absorptionColor) : traceGem(rayOrigin, rayDirection, blueIor, absorptionColor);
    color = vec3(colorR.r, colorG.g, colorB.b);
  }
  color *= exp2(uExposure);
  color = clamp((color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14), 0.0, 1.0);
  color = pow(max(color, vec3(0.0)), vec3(1.0 / 2.2));
  outColor = vec4(color, 1.0);
}`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(message);
  }
  return shader;
}

export function createProgram(gl, fragmentShader = FRAGMENT_SHADER) {
  const program = gl.createProgram();
  const shaders = [];
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX_SHADER], [gl.FRAGMENT_SHADER, fragmentShader]]) {
      const shader = compileShader(gl, type, source);
      shaders.push(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, "aPosition");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program));
    }
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  } finally {
    // The linked program owns its executable; shader handles need no longer live.
    shaders.forEach((shader) => gl.deleteShader(shader));
  }
}

/** `sampling` (frosted surfaces) supplies its fragment shader, a per-triangle
 * material texture and an accumulator that owns framebuffers and display. */
export function createWebglOpticsRenderer(canvas, onError, sampling = null) {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    powerPreference: "high-performance",
  });
  if (!gl) {
    onError("当前浏览器不支持 WebGL 2 光学仿真。");
    return null;
  }
  let program, buffer, textures = [], studioMap, accumulation;
  const release = () => {
    accumulation?.destroy();
    textures.forEach(texture => gl.deleteTexture(texture));
    if (studioMap) gl.deleteTexture(studioMap);
    if (buffer) gl.deleteBuffer(buffer);
    if (program) gl.deleteProgram(program);
  };
  try {
    program = createProgram(gl, sampling?.fragmentShader);
    const position = gl.getAttribLocation(program, "aPosition");
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    textures = Array.from({ length: sampling ? 4 : 3 }, (_, unit) => {
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      // All sampler uniforms need complete textures, including inactive branches.
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array(4));
      return texture;
    });
    const location = (name) => gl.getUniformLocation(program, name);
    const uniforms = Object.fromEntries([
      "uResolution", "uCameraPosition", "uCameraForward", "uCameraRight", "uCameraUp",
      "uCameraScale", "uPlanes", "uPlaneCount", "uMeshMode", "uBvhNodes", "uTriangles", "uBvhNodeCount", "uIor", "uDispersion",
      "uBodyColor", "uAbsorption", "uExposure", "uEnvironmentRotation", "uEnvironment", "uObserverDirection",
      "uBackground", "uMaxBounces", "uFocalOffset", "uPan", "uMaterials",
    ].map((name) => [name, location(name)]));
    gl.useProgram(program);
    gl.uniform1i(uniforms.uPlanes, 0);
    gl.uniform1i(uniforms.uBvhNodes, 1);
    gl.uniform1i(uniforms.uTriangles, 2);
    gl.uniform1i(uniforms.uMaterials, 3);
    if (sampling?.studioMap) {
      studioMap = bindStudioMap(gl, sampling.studioMap);
      gl.uniform1i(gl.getUniformLocation(program, "uStudioMap"), STUDIO_MAP_UNIT);
    }
    accumulation = sampling?.createAccumulation(gl, program, canvas);

    const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    let uploadedGeometry = null;
    const scheduler = createOpticsRenderScheduler({
      gl, onError,
      onComplete: accumulation?.completed,
      render(options) {
        const { geometry, settings, camera } = options;
        const view = opticsViewFrame(canvas, options);
        const { width, height, frame } = view;
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        gl.viewport(0, 0, width, height);
        gl.useProgram(program);
        if (geometry !== uploadedGeometry) {
          try {
            const packed = geometry.mesh
              ? packOpticsMeshTextures(geometry.mesh, maxTextureSize)
              : { planes: packOpticsPlaneTexture(geometry.planes, maxTextureSize) };
            if (sampling) packed.materials = packOpticsPlaneTexture(geometry.materials, maxTextureSize);
            for (const [unit, texture] of [[0, packed.planes], [1, packed.nodes], [2, packed.triangles], [3, packed.materials]]) {
              if (!texture) continue;
              gl.activeTexture(gl.TEXTURE0 + unit);
              gl.bindTexture(gl.TEXTURE_2D, textures[unit]);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, texture.width, texture.height, 0, gl.RGBA, gl.FLOAT, texture.data);
            }
            if (gl.getError() !== gl.NO_ERROR) {
              throw new Error("当前显卡无法上传完整实体数据，无法显示光学仿真；未省略任何面片。");
            }
            uploadedGeometry = geometry;
            onError("");
          } catch (error) {
            uploadedGeometry = null;
            gl.clearColor(0.96, 0.96, 0.96, 1);
            gl.clear(gl.COLOR_BUFFER_BIT);
            onError(error.message);
            return;
          }
        }
        textures.forEach((texture, unit) => {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, texture);
        });
        gl.uniform2f(uniforms.uResolution, width, height);
        gl.uniform3fv(uniforms.uCameraPosition, frame.position);
        gl.uniform3fv(uniforms.uCameraForward, frame.forward);
        gl.uniform3fv(uniforms.uCameraRight, frame.right);
        gl.uniform3fv(uniforms.uCameraUp, frame.up);
        gl.uniform1f(uniforms.uCameraScale, view.cameraScale);
        gl.uniform1i(uniforms.uPlaneCount, geometry.planes?.length ?? 0);
        gl.uniform1i(uniforms.uMeshMode, geometry.mesh ? 1 : 0);
        gl.uniform1i(uniforms.uBvhNodeCount, geometry.mesh?.nodes.length ?? 0);
        gl.uniform1f(uniforms.uIor, settings.material.ior);
        gl.uniform1f(uniforms.uDispersion, settings.material.dispersion);
        gl.uniform3fv(uniforms.uBodyColor, view.bodyColor);
        gl.uniform1f(uniforms.uAbsorption, settings.material.absorption);
        gl.uniform1f(uniforms.uExposure, settings.view.exposure);
        gl.uniform1f(uniforms.uEnvironmentRotation, settings.view.environmentRotation);
        gl.uniform1i(uniforms.uEnvironment, studioMap ? view.environment : analyticEnvironment(view.environment));
        gl.uniform3fv(uniforms.uObserverDirection, view.observer);
        gl.uniform3fv(uniforms.uBackground, view.background);
        gl.uniform1i(uniforms.uMaxBounces, Math.min(MAX_SPLIT_BOUNCES, settings.advanced.maxBounces));
        gl.uniform1f(uniforms.uFocalOffset, view.focusOffset);
        gl.uniform2f(uniforms.uPan, camera.panX, camera.panY);
        canvas.dataset.renderStage = view.stage;
        if (!accumulation) {
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          options.onFrame?.();
          return;
        }
        if (!accumulation.begin(width, height, options)) return;
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (accumulation.end()) scheduler.draw(options);
      },
    });
    return {
      gl,
      draw: scheduler.draw,
      cancel: scheduler.cancel,
      destroy() {
        scheduler.destroy();
        release();
      },
    };
  } catch (error) {
    release();
    onError(`光学着色器初始化失败：${error.message}`);
    return null;
  }
}
