import { applyProportions } from "../application/proportionAdvice.js";
import { solveDocument } from "../application/designOperations.js";
import { importFacetingJSON } from "../domain/faceting.js";
import { normalizedOpticsMesh, normalizedOpticsPlanes } from "../domain/opticsGeometry.js";
import { stagePose } from "./opticsStagePose.js";
import { opticsCameraFrame } from "./viewportOrbit.js";

/** The film camera's half-frame at distance 1 and zoom 1; the studio renderer uses the same. */
const CAMERA_SCALE = .34;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Facet edges with the faces they separate; seams inside one flat facet are not edges. */
function facetEdges(solid) {
  const normals = solid.faces.map(({ normal }) => {
    const value = Array.isArray(normal) ? normal : [normal.x, normal.y, normal.z], length = Math.hypot(...value);
    return value.map((axis) => axis / length);
  });
  const edges = new Map();
  solid.faces.forEach(({ vertexIndices }, face) => vertexIndices.forEach((from, index) => {
    const to = vertexIndices[(index + 1) % vertexIndices.length], key = from < to ? `${from}:${to}` : `${to}:${from}`;
    if (edges.has(key)) edges.get(key).faces.push(face); else edges.set(key, { from, to, faces: [face] });
  }));
  return { normals, anchors: solid.faces.map(({ vertexIndices }) => vertexIndices[0]),
    edges: [...edges.values()].filter(({ faces: [a, b] }) => b === undefined || dot(normals[a], normals[b]) < .999999) };
}

const models = new WeakMap();
/** One solved stone for the lit view and its line drawing, so both always show the same shape. */
export function cutStageModel(design, shapeKey, proportions = null) {
  if (!models.has(design)) models.set(design, new Map());
  const versions = models.get(design);
  if (!versions.has(proportions)) {
    const source = importFacetingJSON(JSON.stringify(design));
    const solid = solveDocument(proportions ? applyProportions(source, proportions) : source);
    const mesh = solid.kind === "mesh" ? normalizedOpticsMesh(solid) : null;
    const geometry = mesh ? { mesh, faceCount: mesh.faceCount } : normalizedOpticsPlanes(solid);
    const vertices = mesh?.vertices ?? geometry.vertices;
    versions.set(proportions, { geometry, pose: stagePose(vertices, shapeKey), wire: { vertices, ...facetEdges(solid) } });
  }
  return versions.get(proportions);
}

/** Project the edges exactly as the film camera sees the stone: points in −1…1, up positive. */
export function projectWire({ vertices, normals, anchors, edges }, camera) {
  const { position, forward, right, up } = opticsCameraFrame(camera);
  const points = vertices.map((vertex) => {
    const ray = minus(vertex, position), depth = dot(ray, forward) * CAMERA_SCALE / camera.zoom;
    return [dot(ray, right) / depth, dot(ray, up) / depth];
  });
  const facing = normals.map((normal, face) => dot(normal, minus(position, vertices[anchors[face]])) > 0);
  const front = [], back = [];
  for (const { from, to, faces } of edges) (faces.some((face) => facing[face]) ? front : back).push([points[from], points[to]]);
  return { front, back };
}
