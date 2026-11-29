import type { Game } from './game';
import { GameMap } from './map';
import { DIRS, Stance, Step, Unit } from './types';

const MOVE: Record<Stance, [number, number]> = { stand: [2, 3], crouch: [3, 4], prone: [4, 6] };
export const CLIMB_UP = 8;
export const CLIMB_DOWN = 6;
export const UNREACHABLE = 32767;

/** AP for one step. A change of level is a climb onto, or down from, a roof. */
export function stepCost(map: GameMap, stance: Stance, fx: number, fy: number, tx: number, ty: number, fl = 0, tl = 0): number {
  if (fl !== tl) return tl > fl ? CLIMB_UP : CLIMB_DOWN;
  const diag = fx !== tx && fy !== ty;
  let c = MOVE[stance][diag ? 1 : 0];
  if (!tl && map.obj(tx, ty)?.kind === 'bush') c += 1;
  return c;
}

/** Costs are indexed by tile, plus tiles-per-level for rooftops. */
export interface Reach {
  cost: Int16Array;
  prev: Int32Array;
  /** Tiles per level. */
  n: number;
}

/**
 * AP cost to everywhere the unit could get to for at most maxCost.
 * knownOnly: only units this side can see count as obstacles (so paths never leak hidden enemies).
 * climb: whether going up and down between ground and rooftops is allowed.
 */
export function computeReach(g: Game, u: Unit, maxCost: number, knownOnly = false, climb = true): Reach {
  const map = g.map;
  const n = map.w * map.h;
  const cost = new Int16Array(n * 2).fill(UNREACHABLE);
  const prev = new Int32Array(n * 2).fill(-1);
  const occ = new Uint8Array(n * 2);
  for (const o of g.units) {
    if (!o.alive || o === u) continue;
    if (knownOnly && o.side !== u.side && !g.seen[u.side].has(o.id)) continue;
    occ[map.idx(o.x, o.y) + o.level * n] = 1;
  }
  const open = (x: number, y: number, level: number) => (level ? map.roofAt(x, y) > 0 : !map.blocksMove(x, y));
  const buckets: number[][] = [];
  const start = map.idx(u.x, u.y) + u.level * n;
  cost[start] = 0;
  buckets[0] = [start];
  const relax = (from: number, to: number, nc: number) => {
    if (occ[to] || nc > maxCost || nc >= cost[to]) return;
    cost[to] = nc;
    prev[to] = from;
    (buckets[nc] ||= []).push(to);
  };
  for (let c = 0; c <= maxCost; c++) {
    const b = buckets[c];
    if (!b) continue;
    for (let k = 0; k < b.length; k++) {
      const node = b[k];
      if (cost[node] !== c) continue;
      const level = node >= n ? 1 : 0;
      const i = node - level * n;
      const x = i % map.w;
      const y = (i - x) / map.w;
      for (const d of DIRS) {
        const nx = x + d.x;
        const ny = y + d.y;
        if (!map.inBounds(nx, ny)) continue;
        const j = map.idx(nx, ny);
        const diag = d.x !== 0 && d.y !== 0;
        if (open(nx, ny, level)) {
          // no squeezing diagonally past the corner of an obstacle, or off the corner of a roof
          if (!diag || (open(x + d.x, y, level) && open(x, y + d.y, level))) relax(node, j + level * n, c + stepCost(map, u.stance, x, y, nx, ny, level, level));
        }
        if (!climb || diag) continue;
        // up from open ground beside a building, or down onto it
        if (!level && !map.roof[i] && map.roof[j]) relax(node, j + n, c + CLIMB_UP);
        if (level && !map.roof[j] && !map.blocksMove(nx, ny)) relax(node, j, c + CLIMB_DOWN);
      }
    }
  }
  return { cost, prev, n };
}

export function pathFromReach(map: GameMap, reach: Reach, tx: number, ty: number, level = 0): Step[] | null {
  let node = map.idx(tx, ty) + level * reach.n;
  if (reach.cost[node] === UNREACHABLE) return null;
  const path: Step[] = [];
  while (reach.prev[node] !== -1) {
    const l = node >= reach.n ? 1 : 0;
    const i = node - l * reach.n;
    path.push({ x: i % map.w, y: Math.floor(i / map.w), level: l });
    node = reach.prev[node];
  }
  return path.reverse();
}

export function findPath(g: Game, u: Unit, tx: number, ty: number, knownOnly = false, level = 0, climb = true): { path: Step[]; cost: number } | null {
  if (!g.map.inBounds(tx, ty) || (level ? !g.map.roofAt(tx, ty) : g.map.blocksMove(tx, ty))) return null;
  const reach = computeReach(g, u, 600, knownOnly, climb);
  const path = pathFromReach(g.map, reach, tx, ty, level);
  if (!path || !path.length) return null;
  return { path, cost: reach.cost[g.map.idx(tx, ty) + level * reach.n] };
}
