import { PolyhedronError } from "./mesh/index.js";
import { getMeshBoundaryEdges } from "./meshDisplay.js";
import { facetNormal, industryAngleToBetaDeg, rotationalStockSupportOffset } from "./faceting.js";
import { clipPolyhedronByPlanes, clipPolyhedronPreview, faceArea } from "./geometry.js";

export const MEET_STATUS = Object.freeze({
  VALID: "valid",
  UNREACHABLE: "unreachable",
  STALE: "stale",
  DESTRUCTIVE: "destructive",
});

export const JUMP_CLASSIFICATION = Object.freeze({
  CONTACT_ONLY: "contact-only",
  FACET: "facet",
  DESTRUCTIVE: "destructive",
});

const DEFAULT_TOLERANCE = 1e-8;
const SIGNATURE_PRECISION = 1e-9;
export const HORIZONTAL_COPLANAR_TOLERANCE = 1e-6;

function coordinates(value) {
  return Array.isArray(value)
    ? { x: value[0], y: value[1], z: value[2] }
    : { x: value.x, y: value.y, z: value.z };
}

function normalize(vector) {
  const point = coordinates(vector);
  const length = Math.hypot(point.x, point.y, point.z);
  if (!Number.isFinite(length) || length === 0) {
    throw new RangeError("normal must have non-zero finite length");
  }
  return { x: point.x / length, y: point.y / length, z: point.z / length };
}

function dot(left, right) {
  const point = coordinates(right);
  return left.x * point.x + left.y * point.y + left.z * point.z;
}

function quantize(value) {
  const rounded = Math.round(value / SIGNATURE_PRECISION) * SIGNATURE_PRECISION;
  return (Object.is(rounded, -0) ? 0 : rounded).toFixed(9);
}

