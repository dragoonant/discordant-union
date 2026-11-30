/**
 * Rendered trees, bushes and cover, loaded from `assets/props/`. Until a picture has loaded, or if it
 * is missing, the renderer draws its simple shape for that object instead.
 */
import type { ObjKind } from '../sim/map';

const NAMES = ['pine', 'pine2', 'bush', 'rock', 'crate'] as const;
type PropName = (typeof NAMES)[number];

interface Prop {
  name: PropName;
  /** Width on the battlefield at zoom 1. */
  width: number;
  /** How far the picture's bottom edge sits below the middle of the tile. */
  drop: number;
}

const BASE = `${import.meta.env.BASE_URL}assets/props/`;
const images = new Map<PropName, HTMLImageElement>();
const shaded = new Map<PropName, HTMLCanvasElement>();
let started = false;

export function loadProps() {
  if (started || typeof Image === 'undefined') return;
  started = true;
  for (const name of NAMES) {
    const img = new Image();
    img.onload = () => {
      images.set(name, img);
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = '#06090a';
      g.fillRect(0, 0, c.width, c.height);
      shaded.set(name, c);
    };
    img.src = `${BASE}${name}.png`;
  }
}

export function propImage(name: PropName): HTMLImageElement | null;
export function propImage(name: PropName, dark: true): HTMLCanvasElement | null;
export function propImage(name: PropName, dark = false) {
  return (dark ? shaded.get(name) : images.get(name)) ?? null;
}

/** Which picture stands for an object. Trees vary by place, and always the same way in the same place. */
export function propFor(kind: ObjKind, x: number, y: number): Prop | null {
  const roll = ((x * 73856093) ^ (y * 19349663)) >>> 0;
  switch (kind) {
    case 'tree': {
      const size = 0.88 + ((roll >> 4) % 8) * 0.04;
      return roll % 3 === 0 ? { name: 'pine2', width: 46 * size, drop: 5 } : { name: 'pine', width: 60 * size, drop: 6 };
    }
    case 'bush': return { name: 'bush', width: 42, drop: 10 };
    case 'rock': return { name: 'rock', width: 52, drop: 13 };
    case 'crate': return { name: 'crate', width: 46, drop: 13 };
    default: return null;
  }
}
