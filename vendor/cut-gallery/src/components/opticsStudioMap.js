import { STUDIO_MAP_URL } from '../domain/opticsStudio.js';

/** Units 0–6 belong to the tracers and their accumulators. */
export const STUDIO_MAP_UNIT = 7;

let pending = null;
/** The panorama is shared by every renderer on the page and fetched once. */
export function loadStudioMap() {
  pending ??= fetch(`${import.meta.env?.BASE_URL ?? '/'}${STUDIO_MAP_URL}`)
    .then(response => {
      if (!response.ok) throw new Error(`Studio light map: HTTP ${response.status}`);
      return response.blob();
    })
    .then(blob => createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
    .catch(error => { pending = null; throw error; });
  return pending;
}

export function bindStudioMap(gl, image) {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + STUDIO_MAP_UNIT);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  return texture;
}
