import { describe, expect, it } from 'vitest';
import { DEFAULT_SQUAD, MERCS } from '../src/data/mercs';
import { Game } from '../src/sim/game';
import { computeReach, UNREACHABLE } from '../src/sim/path';
import { makeUnit } from '../src/sim/scenario';
import { Edge, enemyForce, generateBattle, SectorKind } from '../src/sim/sectorgen';

const KINDS: SectorKind[] = ['forest', 'farm', 'town', 'mine', 'depot', 'checkpoint', 'fort', 'camp'];
const build = (kind: SectorKind, seed: number, entry: Edge, defend = false) =>
  generateBattle({
    name: 'x', kind, seed, entry, defend, enemies: enemyForce(8, 2, seed),
    squad: DEFAULT_SQUAD.map((id, i) => makeUnit(i, MERCS.find((m) => m.id === id)!.spec)),
  });

describe.each(KINDS)('%s battlefield', (kind) => {
  it('is five times the size of a set piece and the same every visit', () => {
    const a = build(kind, 5, 'W').map;
    expect(a.w * a.h).toBeGreaterThanOrEqual(36 * 26 * 4);
    expect(build(kind, 5, 'W').map.objs).toEqual(a.objs);
  });

  it('lets the squad walk to every enemy, from any edge, attacking or defending', () => {
    for (let seed = 1; seed <= 6; seed++)
      for (const entry of ['W', 'E', 'N', 'S'] as const)
        for (const defend of [false, true]) {
          const g = new Game(build(kind, seed, entry, defend), seed);
          // only the ground matters here: a comrade standing in someone's only gap will move off it
          const walker = g.alive('player')[0];
          const all = g.units;
          g.units = [walker];
          const reach = computeReach(g, walker, 600);
          g.units = all;
          for (const e of g.alive('enemy')) {
            const near = [[0, 1], [1, 0], [0, -1], [-1, 0]].some(([dx, dy]) => g.map.inBounds(e.x + dx, e.y + dy) && reach.cost[g.map.idx(e.x + dx, e.y + dy) + e.level * reach.n] !== UNREACHABLE);
            const onRoof = e.level === 1 && g.map.roofAt(e.x, e.y) > 0;
            expect(near || onRoof, `${entry} seed ${seed} defend ${defend}: ${e.kind} at ${e.x},${e.y}`).toBe(true);
          }
        }
  });
});