function hash(value) {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return [first, second]
    .map((part) => (part >>> 0).toString(16).padStart(8, "0"))
    .join("");
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function stableFaceId(face, index) {
  return String(face.id ?? `face-${index}`);
}

function geometrySignature(point, faces) {
  const parts = faces.map(({ face, id }) => {
    const normal = normalize(face.normal);
    const operationId = face.sourceOperationId == null ? "" : String(face.sourceOperationId);
    return [
      id,
      operationId,
      quantize(normal.x),
      quantize(normal.y),
      quantize(normal.z),
      quantize(dot(normal, point)),
    ].join(":");
  });
  return `v1:${hash(parts.join("|"))}`;
}

/** Enumerate deterministic topology-aware targets for every solid vertex. */
export function enumerateTopologyVertices(polyhedron) {
  const incidentFaces = new Map(polyhedron.vertices.map((_, index) => [index, []]));
  // Sort face records once; each vertex receives the same stable ID order as
  // an independent face scan, including coincident IDs and repeated indices.
  const faceRecords = polyhedron.faces
    .map((face, index) => ({ face, id: stableFaceId(face, index) }))
    .sort((left, right) => compareText(left.id, right.id));
  for (const record of faceRecords) {
    for (const vertexIndex of new Set(record.face.vertexIndices)) {
      incidentFaces.get(vertexIndex)?.push(record);
    }
  }

  return polyhedron.vertices.map((rawPoint, vertexIndex) => {
    const point = coordinates(rawPoint);
    const faces = incidentFaces.get(vertexIndex);
    const sourceFaceIds = faces.map(({ id }) => id);
    const sourceOperationIds = [...new Set(
      faces
        .map(({ face }) => face.sourceOperationId)
        .filter((operationId) => operationId != null)
        .map(String),
    )].sort(compareText);

    return {
      vertexIndex,
      topologyKey: `vertex:${polyhedron.kind === "mesh" ? `mesh:${vertexIndex}:` : ""}${sourceFaceIds.map(encodeURIComponent).join("|")}`,
      sourceFaceIds,
      sourceOperationIds,
      sourceGeometrySignature: polyhedron.kind === "mesh"
        ? `m1:${hash([point.x, point.y, point.z].map(quantize).join(":") + geometrySignature(point, faces))}`
        : geometrySignature(point, faces),
      fallbackWorldPoint: [point.x, point.y, point.z],
    };
  }).sort((left, right) => compareText(left.topologyKey, right.topologyKey));
}

/** Polygon boundary segments only: no triangulation diagonals or inferred chords. */
export function enumerateTopologyEdges(polyhedron, {
  targets = enumerateTopologyVertices(polyhedron),
  tolerance = DEFAULT_TOLERANCE,
} = {}) {
  const byVertex = new Map(targets.map((target) => [target.vertexIndex, target]));
  const edges = new Map();
  const boundaries = polyhedron.kind === "mesh" ? new Set(getMeshBoundaryEdges(polyhedron).map(([a,b]) => a < b ? `${a}:${b}` : `${b}:${a}`)) : null;
  for (const face of polyhedron.faces) {
    face.vertexIndices.forEach((vertexIndex, index) => {
      const nextIndex = face.vertexIndices[(index + 1) % face.vertexIndices.length];
      if (boundaries && !boundaries.has(vertexIndex < nextIndex ? `${vertexIndex}:${nextIndex}` : `${nextIndex}:${vertexIndex}`)) return;
      const endpoints = [byVertex.get(vertexIndex), byVertex.get(nextIndex)]
        .sort((left, right) => compareText(left.topologyKey, right.topologyKey));
      const [start, end] = endpoints.map((target) => target.fallbackWorldPoint);
      if (Math.hypot(...start.map((value, axis) => value - end[axis])) <= tolerance) return;
      const topologyKey = `edge:${endpoints.map((target) => encodeURIComponent(target.topologyKey)).join("|")}`;
      if (edges.has(topologyKey)) return;
      edges.set(topologyKey, {
        kind: "edge",
        topologyKey,
        endpoints,
        vertexIndices: endpoints.map((target) => target.vertexIndex),
        sourceFaceIds: [...new Set(endpoints.flatMap((target) => target.sourceFaceIds))].sort(compareText),
        sourceOperationIds: [...new Set(endpoints.flatMap((target) => target.sourceOperationIds))].sort(compareText),
        sourceGeometrySignature: `e1:${hash(endpoints.map((target) => (
          `${target.topologyKey}:${target.sourceGeometrySignature}`
        )).join("|"))}`,
      });
    });
  }
  return [...edges.values()].sort((left, right) => compareText(left.topologyKey, right.topologyKey));
}

/** Ratio direction follows the stable endpoint order, never the polygon winding. */
export function createEdgeMeetTarget(edge, ratio) {
  if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) {
    throw new RangeError("edge ratio must be between 0 and 1");
  }
  if (ratio === 0 || ratio === 1) return edge.endpoints[ratio];
  const [start, end] = edge.endpoints.map((target) => target.fallbackWorldPoint);
  return {
    kind: "edge-point",
    topologyKey: `${edge.topologyKey}@${ratio}`,
    edgeTopologyKey: edge.topologyKey,
    ratio,
    endpoints: edge.endpoints,
    sourceFaceIds: edge.sourceFaceIds,
    sourceOperationIds: edge.sourceOperationIds,
    sourceGeometrySignature: edge.sourceGeometrySignature,
    fallbackWorldPoint: start.map((value, axis) => value + (end[axis] - value) * ratio),
  };
}

/** Solve the faceting-machine depth required for one normalized plane to pass through a vertex. */
export function solveVertexMeet({ normal: rawNormal, target, stock, tolerance = DEFAULT_TOLERANCE }) {
  const normal = normalize(rawNormal);
  const point = target.fallbackWorldPoint ?? target.point ?? target;
  const supportOffset = rotationalStockSupportOffset(normal, stock);
  const requiredDepth = supportOffset - dot(normal, point);
  const offset = supportOffset - requiredDepth;
  const residual = dot(normal, point) - offset;

  return {
    status: requiredDepth < 0 ? MEET_STATUS.UNREACHABLE : MEET_STATUS.VALID,
    requiredDepth,
    depth: requiredDepth < 0 ? null : requiredDepth,
    residual: Math.abs(residual) <= tolerance ? 0 : residual,
    normal,
    offset,
  };
}

