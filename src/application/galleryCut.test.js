import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { galleryUrl, loadGalleryCut } from './galleryCut.js';
import { importFacetingJSON } from '../domain/faceting.js';
import { inspectPresetSolid } from '../domain/presetQuality.js';

const folder = new URL('../../public/cuts/', import.meta.url);
const readJson = async (name) => JSON.parse(await readFile(new URL(name, folder), 'utf8'));
const fetcher = async (url) => ({ ok: true, json: () => readJson(url.replace('/app/cuts/', '')) });
const { presets, count } = await readJson('presets/catalog.json');

test('the public gallery holds only drawings placed in the public domain, with their credits', async () => {
  assert.equal(count, presets.length);
  const names = new Set(presets.map(({ id }) => id));
  for (const preset of presets) {
    assert.equal(preset.rights.status, 'public-domain', preset.id);
    assert.match(preset.rights.statement, /public domain/i, preset.id);
    assert.ok(preset.designer && preset.sourcePageUrl, preset.id);
  }
  // Nothing outside the index is shipped beside it.
  assert.deepEqual(new Set((await readdir(new URL('presets/documents/', folder))).map((name) => name.replace(/\.json$/, ''))), names);
  assert.deepEqual(new Set((await readdir(new URL('covers/', folder))).map((name) => name.replace(/\.webp$/, ''))), names);
  assert.equal((await readdir(new URL('presets/previews/', folder))).length, names.size * 4);
});

test('every gallery drawing omits contact details and opens as a closed solid', async () => {
  const text = await Promise.all(presets.map(({ id }) => readFile(new URL(`presets/documents/${id}.json`, folder), 'utf8')));
  for (const [index, { id, facetCount }] of presets.entries()) {
    assert.doesNotMatch(text[index], /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, id);
    const { issues, facetCount: solved } = inspectPresetSolid(importFacetingJSON(text[index]));
    assert.deepEqual([issues, solved], [[], facetCount], id);
  }
});

test('a gallery link opens the drawing, or its suggested proportions, as its own project', async () => {
  const wanted = presets.find(({ shapeKey }) => shapeKey === 'round');
  assert.equal(galleryUrl('/app/', { cut: wanted.id }), `/app/cuts/?cut=${wanted.id}`);
  const original = await loadGalleryCut({ id: wanted.id }, '/app/', fetcher);
  assert.equal(original.name, wanted.name);
  assert.ok(original.metadata.optics.material);
  const { proportions } = await readJson('presets/proportions.json');
  const adjustable = presets.find(({ id }) => proportions[id].suggestion);
  const [before, after] = [await loadGalleryCut({ id: adjustable.id }, '/app/', fetcher), await loadGalleryCut({ id: adjustable.id, optimized: true }, '/app/', fetcher)];
  assert.notDeepEqual(after.facets, before.facets);
  assert.equal(after.facets.length, before.facets.length);
  await assert.rejects(loadGalleryCut({ id: 'missing' }, '/app/', fetcher), /没有找到这个琢型/);
  const kept = presets.find(({ id }) => !proportions[id].suggestion);
  await assert.rejects(loadGalleryCut({ id: kept.id, optimized: true }, '/app/', fetcher), /没有优化比例/);
});
