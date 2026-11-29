import { FULL, GameMap } from './map';
import { DIRS, eyeOf, Point, ROOF_H, Unit } from './types';

export const SIGHT = 16;
/** Half-angle of the vision cone in degrees. */
export const CONE = 110;

export interface LineTile extends Point {
  /** Set when the line slips exactly between two diagonal neighbours. */
  corner?: [Point, Point];
}

/** Every tile a straight line between two tile centres passes through (start excluded, end included). */
export function lineTiles(x0: number, y0: number, x1: number, y1: number): LineTile[] {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x1 > x0 ? 1 : -1;
  const sy = y1 > y0 ? 1 : -1;
  const out: LineTile[] = [];
  let x = x0;
  let y = y0;
  let ix = 0;
  let iy = 0;
  while (ix < dx || iy < dy) {
    const d = (1 + 2 * ix) * dy - (1 + 2 * iy) * dx;
    if (d === 0) {
      const corner: [Point, Point] = [
        { x: x + sx, y },
        { x, y: y + sy },
      ];
      x += sx;
      y += sy;
      ix++;
      iy++;
      out.push({ x, y, corner });
    } else if (d < 0) {
      x += sx;
      ix++;
      out.push({ x, y });
    } else {
      y += sy;
      iy++;
      out.push({ x, y });
    }
  }
  return out;
}

/**
 * Is a ray from height h0 at (x0,y0) to height h1 at (x1,y1) stopped by terrain?
 * The end tile itself never blocks, so walls can be seen and shot at.
 */
export function rayBlocked(map: GameMap, x0: number, y0: number, h0: number, x1: number, y1: number, h1: number): boolean {
  const total = Math.hypot(x1 - x0, y1 - y0);
  if (total === 0) return false;
  // a ray between roof level and ground level is stopped if it would pass through a roof on the way
  if ((h0 - ROOF_H) * (h1 - ROOF_H) < 0) {
    const k = (ROOF_H - h0) / (h1 - h0);
    if (map.roofAt(Math.round(x0 + (x1 - x0) * k), Math.round(y0 + (y1 - y0) * k))) return true;
  }
  for (const t of lineTiles(x0, y0, x1, y1)) {
    const rh = h0 + (h1 - h0) * (Math.hypot(t.x - x0, t.y - y0) / total);
    if (t.corner && map.height(t.corner[0].x, t.corner[0].y) >= rh && map.height(t.corner[1].x, t.corner[1].y) >= rh) return true;
    if (t.x === x1 && t.y === y1) break;
    if (map.height(t.x, t.y) >= rh) return true;
  }
  return false;
}

export function inCone(facing: number, dx: number, dy: number): boolean {
  const f = DIRS[facing];
  const dot = (f.x * dx + f.y * dy) / (Math.hypot(f.x, f.y) * Math.hypot(dx, dy));
  return dot >= Math.cos((CONE * Math.PI) / 180);
}

/** Bushes on the line between two tiles, counting the target tile but not the viewer's. */
export function foliageBetween(map: GameMap, x0: number, y0: number, x1: number, y1: number): number {
  let n = 0;
  for (const t of lineTiles(x0, y0, x1, y1)) if (map.obj(t.x, t.y)?.kind === 'bush') n++;
  return n;
}

export function canSee(map: GameMap, v: Unit, t: Unit, sight = SIGHT): boolean {
  const dx = t.x - v.x;
  const dy = t.y - v.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= 1.5 && v.level === t.level) return true; // you notice someone at arm's length whichever way you face
  let range = sight - (t.stance === 'prone' ? 3 : t.stance === 'crouch' ? 1 : 0);
  if (dist > range) return false;
  if (!inCone(v.facing, dx, dy)) return false;
  range -= 4 * foliageBetween(map, v.x, v.y, t.x, t.y);
  if (dist > range) return false;
  return !rayBlocked(map, v.x, v.y, eyeOf(v), t.x, t.y, eyeOf(t));
}

/** Marks every tile the unit can currently see into `out`. */
export function markVisibleTiles(map: GameMap, v: Unit, out: Uint8Array, sight = SIGHT) {
  const r = sight;
  for (let y = Math.max(0, v.y - r); y <= Math.min(map.h - 1, v.y + r); y++) {
    for (let x = Math.max(0, v.x - r); x <= Math.min(map.w - 1, v.x + r); x++) {
      const i = map.idx(x, y);
      if (out[i]) continue;
      const dx = x - v.x;
      const dy = y - v.y;
      const dist = Math.hypot(dx, dy);
      if (dist > r) continue;
      if (dist > 1.5 && !inCone(v.facing, dx, dy)) continue;
      if (!rayBlocked(map, v.x, v.y, eyeOf(v), x, y, 3)) out[i] = 1;
    }
  }
}

export { FULL };
