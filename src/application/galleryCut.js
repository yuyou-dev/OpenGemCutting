import { createPresetLibrary } from '../domain/presetLibrary.js';
import { assertValidDocumentGeometry } from '../domain/documentGeometry.js';
import { exportFacetingJSON, importFacetingJSON } from '../domain/faceting.js';
import { projectDesign } from './projectDesign.js';
import { readProportions } from '../../vendor/cut-gallery/src/application/cutGallery.js';
import { createStaticPresetProvider } from '../../vendor/cut-gallery/src/domain/presetLibrary.js';

export { galleryUrl, takeLinkedCut } from '../../vendor/cut-gallery/src/application/cutGallery.js';

/** A cut requested by a gallery link, read from the gallery's own library and rebuilt by
 * this workbench. It keeps its published name; the original drawing is never changed. */
export async function loadGalleryCut({ id, optimized = false }, base, fetcher = fetch) {
  const dataBase = `${base}cuts/`;
  const library = createPresetLibrary([createStaticPresetProvider({ publicBase: dataBase, fetcher })]);
  const preset = (await library.list()).find((item) => item.id === id);
  if (!preset) throw new Error('没有找到这个琢型，链接可能已失效。请从琢型图库重新选择。');
  const document = await projectDesign({ presetId: id, name: preset.name }, library);
  if (!optimized) return document;
  const suggestion = (await readProportions(dataBase, fetcher))[id]?.suggestion;
  if (!suggestion) throw new Error('这个琢型没有优化比例，请从图库打开原设计。');
  const { withOptimizedProportions } = await import('../../vendor/cut-gallery/src/application/proportionAdvice.js');
  const adjusted = importFacetingJSON(exportFacetingJSON(withOptimizedProportions(document, suggestion)));
  assertValidDocumentGeometry(adjusted);
  return adjusted;
}
