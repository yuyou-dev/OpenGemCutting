import {
  getCuttingReference,
  rotateFacetsByTeeth,
  scaleFacetsAlongZ,
  translateFacetsAlongZ,
} from '../domain/faceting.js';
import { resolveGroupReference } from '../domain/groupReference.js';

/** The same ordered composition serves preview and commit; neither writes document state.
 * A cached reference may be supplied by a view that also displays group height controls. */
export function transformGroupFacets(
  document,
  region,
  { scale = 1, deltaZ = 0, rotationTeeth = 0, indexTeeth = document.indexGear.teeth } = {},
  reference,
) {
  if (!['crown', 'pavilion'].includes(region)) throw new RangeError('整体变换只适用于冠部或亭部。');
  if (scale === 1 && !deltaZ && !rotationTeeth) return document.facets;
  const stock = getCuttingReference(document);
  let transformed = document.facets.filter((facet) => facet.region === region);
  if (scale !== 1) {
    const boundary = reference ?? resolveGroupReference(document);
    transformed = scaleFacetsAlongZ(transformed, scale, region === 'crown' ? boundary.top : boundary.bottom, { stock });
  }
  if (deltaZ) transformed = translateFacetsAlongZ(transformed, deltaZ, { stock });
  if (rotationTeeth) {
    const rotated = new Map(rotateFacetsByTeeth(
      transformed.filter((facet) => facet.metadata?.operationType !== 'table'),
      rotationTeeth,
      { stock, indexTeeth },
    ).map((facet) => [facet.id, facet]));
    transformed = transformed.map((facet) => rotated.get(facet.id) ?? facet);
  }
  const byId = new Map(transformed.map((facet) => [facet.id, facet]));
  return document.facets.map((facet) => byId.get(facet.id) ?? facet);
}
