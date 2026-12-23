/** Wavelength-dependent index and the spectral-to-display resolve used by the
 * jewelry studio renderer. Pure numbers; the renderer only uploads the results. */
const D_LINE = 589.3, B_LINE = 686.7, G_LINE = 430.8;

const sellmeier = terms => nm => {
  const square = (nm / 1000) ** 2;
  return Math.sqrt(1 + terms.reduce((sum, [b, c]) => sum + b * square / (square - c * c), 0));
};
// Peter (1923) diamond; Malitson & Dodge corundum (ordinary ray); Ghosh (1999) quartz (ordinary ray).
const CURVES = {
  diamond: sellmeier([[.3306, .175], [4.3356, .106]]),
  corundum: sellmeier([[1.4313493, .0726631], [.65054713, .1193242], [5.3414021, 18.028251]]),
  quartz: nm => {
    const square = (nm / 1000) ** 2;
    return Math.sqrt(1.28604141 + 1.07044083 * square / (square - .0100585997) + 1.10202242 * square / (square - 100));
  },
};
const FAMILY = { diamond: 'diamond', ruby: 'corundum', blueSapphire: 'corundum', sapphire: 'corundum',
  quartz: 'quartz', amethyst: 'quartz', citrine: 'quartz' };

/** Published curves are used only as the shape between the material's own nD
 * and its B–G dispersion; every other material uses a two-term Cauchy curve. */
export function refractiveIndexAt({ preset, ior, dispersion }, nm) {
  const curve = CURVES[FAMILY[preset]];
  const shape = curve
    ? (curve(nm) - curve(D_LINE)) / (curve(G_LINE) - curve(B_LINE))
    : (1 / nm ** 2 - 1 / D_LINE ** 2) / (1 / G_LINE ** 2 - 1 / B_LINE ** 2);
  return Math.max(1.001, ior + dispersion * shape);
}

/** Smooth partition of unity over the red, green and blue light samples. */
export function spectralBasis(nm) {
  const between = (from, to) => Math.min(1, Math.max(0, (nm - from) / (to - from)));
  const blueToGreen = between(460, 540), greenToRed = between(550, 620);
  return [greenToRed, blueToGreen - greenToRed, 1 - blueToGreen];
}

// Multi-lobe fit of the CIE 1931 observer (Wyman, Sloan & Shirley 2013).
function observer(nm) {
  const lobe = (mean, below, above) => Math.exp(-.5 * ((nm - mean) * (nm < mean ? below : above)) ** 2);
  return [
    .362 * lobe(442, .0624, .0374) + 1.056 * lobe(599.8, .0264, .0323) - .065 * lobe(501.1, .049, .0382),
    .821 * lobe(568.8, .0213, .0247) + .286 * lobe(530.9, .0613, .0322),
    1.217 * lobe(437, .0845, .0278) + .681 * lobe(459, .0385, .0725),
  ];
}
const linearRgb = ([x, y, z]) => [3.2406 * x - 1.5372 * y - .4986 * z, -.9689 * x + 1.8758 * y + .0415 * z, .0557 * x - .204 * y + 1.057 * z];
const multiply = (a, b) => a.map(row => [0, 1, 2].map(c => row[0] * b[0][c] + row[1] * b[1][c] + row[2] * b[2][c]));
function invert(m) {
  const c = (i, j) => m[(i + 1) % 3][(j + 1) % 3] * m[(i + 2) % 3][(j + 2) % 3] - m[(i + 1) % 3][(j + 2) % 3] * m[(i + 2) % 3][(j + 1) % 3];
  const determinant = m[0][0] * c(0, 0) + m[0][1] * c(0, 1) + m[0][2] * c(0, 2);
  return [0, 1, 2].map(j => [0, 1, 2].map(i => c(i, j) / determinant));
}

/** One spectral cycle: eight passes of three wavelengths, 24 in total. */
export const SPECTRAL_CYCLE = 8;
/** Half a cycle for moving pictures, where neighbouring frames share the work. */
export const FILM_CYCLE = 4;
function spectralPasses(cycle, order) {
  const count = cycle * 3, step = 265 / count;
  const passes = Array.from({ length: cycle }, (_, pass) => {
    // Bit-reversed offsets keep any prefix of the cycle spread over the band.
    const offset = order[pass];
    const wavelengths = [2, 1, 0].map(third => 415 + step * (third * cycle + offset + .5));
    const colors = wavelengths.map(nm => linearRgb(observer(nm)));
    return { wavelengths, basis: wavelengths.map(spectralBasis), resolve: [0, 1, 2].map(row => colors.map(color => color[row])) };
  });
  // A cycle must return every RGB light unchanged when nothing disperses.
  const total = passes.map(({ resolve, basis }) => multiply(resolve, basis))
    .reduce((sum, value) => sum.map((row, i) => row.map((item, j) => item + value[i][j])));
  const correction = invert(total);
  return Object.freeze(passes.map(pass => ({ ...pass, resolve: multiply(correction, pass.resolve).map(row => row.map(value => value * cycle)) })));
}
export const SPECTRAL_PASSES = spectralPasses(SPECTRAL_CYCLE, [0, 4, 2, 6, 1, 5, 3, 7]);
export const FILM_PASSES = spectralPasses(FILM_CYCLE, [0, 2, 1, 3]);

const IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** The complete single-sample image shown while the view moves. */
export const PREVIEW_PASS = Object.freeze({ wavelengths: [640, 540, 440], basis: IDENTITY, resolve: IDENTITY });

/** Same material units as the other environments: colour is an absorption tint. */
export function materialAbsorption({ absorption }, bodyColor) {
  return bodyColor.map(value => absorption - Math.log(Math.max(value, .02)) * .9);
}
