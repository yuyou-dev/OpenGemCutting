/** The jewelry studio light field: `public/optics/studio.webp` stores
 * (radiance / range)^(1/4) as an equirectangular panorama, Z up, azimuth 0 at the centre column. */
export const STUDIO_MAP_RANGE = 16;
/** Small showcase spots: [azimuth°, elevation°]. Fire needs sources narrower than
 * the angular spread of a dispersed ray, which broad softboxes never provide. */
export const STUDIO_SPOTS = Object.freeze([[-62, 58], [18, 47], [74, 63], [128, 41], [171, 55], [-138, 49], [-96, 36], [-20, 71]]
  .map(([azimuth, elevation]) => {
    const a = azimuth * Math.PI / 180, e = elevation * Math.PI / 180;
    return Object.freeze([Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)].map(value => Number(value.toFixed(5))));
  }));
export const STUDIO_SPOT = Object.freeze({ radiance: 34, inner: .99955, outer: .9989 });
export const STUDIO_MAP_URL = 'optics/studio.webp';
