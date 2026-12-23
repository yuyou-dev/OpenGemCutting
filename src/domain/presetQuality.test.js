import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { inspectGemCadAsc } from "./gemcadAsc.js";
import { createCenteredCube } from "./geometry.js";
import { summarizeEffectiveFacets } from "./meetJump.js";
import { inspectPresetPolyhedron, inspectPresetSolid } from "./presetQuality.js";

function cutCube(size = 1) {
  const solid = createCenteredCube(size);
  solid.faces.forEach((face, index) => { face.id = `cut-${index}`; face.sourceOperationId = `tier-${index}`; });
  return solid;
}
function cubeDocument(size = 1) {
  return {
    stock: { size: 2, center: [0, 0, 0] },
    facets: cutCube(size).faces.map((face) => ({
      id: face.id, patternId: face.sourceOperationId, region: "crown",
      plane: { normal: face.normal, offset: size / 2 },
    })),
  };
}
const codes = (result) => result.issues.map((issue) => issue.code);

test("accepts the real Astryx ASC solid and counts only final faces", async () => {
  const source = await readFile(new URL("./fixtures/astryx-star.asc", import.meta.url), "utf8");
  const { document } = inspectGemCadAsc(source);
  const result = inspectPresetSolid(document);
  assert.deepEqual(result.issues, []);
  assert.equal(result.facetCount, 57);
  assert.equal(result.metrics.eulerCharacteristic, 2);
  assert.ok(result.fingerprint);
});

test("counts the editor's effective facets and reports faces too small to cut", async () => {
  const source = await readFile(new URL("./fixtures/astryx-star.asc", import.meta.url), "utf8");
  const { document } = inspectGemCadAsc(source);
  const clean = inspectPresetSolid(document);
  assert.equal(clean.phantomFaceCount, 0);
  assert.equal(clean.facetCount, summarizeEffectiveFacets(clean.solid).effectiveFacetIds.length);

  const chamfered = (inset) => {
    const cube = cubeDocument();
    return inspectPresetSolid({ ...cube, facets: [...cube.facets, {
      id: "chamfer", patternId: "chamfer", region: "crown",
      plane: { normal: { x: Math.SQRT1_2, y: Math.SQRT1_2, z: 0 }, offset: Math.SQRT1_2 - inset },
    }] });
  };
  assert.deepEqual([chamfered(1e-2).facetCount, chamfered(1e-2).phantomFaceCount], [7, 0]);
  assert.equal(chamfered(1e-6).phantomFaceCount, 1);
});

test("accepts a small positive-volume solid without an arbitrary volume cutoff", () => {
  const result = inspectPresetSolid(cubeDocument(0.01));
  assert.deepEqual(result.issues, []);
  assert.ok(result.metrics.volume > 0 && result.metrics.volume < 0.01);
});

test("fingerprint ignores tier order, metadata, redundant and covered cuts", () => {
  const document = cubeDocument();
  const expected = inspectPresetSolid(document);
  const changed = {
    ...document, name: "Another name",
    facets: [
      { ...document.facets[0], id: "covered", patternId: "covered", plane: { ...document.facets[0].plane, offset: 0.75 } },
      ...document.facets.toReversed(),
      { ...document.facets[0], id: "redundant", patternId: "redundant" },
    ],
  };
  const result = inspectPresetSolid(changed);
  assert.deepEqual(result.issues, []);
  assert.equal(result.fingerprint, expected.fingerprint);
  assert.equal(result.facetCount, 6);
  assert.equal(result.tierCount, 6);
  assert.notEqual(inspectPresetSolid(cubeDocument(0.9)).fingerprint, expected.fingerprint);
});

test("splits a legitimate T junction before manifold and Euler checks", () => {
  const solid = cutCube();
  const face = solid.faces[0];
  const a = solid.vertices[face.vertexIndices[0]];
  const b = solid.vertices[face.vertexIndices[1]];
  solid.vertices.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
  face.vertexIndices.splice(1, 0, solid.vertices.length - 1);
  assert.deepEqual(inspectPresetPolyhedron(solid).issues, []);
});

test("rejects actual holes and duplicate faces", () => {
  const hole = cutCube();
  hole.faces.pop();
  assert.ok(codes(inspectPresetPolyhedron(hole)).includes("NON_MANIFOLD_EDGES"));
  assert.ok(codes(inspectPresetPolyhedron(hole)).includes("EULER_MISMATCH"));
  const duplicate = cutCube();
  duplicate.faces.push(structuredClone(duplicate.faces[0]));
  assert.ok(codes(inspectPresetPolyhedron(duplicate)).includes("NON_MANIFOLD_EDGES"));
});

