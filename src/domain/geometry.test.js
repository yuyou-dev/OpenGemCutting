import assert from "node:assert/strict";
import test from "node:test";

import { isDeepStrictEqual } from "node:util";
import {
  clipPolyhedron,
  clipPolyhedronByPlanes,
  createCenteredCube,
  faceArea,
  faceCentroid,
  measurePolyhedron,
  polyhedronSurfaceArea,
  polyhedronVolume,
} from "./geometry.js";

const EPSILON = 1e-9;

function approximately(actual, expected, tolerance = EPSILON) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${actual} to be within ${tolerance} of ${expected}`,
  );
}

function approximatelyVector(actual, expected, tolerance = EPSILON) {
  approximately(actual.x, expected.x, tolerance);
  approximately(actual.y, expected.y, tolerance);
  approximately(actual.z, expected.z, tolerance);
}

function assertUniqueVertices(polyhedron, tolerance = 1e-8) {
  for (let a = 0; a < polyhedron.vertices.length; a += 1) {
    for (let b = a + 1; b < polyhedron.vertices.length; b += 1) {
      const first = polyhedron.vertices[a];
      const second = polyhedron.vertices[b];
      const separation = Math.hypot(
        first.x - second.x,
        first.y - second.y,
        first.z - second.z,
      );
      assert.ok(separation > tolerance, `vertices ${a} and ${b} were not deduplicated`);
    }
  }
}

test("large cross-sections retain the exact convex cap and face provenance", () => {
  // A 128-sided bipyramid exercises the spatial cap dedupe, including the
  // same intersection arriving from both adjacent faces.
  const n = 128;
  const vertices = Array.from({ length: n }, (_, index) => ({
    x: Math.cos(index * 2 * Math.PI / n),
    y: Math.sin(index * 2 * Math.PI / n),
    z: 0,
  }));
  vertices.push({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 });
  const faces = [];
  for (let index = 0; index < n; index += 1) {
    const mid = (index + 0.5) * 2 * Math.PI / n;
    for (const sign of [1, -1]) {
      faces.push({
        id: `face-${index}-${sign}`, sourceOperationId: `tier-${sign}`,
        vertexIndices: sign === 1 ? [index, (index + 1) % n, n] : [(index + 1) % n, index, n + 1],
        normal: { x: Math.cos(mid), y: Math.sin(mid), z: sign * Math.cos(Math.PI / n) },
      });
    }
  }
  const source = { vertices, faces };
  const before = structuredClone(source);
  const plane = { normal: [0, 0, 1], offset: 0.5, faceId: "cap", operationId: "cut" };
  const result = clipPolyhedron(source, plane);
  const baseArea = n * Math.sin(2 * Math.PI / n) / 2;
  approximately(polyhedronVolume(result), baseArea * (2 - 0.5 ** 3) / 3);
  approximately(faceArea(result, "cap"), baseArea / 4);
  assert.equal(result.faces.find((face) => face.id === "cap").vertexIndices.length, n);
  assert.equal(result.faces.length, 2 * n + 1);
  assert.equal(result.vertices.length, 2 * n + 1);
  assert.equal(result.faces.filter((face) => face.sourceOperationId === "tier-1").length, n);
  assert.deepEqual(source, before);
  assertUniqueVertices(result);
  const reversed = clipPolyhedron({ vertices, faces: [...faces].reverse() }, plane);
  approximately(polyhedronVolume(reversed), polyhedronVolume(result));
  approximately(faceArea(reversed, "cap"), faceArea(result, "cap"));
});

test("centered cube has outward faces and exact base measurements", () => {
  const cube = createCenteredCube(2);

  assert.equal(cube.vertices.length, 8);
  assert.equal(cube.faces.length, 6);
  assert.equal(new Set(cube.faces.map((face) => face.id)).size, 6);
  for (const face of cube.faces) {
    assert.equal(face.vertexIndices.length, 4);
    approximately(faceArea(cube, face), 4);
    approximately(Math.hypot(face.normal.x, face.normal.y, face.normal.z), 1);
  }

  approximately(polyhedronVolume(cube), 8);
  approximately(polyhedronSurfaceArea(cube), 24);
  approximatelyVector(faceCentroid(cube, "cube:+z"), { x: 0, y: 0, z: 1 });
});

test("axis-aligned clipping creates an outward cap with operation metadata", () => {
  const cube = createCenteredCube();
  const clipped = clipPolyhedron(cube, {
    normal: [2, 0, 0],
    offset: 0,
    id: "operation-17",
    faceId: "facet-17",
    region: "crown",
    keep: "less-than-or-equal",
  });

  assert.equal(clipped.vertices.length, 8);
  assert.equal(clipped.faces.length, 6);
  assert.equal(clipped.faces.some((face) => face.id === "cube:+x"), false);
  approximately(polyhedronVolume(clipped), 4);

  const cap = clipped.faces.find((face) => face.id === "facet-17");
  assert.ok(cap);
  assert.equal(cap.sourceOperationId, "operation-17");
  assert.equal(cap.region, "crown");
  approximatelyVector(cap.normal, { x: 1, y: 0, z: 0 });
  approximately(faceArea(clipped, cap), 4);
  approximatelyVector(faceCentroid(clipped, cap), { x: 0, y: 0, z: 0 });
  assertUniqueVertices(clipped);

  // Geometry operations are immutable, so undo history can retain the stock.
  assert.equal(cube.vertices.length, 8);
  assert.equal(cube.faces.some((face) => face.id === "cube:+x"), true);
});

test("oblique clipping accepts d and builds a single coplanar convex cap", () => {
  const clipped = clipPolyhedron(createCenteredCube(), {
    normal: { x: 1, y: 1, z: 1 },
    d: 0,
  });

  approximately(polyhedronVolume(clipped), 4);
  assert.equal(clipped.vertices.length, 10);
  assert.equal(clipped.faces.length, 7);

  const cap = clipped.faces.find((face) => face.id.startsWith("cut-"));
  assert.ok(cap);
  assert.equal(cap.vertexIndices.length, 6);
  approximately(faceArea(clipped, cap), 3 * Math.sqrt(3));
  approximatelyVector(cap.normal, {
    x: 1 / Math.sqrt(3),
    y: 1 / Math.sqrt(3),
    z: 1 / Math.sqrt(3),
  });
  for (const index of cap.vertexIndices) {
    const point = clipped.vertices[index];
    approximately(point.x + point.y + point.z, 0);
  }
  assertUniqueVertices(clipped);
});

test("tolerance makes near-coincident cuts safe and avoids duplicate faces", () => {
  const cube = createCenteredCube();
  const noOp = clipPolyhedron(
    cube,
    { normal: [1, 0, 0], offset: 1 + 1e-10 },
    { tolerance: 1e-8 },
  );

  assert.deepEqual(noOp, cube);
  assert.notEqual(noOp, cube);
  assert.notEqual(noOp.vertices, cube.vertices);

  const half = clipPolyhedron(cube, { normal: [1, 0, 0], offset: 0 });
  const repeated = clipPolyhedron(
    half,
    { normal: [1, 0, 0], offset: -1e-12 },
    { tolerance: 1e-8 },
  );
  assert.equal(repeated.vertices.length, half.vertices.length);
  assert.equal(repeated.faces.length, half.faces.length);
  approximately(polyhedronVolume(repeated), 4);
  assertUniqueVertices(repeated);
});

test("fully rejected and translated solids have well-defined measurements", () => {
  const empty = clipPolyhedron(createCenteredCube(), {
    normal: [1, 0, 0],
    offset: -2,
  });
  assert.deepEqual(empty.vertices, []);
  assert.deepEqual(empty.faces, []);
  assert.equal(polyhedronVolume(empty), 0);

  const translated = createCenteredCube({ size: 4, center: [10, -3, 7] });
  const measurements = measurePolyhedron(translated);
  approximately(measurements.volume, 64);
  approximately(measurements.surfaceArea, 96);
  approximatelyVector(measurements.centroid, { x: 10, y: -3, z: 7 });
  assert.equal(measurements.faces.length, 6);
  assert.ok(measurements.faces.every((face) => Math.abs(face.area - 16) <= EPSILON));
});

test("invalid half-spaces fail clearly", () => {
  const cube = createCenteredCube();
  assert.throws(
    () => clipPolyhedron(cube, { normal: [0, 0, 0], offset: 0 }),
    /non-zero/,
  );
  assert.throws(
    () => clipPolyhedron(cube, { normal: [1, 0, 0], offset: Number.NaN }),
    /finite/,
  );
  assert.throws(
    () => clipPolyhedron(cube, { normal: [1, 0, 0], offset: 0, keep: "greater" }),
    /only the <= half-space/,
  );
});

test("ordered clipping reuses shared prefixes and stays bit-identical to a fresh replay", () => {
  const planes = Array.from({ length: 24 }, (_, i) => {
    const a = (i * 2 * Math.PI) / 24, tilt = i % 2 ? 0.55 : -0.7;
    return { normal: { x: Math.cos(a), y: Math.sin(a), z: tilt }, offset: 0.62 + (i % 3) * 0.02, faceId: `f${i}`, operationId: `op${i % 4}` };
  });
  // Reference: the uncached replay, cloning the blank first and clipping one plane at a time.
  const replay = (list) => list.reduce((solid, plane) => (solid.vertices.length ? clipPolyhedron(solid, plane) : solid),
    clipPolyhedron(createCenteredCube(2), { normal: { x: 0, y: 0, z: 1 }, offset: 10 }));
  const cube = createCenteredCube(2), before = structuredClone(cube);
  const prefix = clipPolyhedronByPlanes(cube, planes.slice(0, 15));
  const full = clipPolyhedronByPlanes(cube, planes);
  const branch = clipPolyhedronByPlanes(cube, planes.filter((_, i) => i !== 7));
  assert.ok(isDeepStrictEqual(prefix, replay(planes.slice(0, 15))));
  assert.ok(isDeepStrictEqual(full, replay(planes)));
  assert.ok(isDeepStrictEqual(branch, replay(planes.filter((_, i) => i !== 7))));
  assert.equal(clipPolyhedronByPlanes(cube, planes), full, "the same planes return the shared result");
  assert.ok(isDeepStrictEqual(cube, before), "the input solid is never modified");
  // -0 and 0 are different keys: each keeps its own exact result.
  const signed = clipPolyhedronByPlanes(cube, [{ normal: { x: -0, y: 0.3, z: 1 }, offset: 0.5 }]);
  assert.ok(isDeepStrictEqual(signed, clipPolyhedron(cube, { normal: { x: -0, y: 0.3, z: 1 }, offset: 0.5 })));
  assert.notEqual(clipPolyhedronByPlanes(cube, [{ normal: { x: 0, y: 0.3, z: 1 }, offset: 0.5 }]), signed);
  assert.notEqual(clipPolyhedronByPlanes(cube, []), cube, "no planes still returns a copy");
});

const closureGap = (solid) => {
  const sum = solid.faces.reduce((total, face) => {
    const area = faceArea(solid, face);
    return { x: total.x + face.normal.x * area, y: total.y + face.normal.y * area, z: total.z + face.normal.z * area };
  }, { x: 0, y: 0, z: 0 });
  return Math.hypot(sum.x, sum.y, sum.z);
};

test("three cuts meeting at one rounded point keep every face corner", () => {
  // Each plane misses (1, 0.5, 1) by a few nanounits, as rounded depths do.
  const planes = [
    { normal: { x: 0.6123724356957946, y: 0.35355339059327373, z: 0.7071067811865475 }, d: 1.496255912778979 },
    { normal: { x: 0.32139380484326974, y: 0.5566703992264194, z: 0.766044443118978 }, d: 1.3657734501754575 },
    { normal: { x: 0.409576022144496, y: 0.2867882181755231, z: 0.8660254037844386 }, d: 1.418995536616696 },
  ];
  const solid = planes.reduce((result, plane, index) => clipPolyhedron(result, plane, { faceId: `cut-${index}` }), createCenteredCube(2));
  assert.ok(closureGap(solid) < 1e-7, `open by ${closureGap(solid)}`);
});

test("a table keeps the corner between two chamfers that nearly vanish there", () => {
  const chamfer = (degrees) => {
    const x = Math.cos(degrees * Math.PI / 180);
    const y = Math.sin(degrees * Math.PI / 180);
    return { normal: { x, y, z: -0.3 }, d: x + y - 1e-4 * x * y };
  };
  const solid = [chamfer(30), chamfer(60), { normal: { x: 0, y: 0, z: 1 }, d: 0 }]
    .reduce((result, plane, index) => clipPolyhedron(result, plane, { faceId: `cut-${index}` }), createCenteredCube(2));
  assert.ok(closureGap(solid) < 1e-12, `open by ${closureGap(solid)}`);
  const table = solid.faces.find((face) => face.id === "cut-2");
  assert.equal(table.vertexIndices.length, 6);
});
