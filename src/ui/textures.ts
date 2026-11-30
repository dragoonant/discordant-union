/**
 * Surface photographs for the battlefield, loaded from `assets/tex/`. Each sheet repeats without a seam.
 * Until a sheet has loaded, or if it is missing, the renderer paints that surface in its flat colour.
 */
const NAMES = ['grass', 'dirt', 'road', 'floor', 'plaster', 'wood', 'roof', 'stone', 'sack'] as const;
export type TexName = (typeof NAMES)[number];

/** Texture pixels along one tile edge: each 512 px sheet covers four tiles before it repeats. */
export const TEX_PER_TILE = 128;

const BASE = `${import.meta.env.BASE_URL}assets/tex/`;
const images = new Map<TexName, HTMLImageElement>();
const patterns = new Map<TexName, CanvasPattern>();
let started = false;

export function loadTextures() {
  if (started || typeof Image === 'undefined') return;
  started = true;
  for (const name of NAMES) {
    const img = new Image();
    img.onload = () => images.set(name, img);
    img.src = `${BASE}${name}.jpg`;
  }
}

export function pattern(ctx: CanvasRenderingContext2D, name: TexName): CanvasPattern | null {
  let p = patterns.get(name) ?? null;
  if (!p) {
    const img = images.get(name);
    if (!img) return null;
    p = ctx.createPattern(img, 'repeat');
    if (p) patterns.set(name, p);
  }
  return p;
}
