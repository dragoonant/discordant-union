import type { Scenario } from './game';
import { ITEMS, WEAPONS } from './items';
import { GameMap, ObjKind } from './map';
import { RNG } from './rng';
import { AIState, Item, Point, Side, Stance, Stats, Unit } from './types';

export { WEAPONS };

/** Everything needed to put one soldier on the map. Mercs and enemies share it. */
export interface UnitSpec {
  name: string;
  kind: string;
  side: Side;
  color: string;
  hp: number;
  stats: Stats;
  weapon: string;
  /** [item id, quantity] pairs. */
  pack?: [string, number][];
  vest?: string;
  helmet?: string;
  traits?: string[];
  likes?: string[];
  dislikes?: string[];
  vip?: boolean;
  at?: [number, number];
  level?: number;
  facing?: number;
  stance?: Stance;
  ai?: Partial<AIState>;
}

export function makeUnit(id: number, s: UnitSpec): Unit {
  const w = ITEMS[s.weapon].weapon!;
  const worn = (item?: string): Item | null => (item ? { id: item, qty: 100 } : null);
  return {
    id,
    name: s.name,
    kind: s.kind,
    side: s.side,
    color: s.color,
    x: s.at?.[0] ?? 0,
    y: s.at?.[1] ?? 0,
    level: s.level ?? 0,
    facing: s.facing ?? 0,
    stance: s.stance ?? 'stand',
    hp: s.hp,
    maxHp: s.hp,
    ap: 0,
    stats: s.stats,
    weapon: w,
    ammo: w.magSize,
    pack: (s.pack ?? []).map(([i, qty]) => ({ id: i, qty })),
    vest: worn(s.vest),
    helmet: worn(s.helmet),
    traits: s.traits ?? [],
    likes: s.likes ?? [],
    dislikes: s.dislikes ?? [],
    morale: 60,
    bleed: 0,
    legWounds: 0,
    kills: 0,
    alive: true,
    ...(s.vip ? { vip: true } : {}),
    ai: s.side === 'enemy' ? { role: 'hunter', mode: 'idle', routeIdx: 0, patrolTurn: 0, ...s.ai } : undefined,
  };
}

const st = (agility: number, dexterity: number, marksmanship: number, level: number): Stats => ({ agility, dexterity, marksmanship, medical: 0, level });

function building(m: GameMap, x0: number, y0: number, x1: number, y1: number, doors: Point[], windows: Point[]) {
  const is = (list: Point[], x: number, y: number) => list.some((p) => p.x === x && p.y === y);
  m.addRoof(x0, y0, x1, y1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      m.ground[m.idx(x, y)] = 'floor';
      const edge = x === x0 || x === x1 || y === y0 || y === y1;
      if (!edge || is(doors, x, y)) m.put(x, y, null);
      else m.put(x, y, is(windows, x, y) ? 'window' : 'wall');
    }
  }
}

const RED = '#b8443c';
const guard = (at: [number, number], facing: number, extra: Partial<UnitSpec> = {}): UnitSpec => ({
  name: 'Guard', kind: 'Guard', side: 'enemy', color: RED, at, facing, hp: 40, stats: st(58, 50, 40, 1), weapon: 'pistol', pack: [['a9mm', 18]], ...extra,
});
const regular = (at: [number, number], facing: number, extra: Partial<UnitSpec> = {}): UnitSpec => ({
  name: 'Regular', kind: 'Regular', side: 'enemy', color: RED, at, facing, hp: 50, stats: st(62, 55, 48, 2), weapon: 'smg', pack: [['a9mm', 45]], ...extra,
});

export const START_TILES: [number, number][] = [[3, 22], [5, 23], [2, 24], [5, 21]];

/** Up to four mercs at the treeline, eight men guarding a supply depot across the road. */
export function createDepotScenario(squad: UnitSpec[]): Scenario {
  const W = 36;
  const H = 26;
  const m = new GameMap(W, H, 'grass');
  const rng = new RNG(11);
  const P = (x: number, y: number): Point => ({ x, y });

  for (let y = 1; y <= 11; y++) for (let x = 16; x <= 33; x++) m.ground[m.idx(x, y)] = 'dirt';
  for (let x = 0; x < W; x++) for (const y of [12, 13]) m.ground[m.idx(x, y)] = 'road';

  const specs: UnitSpec[] = [
    ...squad.slice(0, START_TILES.length).map((s, i): UnitSpec => ({ ...s, side: 'player', at: START_TILES[i], facing: 1 })),
    guard([24, 10], 4, { stance: 'crouch', ai: { role: 'guard' } }),
    regular([29, 10], 4, { stance: 'crouch', ai: { role: 'guard' } }),
    guard([27, 6], 4),
    { name: 'Sergeant', kind: 'Sergeant', side: 'enemy', color: '#8f2f5a', at: [25, 5], facing: 5, hp: 60, stats: st(66, 62, 58, 3), weapon: 'carbine', pack: [['a556', 40], ['grenade', 1], ['medkit', 4]], vest: 'flak', helmet: 'helmet' },
    guard([8, 6], 2),
    regular([23, 12], 6, { ai: { role: 'patrol', route: [P(13, 12), P(31, 13)] } }),
    guard([18, 9], 6, { ai: { role: 'patrol', route: [P(13, 5), P(18, 2), P(18, 9)] } }),
    { name: 'Marksman', kind: 'Marksman', side: 'enemy', color: '#8f2f5a', at: [20, 10], facing: 5, stance: 'crouch', hp: 45, stats: st(60, 60, 60, 2), weapon: 'rifle', pack: [['a762', 12]], ai: { role: 'guard' } },
  ];

  // scatter the treeline and scrub, away from the yard, the road and the buildings
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const yard = x >= 15 && x <= 34 && y <= 11;
      const shack = x >= 4 && x <= 11 && y >= 3 && y <= 9;
      const start = x <= 7 && y >= 19;
      const r = rng.next();
      if (yard || shack || start || y === 12 || y === 13) continue;
      if (r < 0.055) m.put(x, y, 'tree');
      else if (r < 0.13) m.put(x, y, 'bush');
      else if (r < 0.2) m.ground[m.idx(x, y)] = 'dirt';
    }
  }

  building(m, 22, 3, 31, 9, [P(26, 9), P(22, 6)], [P(24, 9), P(29, 9), P(31, 6), P(27, 3)]);
  building(m, 5, 4, 10, 8, [P(10, 6)], [P(7, 8), P(5, 6)]);

  const place = (kind: ObjKind, list: [number, number][]) => list.forEach(([x, y]) => m.put(x, y, kind));
  place('sandbag', [[23, 11], [24, 11], [25, 11], [28, 11], [29, 11], [30, 11], [19, 11], [20, 11], [17, 7], [17, 8]]);
  place('crate', [[19, 4], [20, 4], [19, 5], [25, 4], [29, 7], [14, 10], [33, 8], [12, 16], [13, 16]]);
  place('fence', [[12, 2], [13, 2], [14, 2], [15, 2]]);
  place('rock', [[9, 17], [20, 17], [21, 17], [27, 18], [15, 21], [31, 16], [8, 19]]);
  place('bush', [[6, 20], [8, 21], [16, 15], [24, 15]]);

  const units = specs.map((s, i) => makeUnit(i, s));
  for (const u of units) m.put(u.x, u.y, null);
  return { name: 'Depot Raid', map: m, units };
}