test("rejects nonplanar, reversed, degenerate and nonfinite mesh data", () => {
  const warped = cutCube();
  warped.vertices[0].x += 0.1;
  assert.ok(codes(inspectPresetPolyhedron(warped)).includes("NON_PLANAR_FACE"));
  const reversed = cutCube();
  reversed.faces[0].vertexIndices.reverse();
  assert.ok(codes(inspectPresetPolyhedron(reversed)).includes("NON_MANIFOLD_EDGES"));
  const degenerate = cutCube();
  degenerate.faces[0].vertexIndices = [0, 0, 1];
  assert.ok(codes(inspectPresetPolyhedron(degenerate)).includes("DEGENERATE_FACE"));
  const nonfinite = cutCube();
  nonfinite.vertices[0].x = NaN;
  assert.deepEqual(codes(inspectPresetPolyhedron(nonfinite)), ["NONFINITE_GEOMETRY"]);
});

test("rejects an empty solid and retained rough faces without inventing cut facets", () => {
  const document = cubeDocument();
  document.facets[0].plane.offset = -2;
  const empty = inspectPresetSolid(document);
  assert.deepEqual(codes(empty), ["EMPTY_SOLID"]);
  assert.equal(empty.facetCount, 0);
  assert.equal(empty.fingerprint, null);
  const rough = inspectPresetSolid({ ...cubeDocument(), facets: [] });
  assert.ok(codes(rough).includes("ROUGH_STOCK_REMAINS"));
  assert.equal(rough.facetCount, 0);
});

test("fingerprint normalizes equivalent plane equations and preserves direction", () => {
  const document = cubeDocument();
  document.facets[2].plane.offset = 0.4;
  const fingerprint = inspectPresetSolid(document).fingerprint;
  const scaled = structuredClone(document);
  for (const facet of scaled.facets) {
    facet.plane.normal = Object.fromEntries(Object.entries(facet.plane.normal).map(([axis, value]) => [axis, value * 3]));
    facet.plane.offset *= 3;
  }
  assert.equal(inspectPresetSolid(scaled).fingerprint, fingerprint);
  const rotated = structuredClone(document);
  for (const facet of rotated.facets) {
    const { x, y, z } = facet.plane.normal;
    facet.plane.normal = { x: -y, y: x, z };
  }
  assert.notEqual(inspectPresetSolid(rotated).fingerprint, fingerprint);
});

test("numerical topology repair does not accept an actual open seam", () => {
  const solid = cutCube();
  const face = solid.faces[0];
  const original = solid.vertices[face.vertexIndices[0]];
  solid.vertices.push({ ...original, x: original.x + 0.001 });
  face.vertexIndices[0] = solid.vertices.length - 1;
  assert.ok(codes(inspectPresetPolyhedron(solid)).includes("NON_MANIFOLD_EDGES"));
});


test("table changes preserve closed caps at nearly collinear projected vertices", async () => {
  const source = JSON.parse(await readFile(new URL("../../public/presets/documents/99478-pc-04-232-ideal-emerald-133-quartz.json", import.meta.url), "utf8"));
  // Real optical-study variants: positive turns smaller than the former area
  // epsilon must survive hull construction, then use normal edge simplification.
  const offsets = [0.3501840041, 0.3499571222479759, 0.3481420672, 0.345873248];
  let previousVolume = Infinity;
  for (const offset of offsets) {
    const document = structuredClone(source);
    const table = document.facets.find(f => f.id === "table-facet:96");
    table.plane.offset = offset;
    table.depth = 1 - offset;
    const result = inspectPresetSolid(document);
    assert.deepEqual(result.issues, [], `table offset ${offset}`);
    assert.equal(result.facetCount, 53);
    assert.equal(result.metrics.eulerCharacteristic, 2);
    assert.ok(result.metrics.volume < previousVolume);
    assert.ok(result.metrics.volume > 1.30 && result.metrics.volume < 1.32);
    previousVolume = result.metrics.volume;
    if (offset === offsets[1]) assert.ok(Math.abs(result.metrics.volume - 1.309020772) < 1e-6);
  }
});