/** Two points constrain angle and depth while the machine azimuth stays fixed; fixed 0° cuts stay horizontal and verify coplanarity. */
export function solveDualMeet({
  targetA, targetB, baseIndex, indexTeeth = 96, region, stock,
  fixedAngle = false, tolerance = DEFAULT_TOLERANCE, coplanarTolerance = HORIZONTAL_COPLANAR_TOLERANCE,
}) {
  if (region !== "crown" && region !== "pavilion") {
    throw new RangeError("dual Meet requires crown or pavilion");
  }
  const start = coordinates(targetA.fallbackWorldPoint ?? targetA.point ?? targetA);
  const end = coordinates(targetB.fallbackWorldPoint ?? targetB.point ?? targetB);
  const delta = { x: end.x - start.x, y: end.y - start.y, z: end.z - start.z };
  if (fixedAngle) {
    const normal = facetNormal(baseIndex, industryAngleToBetaDeg(region, 0), indexTeeth);
    const heightDelta = Math.abs(delta.z);
    if (Math.hypot(delta.x, delta.y, delta.z) <= tolerance) {
      return {
        status: MEET_STATUS.UNREACHABLE, reason: "duplicate-points", heightDelta: 0,
        industryAngleDeg: 0, requiredDepth: null, depth: null, residuals: null, normal, offset: null,
      };
    }
    if (heightDelta > coplanarTolerance) {
      return {
        status: MEET_STATUS.UNREACHABLE, reason: "non-coplanar-horizontal", heightDelta,
        industryAngleDeg: 0, requiredDepth: null, depth: null, residuals: [0, delta.z], normal, offset: null,
      };
    }
    const result = solveVertexMeet({ normal, target: targetA, stock, tolerance });
    const residualB = dot(normal, end) - result.offset;
    return {
      ...result,
      reason: result.status === MEET_STATUS.VALID ? null : "negative-depth",
      heightDelta,
      industryAngleDeg: 0,
      residuals: [result.residual, Math.abs(residualB) <= coplanarTolerance ? 0 : residualB],
    };
  }
  const radial = facetNormal(baseIndex, 0, indexTeeth);
  const failure = (reason) => ({
    status: MEET_STATUS.UNREACHABLE, reason, industryAngleDeg: null,
    requiredDepth: null, depth: null, residuals: null, normal: null, offset: null,
  });
  if (Math.hypot(delta.x, delta.y, delta.z) <= tolerance) return failure("duplicate-points");
  const horizontal = dot(radial, delta);
  const vertical = (region === "crown" ? 1 : -1) * delta.z;
  if (Math.hypot(horizontal, vertical) <= tolerance) return failure("non-unique-angle");

  // horizontal * sin(angle) + vertical * cos(angle) = 0; solutions repeat every pi.
  let angle = Math.atan2(-vertical, horizontal);
  if (angle < 0) angle += Math.PI;
  if (angle >= Math.PI) angle -= Math.PI;
  if (angle > Math.PI / 2) return failure("angle-out-of-range");
  const industryAngleDeg = angle * 180 / Math.PI;
  const normal = facetNormal(baseIndex, industryAngleToBetaDeg(region, industryAngleDeg), indexTeeth);
  const result = solveVertexMeet({ normal, target: targetA, stock, tolerance });
  const residualB = dot(normal, end) - result.offset;
  return {
    ...result,
    reason: result.status === MEET_STATUS.VALID ? null : "negative-depth",
    industryAngleDeg,
    residuals: [result.residual, Math.abs(residualB) <= tolerance ? 0 : residualB],
  };
}

