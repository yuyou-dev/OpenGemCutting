// The address holds the whole gallery state, so any filtered list or cut can be shared.
const PARAMETERS = { query: 'q', shape: 'shape', facets: 'facets', ratio: 'ratio', gear: 'gear', designer: 'author', view: 'view', page: 'page', cut: 'cut' };
export const GALLERY_DEFAULTS = Object.freeze({ query: '', shape: 'all', facets: 'all', ratio: 'all', gear: 'all', designer: 'all', view: 'compare', page: 1, cut: '' });

export const GALLERY_VIEWS = Object.freeze(['compare', 'finished', 'top', 'isometric']);

/** How to lay a cut's top drawing beside its finished picture: same way up, same size.
 * Drawings are 320×240 with a 20px margin, so a long horizontal stone fills more of it. */
export function topDrawingPlacement({ uprightQuarters = 0, shapeKey, lengthToWidth }) {
  const wide = uprightQuarters % 2 === 1 || shapeKey === 'heart' || shapeKey === 'shield';
  return { rotate: uprightQuarters ? uprightQuarters * -90 : 0, scale: 256 / (wide ? Math.min(280, 200 * lengthToWidth) : 200) };
}

export function readGallerySearch(search) {
  const parameters = new URLSearchParams(search);
  const state = Object.fromEntries(Object.entries(PARAMETERS).map(([key, name]) => [key, parameters.get(name) || GALLERY_DEFAULTS[key]]));
  return { ...state, view: GALLERY_VIEWS.includes(state.view) ? state.view : GALLERY_DEFAULTS.view, page: Math.max(1, Number.parseInt(state.page, 10) || 1) };
}

export const galleryUrl = (base, state = {}) => {
  const parameters = new URLSearchParams();
  for (const [key, name] of Object.entries(PARAMETERS)) {
    if (state[key] !== undefined && state[key] !== GALLERY_DEFAULTS[key]) parameters.set(name, state[key]);
  }
  const search = parameters.toString();
  return `${base}cuts/${search ? `?${search}` : ''}`;
};

export const workbenchCutUrl = (base, id, { optimized = false } = {}) => `${base}?${new URLSearchParams({ preset: id, ...(optimized ? { proportions: 'optimized' } : {}) })}`;

/** Read the requested cut once and drop it from the address, so a reload cannot create the project again. */
export function takeLinkedCut() {
  const url = new URL(window.location.href);
  const id = url.searchParams.get('preset');
  if (id === null) return null;
  const optimized = url.searchParams.get('proportions') === 'optimized';
  url.searchParams.delete('preset');
  url.searchParams.delete('proportions');
  window.history.replaceState(window.history.state, '', url);
  return id ? { id, optimized } : null;
}

/** Suggested proportions per cut: two height factors plus readings, never a second drawing. */
export async function readProportions(base, fetcher = fetch) {
  const response = await fetcher(`${base}presets/proportions.json`);
  if (!response.ok) throw new Error(`无法读取优化比例：${response.status}`);
  return (await response.json()).proportions;
}

/** Where the finished pictures live. `films` is "all" or the ids filmed so far; moving
 * the storage changes one address. `covers` alone, relative to the library, publishes
 * still pictures without clips: the list shows them and the detail page renders live. */
export async function readCutFilms(base, fetcher = fetch) {
  const none = () => null;
  try {
    const response = await fetcher(`${base}presets/media.json`);
    if (!response.ok) return none;
    const { base: storage, films = [], covers } = await response.json();
    if (!storage && !covers) return none;
    const filmed = films === 'all' ? null : new Set(films), stills = covers ? `${base}${covers}` : storage;
    return (id) => {
      const clip = Boolean(storage) && (!filmed || filmed.has(id));
      return clip || covers ? { video: clip ? `${storage}${id}.mp4` : null, poster: `${stills}${id}.webp` } : null;
    };
  } catch { return none; }
}
