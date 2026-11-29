import type { Game } from './game';
import { GameMap } from './map';
import { DIRS, Point, Stance, Unit } from './types';

const MOVE: Record<Stance, [number, number]> = { stand: [2, 3], crouch: [3, 4], prone: [4, 6] };
export const UNREACHABLE = 32767;

export function stepCost(map: GameMap, stance: Stance, fx: number, fy: number, tx: number, ty: number): number {
  const diag = fx !== tx && fy !== ty;
  let c = MOVE[stance][diag ? 1 : 0];
  if (map.obj(tx, ty)?.kind === 'bush') c += 1;
  return c;
}

export interface Reach {
  cost: Int16Array;
  prev: Int32Array;
}

/**
 * AP cost to every tile the unit could walk to for at most maxCost.
 * knownOnly: only units this side can see count as obstacles (so paths never leak hidden enemies).
 */
export function computeReach(g: Game, u: Unit, maxCost: number, knownOnly = false): Reach {
  const map = g.map;
  const n = map.w * map.h;
  const cost = new Int16Array(n).fill(UNREACHABLE);
  const prev = new Int32Array(n).fill(-1);
  const occ = new Uint8Array(n);
  for (const o of g.units) {
    if (!o.alive || o === u) continue;
    if (knownOnly && o.side !== u.side && !g.seen[u.side].has(o.id)) continue;
    occ[map.idx(o.x, o.y)] = 1;
  }
  const buckets: number[][] = [];
  const start = map.idx(u.x, u.y);
  cost[start] = 0;
  buckets[0] = [start];
  for (let c = 0; c <= maxCost; c++) {
    const b = buckets[c];
    if (!b) continue;
    for (let k = 0; k < b.length; k++) {
      const i = b[k];
      if (cost[i] !== c) continue;
      const x = i % map.w;
      const y = (i - x) / map.w;
      for (const d of DIRS) {
        const nx = x + d.x;
        const ny = y + d.y;
        if (map.blocksMove(nx, ny)) continue;
        // no squeezing diagonally past the corner of an obstacle
        if (d.x !== 0 && d.y !== 0 && (map.blocksMove(x + d.x, y) || map.blocksMove(x, y + d.y))) continue;
        const j = map.idx(nx, ny);
        if (occ[j]) continue;
        const nc = c + stepCost(map, u.stance, x, y, nx, ny);
        if (nc > maxCost || nc >= cost[j]) continue;
        cost[j] = nc;
        prev[j] = i;
        (buckets[nc] ||= []).push(j);
      }
    }
  }
  return { cost, prev };
}

export function pathFromReach(map: GameMap, reach: Reach, tx: number, ty: number): Point[] | null {
  let i = map.idx(tx, ty);
  if (reach.cost[i] === UNREACHABLE) return null;
  const path: Point[] = [];
  while (reach.prev[i] !== -1) {
    path.push({ x: i % map.w, y: Math.floor(i / map.w) });
    i = reach.prev[i];
  }
  return path.reverse();
}

export function findPath(g: Game, u: Unit, tx: number, ty: number, knownOnly = false): { path: Point[]; cost: number } | null {
  if (!g.map.inBounds(tx, ty) || g.map.blocksMove(tx, ty)) return null;
  const reach = computeReach(g, u, 600, knownOnly);
  const path = pathFromReach(g.map, reach, tx, ty);
  if (!path || !path.length) return null;
  return { path, cost: reach.cost[g.map.idx(tx, ty)] };
}