/** Derive the explicit facet faces that remain effective in a final solid. */
// A face thinner than any physical feature (rounding slivers around a near-shared
// corner) is not a final facet: 1e-12 of the extent squared is ~10 nm on a 10 mm stone.
const SLIVER_AREA_RATIO = 1e-12;
function sliverAreaLimit(solid) {
  const span = ['x', 'y', 'z'].map(k => solid.vertices.reduce((range, v) => { const c = v[k] ?? v['xyz'.indexOf(k)]; return [Math.min(range[0], c), Math.max(range[1], c)]; }, [Infinity, -Infinity]));
  const extent = Math.max(...span.map(([lo, hi]) => hi - lo));
  return Number.isFinite(extent) ? SLIVER_AREA_RATIO * extent * extent : 0;
}

/** The one definition of final effective facets: reports, ledgers, labs and Meet threats use it. */
export function summarizeEffectiveFacets(solid) {
  const byOperation = new Map();
  const seen = new Set();
  const minArea = sliverAreaLimit(solid);

  solid.faces.forEach((face, index) => {
    if (Array.isArray(face.vertexIndices) && faceArea(solid, face) < minArea) return;
    if (face.sourceOperationId == null || face.sourceOperationId === "rough-cube" || face.sourceOperationId === "rough-mesh"
      || face.region === "rough" || face.region === "concave" || face.operationType === "concave") return;
    const operationId = String(face.sourceOperationId);
    const entry = byOperation.get(operationId) ?? {
      operationId,
      region: face.region ?? null,
      facetIds: [],
    };
    if (entry.operationType == null && face.operationType != null) {
      entry.operationType = face.operationType;
    }
    const id = String(face.facetId ?? stableFaceId(face, index));
    if (!seen.has(id)) { seen.add(id); entry.facetIds.push(id); }
    byOperation.set(operationId, entry);
  });

  const operations = [...byOperation.values()]
    .sort((left, right) => compareText(left.operationId, right.operationId))
    .map((entry) => ({
      ...entry,
      facetIds: entry.facetIds.sort(compareText),
      count: entry.facetIds.length,
    }));

  return {
    effectiveFacetIds: operations.flatMap((entry) => entry.facetIds).sort(compareText),
    operations,
  };
}

function threatRecords(baseSolid, resultSolid) {
  const before = summarizeEffectiveFacets(baseSolid);
  const after = summarizeEffectiveFacets(resultSolid);
  const afterByOperation = new Map(after.operations.map((entry) => [entry.operationId, entry]));

  return before.operations.flatMap((entry) => {
    const survivingIds = new Set(afterByOperation.get(entry.operationId)?.facetIds ?? []);
    const faceIds = entry.facetIds.filter((faceId) => !survivingIds.has(faceId));
    if (faceIds.length === 0) return [];
    const survivingCount = entry.count - faceIds.length;
    return [{
      operationId: entry.operationId,
      region: entry.region,
      ...(entry.operationType != null ? { operationType: entry.operationType } : {}),
      beforeCount: entry.count,
      survivingCount,
      removedCount: faceIds.length,
      fullyRemoved: survivingCount === 0,
      faceIds,
    }];
  });
}

