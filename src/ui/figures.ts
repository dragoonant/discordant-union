/**
 * Soldier sprites for the battlefield, loaded from `assets/figures/`. Each sheet is one figure in one
 * stance, drawn from the game's eight facings in DIRS order, eight square frames across. They are made
 * from 3D models by `tools/audition/sprite-page.html`, which fixes the numbers below. A sheet that has
 * not loaded, or is missing, leaves the renderer to draw its simple stand-in soldier.
 */
import type { Stance } from '../sim/types';

export type FigureKind = 'merc' | 'enemy';

/** Frame size in the sheet, and where the figure's feet are inside a frame. */
export const FRAME = 192;
export const FEET = { x: 96, y: 147 };
/** Sheet pixels to battlefield pixels at zoom 1: a standing soldier comes out about 53 px tall. */
export const FIGURE_SCALE = 0.46;
/** How far above the feet the top of each stance is, in battlefield pixels, for bars and labels. */
export const FIGURE_TOP: Record<Stance, number> = { stand: 56, crouch: 40, prone: 19 };

const BASE = `${import.meta.env.BASE_URL}assets/figures/`;
const sheets = new Map<string, HTMLImageElement>();
let started = false;

export function loadFigures() {
  if (started || typeof Image === 'undefined') return;
  started = true;
  for (const kind of ['merc', 'enemy'] as const) {
    for (const stance of ['stand', 'crouch', 'prone'] as const) {
      const img = new Image();
      img.onload = () => sheets.set(`${kind}-${stance}`, img);
      img.src = `${BASE}${kind}-${stance}.png`;
    }
  }
}

export const figureSheet = (kind: FigureKind, stance: Stance) => sheets.get(`${kind}-${stance}`) ?? null;
