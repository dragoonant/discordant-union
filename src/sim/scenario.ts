import type { Scenario } from './game';
import { GameMap, ObjKind } from './map';
import { RNG } from './rng';
import { AIState, Point, Stance, Stats, Unit, Weapon } from './types';

export const WEAPONS = {
  pistol: { id: 'pistol', name: '9mm Pistol', damage: 16, range: 9, apSingle: 5, magSize: 12, apReload: 4, accuracy: 0, loud: 13 },
  smg: { id: 'smg', name: 'Compact SMG', damage: 17, range: 11, apSingle: 5, apBurst: 7, burst: 3, magSize: 30, apReload: 5, accuracy: -2, loud: 15 },
  carbine: { id: 'carbine', name: 'Carbine', damage: 24, range: 16, apSingle: 6, apBurst: 9, burst: 3, magSize: 30, apReload: 5, accuracy: 5, loud: 18 },
  rifle: { id: 'rifle', name: 'Scoped Rifle', damage: 34, range: 24, apSingle: 8, magSize: 5, apReload: 6, accuracy: 14, loud: 20 },
  shotgun: { id: 'shotgun', name: 'Pump Shotgun', damage: 36, range: 7, apSingle: 6, magSize: 6, apReload: 6, accuracy: 8, loud: 18 },
} satisfies Record<string, Weapon>;

interface Spec {
  name: string;
  kind: string;
  side: 'player' | 'enemy';
  color: string;
  at: [number, number];
  facing: number;
  stance?: Stance;
  hp: number;
  stats: Stats;
  weapon: Weapon;
  mags: number;
  grenades?: number;
  armor?: number;
  ai?: Partial<AIState>;
}

export function makeUnit(id: number, s: Spec): Unit {
  return {
    id,
    name: s.name,
    kind: s.kind,
    side: s.side,
    color: s.color,
    x: s.at[0],
    y: s.at[1],
    facing: s.facing,
    stance: s.stance ?? 'stand',
    hp: s.hp,
    maxHp: s.hp,
    ap: 0,
    stats: s.stats,
    weapon: s.weapon,
    ammo: s.weapon.magSize,
    mags: s.mags,
    grenades: s.grenades ?? 0,
    legWounds: 0,
    armor: s.armor ?? 0,
    alive: true,
    ai: s.side === 'enemy' ? { role: 'hunter', mode: 'idle', routeIdx: 0, patrolTurn: 0, ...s.ai } : undefined,
  };
}

const st = (agility: number, dexterity: number, marksmanship: number, level: number): Stats => ({ agility, dexterity, marksmanship, level });

function building(m: GameMap, x0: number, y0: number, x1: number, y1: number, doors: Point[], windows: Point[]) {
  const is = (list: Point[], x: number, y: number) => list.some((p) => p.x === x && p.y === y);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      m.ground[m.idx(x, y)] = 'floor';
      const edge = x === x0 || x === x1 || y === y0 || y === y1;
      if (!edge || is(doors, x, y)) m.put(x, y, null);
      else m.put(x, y, is(windows, x, y) ? 'window' : 'wall');
    }
  }
}

/** Four mercs at the treeline, eight men guarding a supply depot across the road. */
export function createDepotScenario(): Scenario {
  const W = 36;
  const H = 26;
  const m = new GameMap(W, H, 'grass');
  const rng = new RNG(11);
  const P = (x: number, y: number): Point => ({ x, y });

  for (let y = 1; y <= 11; y++) for (let x = 16; x <= 33; x++) m.ground[m.idx(x, y)] = 'dirt';
  for (let x = 0; x < W; x++) for (const y of [12, 13]) m.ground[m.idx(x, y)] = 'road';

  const specs: Spec[] = [
    { name: 'Vega', kind: 'Marksman', side: 'player', color: '#4f8fe6', at: [3, 22], facing: 1, hp: 70, stats: st(78, 80, 90, 4), weapon: WEAPONS.rifle, mags: 5, armor: 0.35 },
    { name: 'Brick', kind: 'Breacher', side: 'player', color: '#e0913f', at: [5, 23], facing: 1, hp: 95, stats: st(60, 60, 70, 3), weapon: WEAPONS.shotgun, mags: 4, armor: 0.35, grenades: 2 },
    { name: 'Okafor', kind: 'Medic', side: 'player', color: '#46b98f', at: [2, 24], facing: 1, hp: 75, stats: st(70, 85, 68, 3), weapon: WEAPONS.carbine, mags: 3, armor: 0.35, grenades: 1 },
    { name: 'Wren', kind: 'Scout', side: 'player', color: '#c078e0', at: [5, 21], facing: 1, hp: 65, stats: st(92, 78, 74, 3), weapon: WEAPONS.smg, mags: 4, armor: 0.35, grenades: 1 },
    { name: 'Guard', kind: 'Guard', side: 'enemy', color: '#b8443c', at: [24, 10], facing: 4, stance: 'crouch', hp: 40, stats: st(58, 50, 40, 1), weapon: WEAPONS.pistol, mags: 2, ai: { role: 'guard' } },
    { name: 'Regular', kind: 'Regular', side: 'enemy', color: '#b8443c', at: [29, 10], facing: 4, stance: 'crouch', hp: 50, stats: st(62, 55, 48, 2), weapon: WEAPONS.smg, mags: 2, ai: { role: 'guard' } },
    { name: 'Guard', kind: 'Guard', side: 'enemy', color: '#b8443c', at: [27, 6], facing: 4, hp: 40, stats: st(58, 50, 40, 1), weapon: WEAPONS.pistol, mags: 2 },
    { name: 'Sergeant', kind: 'Sergeant', side: 'enemy', color: '#8f2f5a', at: [25, 5], facing: 5, hp: 60, stats: st(66, 62, 58, 3), weapon: WEAPONS.carbine, mags: 2 },
    { name: 'Guard', kind: 'Guard', side: 'enemy', color: '#b8443c', at: [8, 6], facing: 2, hp: 40, stats: st(58, 50, 40, 1), weapon: WEAPONS.pistol, mags: 2 },
    { name: 'Regular', kind: 'Regular', side: 'enemy', color: '#b8443c', at: [23, 12], facing: 6, hp: 50, stats: st(62, 55, 48, 2), weapon: WEAPONS.smg, mags: 2, ai: { role: 'patrol', route: [P(13, 12), P(31, 13)] } },
    { name: 'Guard', kind: 'Guard', side: 'enemy', color: '#b8443c', at: [18, 9], facing: 6, hp: 40, stats: st(58, 50, 40, 1), weapon: WEAPONS.pistol, mags: 2, ai: { role: 'patrol', route: [P(13, 5), P(18, 2), P(18, 9)] } },
    { name: 'Marksman', kind: 'Marksman', side: 'enemy', color: '#8f2f5a', at: [20, 10], facing: 5, stance: 'crouch', hp: 45, stats: st(60, 60, 60, 2), weapon: WEAPONS.rifle, mags: 3, ai: { role: 'guard' } },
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