/** Apply a draft to the committed solid and classify its visible/safety impact. */
export function evaluateDraftImpact({ baseSolid, planes, tolerance, preview = false }) {
  const beforeIds = new Set(baseSolid.faces.map((face, index) => face.facetId ?? stableFaceId(face, index)));
  const clip = preview ? clipPolyhedronPreview : clipPolyhedronByPlanes;
  let resultSolid;
  try { resultSolid = clip(baseSolid, planes, { tolerance: tolerance ?? (baseSolid.kind === "mesh" ? undefined : DEFAULT_TOLERANCE) }); } catch (error) {
    if (!(error instanceof PolyhedronError)) throw error;
    return {
      status: MEET_STATUS.UNREACHABLE, classification: JUMP_CLASSIFICATION.CONTACT_ONLY,
      error: "当前切面经过无法封闭的交点，请微调角度或深度。", reason: error.code,
      destructive: false, noOp: false, solidErased: false, faceRemoval: false,
      impactKind: "invalid-section", threats: [], generatedFaceCount: 0, removedFaceCount: 0,
      resultSolid: baseSolid,
    };
  }
  const threats = threatRecords(baseSolid, resultSolid);
  const solidErased = resultSolid.vertices.length === 0;
  const destructive = solidErased || threats.length > 0;
  const generatedFaceCount = new Set(resultSolid.faces.map((face, index) => face.facetId ?? stableFaceId(face, index)).filter(id => !beforeIds.has(id))).size;
  const removedFaceCount = threats.reduce((count, threat) => count + threat.removedCount, 0);
  const noOp = !solidErased && generatedFaceCount === 0 && removedFaceCount === 0;
  const faceRemoval = !solidErased && threats.length > 0;
  const classification = destructive
    ? JUMP_CLASSIFICATION.DESTRUCTIVE
    : generatedFaceCount > 0
      ? JUMP_CLASSIFICATION.FACET
      : JUMP_CLASSIFICATION.CONTACT_ONLY;

  return {
    classification,
    status: destructive ? MEET_STATUS.DESTRUCTIVE : MEET_STATUS.VALID,
    destructive,
    noOp,
    solidErased,
    faceRemoval,
    impactKind: solidErased ? "solid-erased" : faceRemoval ? "face-removal" : noOp ? "no-op" : "facet",
    threats,
    generatedFaceCount,
    removedFaceCount,
    resultSolid,
  };
}

/** Resolve the single commit gate shared by ordinary CUT, Jump, and Meet. */
export function resolveDraftCommitPolicy(impact, { allowNoOp = false } = {}) {
  if (impact.error || impact.solidErased || (impact.noOp && !allowNoOp)) return "block";
  // Covered faces remain in the parameter stack and return when a later cut
  // is removed or undone. Coverage is useful feedback, never a commit veto.
  if (impact.threats.length > 0) return "warn";
  return "allow";
}

/** Build stable shallow-to-deep Jump candidates from the committed solid only. */
export function generateJumpCandidates({
  baseSolid,
  normal: rawNormal,
  stock,
  targets = enumerateTopologyVertices(baseSolid),
  tolerance = DEFAULT_TOLERANCE,
}) {
  const normal = normalize(rawNormal);
  const supportOffset = rotationalStockSupportOffset(normal, stock);
  const solved = targets
    .map((target) => ({
      target,
      depth: supportOffset - dot(normal, target.fallbackWorldPoint),
    }))
    .filter(({ depth }) => depth >= 0)
    .sort((left, right) => left.depth - right.depth
      || compareText(left.target.topologyKey, right.target.topologyKey));

  const groups = [];
  for (const entry of solved) {
    const group = groups.at(-1);
    if (group && Math.abs(entry.depth - group[0].depth) <= tolerance) {
      group.push(entry);
    } else {
      groups.push([entry]);
    }
  }
  const representatives = groups.map((group) => [...group].sort(
    (left, right) => compareText(left.target.topologyKey, right.target.topologyKey),
  )[0]);

  return representatives.map(({ target, depth }, index) => ({
    source: "jump",
    key: target.topologyKey,
    target,
    depth,
    index,
  }));
}

/** With A locked, enumerate possible B vertices analytically without clipping any orbit. */
export function generateDualJumpCandidates({
  baseSolid,
  targetA,
  baseIndex,
  indexTeeth = 96,
  region,
  stock,
  fixedAngle = false,
  targets = enumerateTopologyVertices(baseSolid),
  tolerance = DEFAULT_TOLERANCE,
  coplanarTolerance = HORIZONTAL_COPLANAR_TOLERANCE,
}) {
  const solved = targets.map((target) => ({
    target,
    ...solveDualMeet({
      targetA, targetB: target, baseIndex, indexTeeth, region, stock, fixedAngle, tolerance, coplanarTolerance,
    }),
  })).filter((entry) => entry.status === MEET_STATUS.VALID)
    .sort((left, right) => left.industryAngleDeg - right.industryAngleDeg
      || compareText(left.target.topologyKey, right.target.topologyKey));
  const groups = [];
  if (fixedAngle) {
    for (const entry of solved) groups.push([entry]);
  } else {
    for (const entry of solved) {
      const group = groups.at(-1);
      if (group && Math.abs(entry.industryAngleDeg - group[0].industryAngleDeg) <= tolerance) {
        group.push(entry);
      } else {
        groups.push([entry]);
      }
    }
  }
  return groups.map((group, index) => {
    const entry = [...group].sort((left, right) => compareText(left.target.topologyKey, right.target.topologyKey))[0];
    return {
      source: "jump",
      key: entry.target.topologyKey,
      target: entry.target,
      depth: entry.depth,
      industryAngleDeg: entry.industryAngleDeg,
      normal: entry.normal,
      index,
    };
  });
}

/** Classify only a displayed or selected stop, using the complete CUT orbit. */
export function classifyJumpCandidate({
  candidate,
  baseSolid,
  normal: rawNormal,
  stock,
  planesForDepth,
  planesForCandidate,
  tolerance,
  preview = false,
}) {
  const normal = normalize(candidate.normal ?? rawNormal);
  const planes = planesForCandidate
    ? planesForCandidate(candidate)
    : planesForDepth
      ? planesForDepth(candidate.depth)
    : [{
      normal,
      offset: rotationalStockSupportOffset(normal, stock) - candidate.depth,
      faceId: "meet-jump-primary",
      operationId: "meet-jump-preview",
    }];
  const impact = evaluateDraftImpact({ baseSolid, planes, tolerance, preview });
  return { ...candidate, classification: impact.classification, threats: impact.threats, ...(impact.error ? { status: impact.status, message: impact.error, reason: impact.reason } : {}) };
}

/** Resolve the previous or next stable Jump stop without mutating draft state. */
export function adjacentJumpCandidateIndex({
  candidates,
  currentDepth,
  currentAngle,
  currentKey = null,
  fixedAngle = false,
  direction = 1,
  tolerance = 1e-7,
}) {
  const currentIndex = candidates.findIndex((candidate) => candidate.key === currentKey);
  if (currentIndex >= 0) {
    const adjacent = currentIndex + (direction < 0 ? -1 : 1);
    return adjacent >= 0 && adjacent < candidates.length ? adjacent : -1;
  }
  if (fixedAngle && currentAngle != null) {
    return direction > 0 && candidates.length > 0 ? 0 : -1;
  }
  const value = currentAngle ?? currentDepth;
  const field = currentAngle == null ? "depth" : "industryAngleDeg";
  return direction < 0
    ? candidates.findLastIndex((candidate) => candidate[field] < value - tolerance)
    : candidates.findIndex((candidate) => candidate[field] > value + tolerance);
}

/** Both endpoint identities must still exist; diagnostic coordinates never restore a source. */
export function resolvePersistedMeetTarget(target, baseSolid, {
  vertices = enumerateTopologyVertices(baseSolid),
  edges,
} = {}) {
  const isEdge = target.kind === "edge-point";
  const match = isEdge
    ? (edges ?? enumerateTopologyEdges(baseSolid, { targets: vertices }))
      .find((candidate) => candidate.topologyKey === target.edgeTopologyKey)
    : vertices
    .find((candidate) => candidate.topologyKey === target.topologyKey);

  if (!match) {
    return { status: MEET_STATUS.STALE, target: null, reason: "topology-missing" };
  }
  if (match.sourceGeometrySignature !== target.sourceGeometrySignature) {
    return { status: MEET_STATUS.STALE, target: isEdge ? createEdgeMeetTarget(match, target.ratio) : match, reason: "geometry-changed" };
  }
  return { status: MEET_STATUS.VALID, target: isEdge ? createEdgeMeetTarget(match, target.ratio) : match, reason: null };
}
