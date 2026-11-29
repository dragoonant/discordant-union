import { Game } from '../src/sim/game';
import { GameMap, ObjKind } from '../src/sim/map';
import { Rand } from '../src/sim/rng';
import { makeUnit } from '../src/sim/scenario';
import { Stance, Unit } from '../src/sim/types';

/** Rows of text into a map. '.' open, '#' wall, 's' sandbag, 'b' bush, 'c' crate. */
export function mapFrom(rows: string[]): GameMap {
  const m = new GameMap(rows[0].length, rows.length);
  const kinds: Record<string, ObjKind> = { '#': 'wall', s: 'sandbag', b: 'bush', c: 'crate', T: 'tree' };
  rows.forEach((row, y) => [...row].forEach((ch, x) => kinds[ch] && m.put(x, y, kinds[ch])));
  return m;
}

export function soldier(
  id: number,
  side: 'player' | 'enemy',
  x: number,
  y: number,
  o: { facing?: number; stance?: Stance; weapon?: string; traits?: string[]; likes?: string[]; medical?: number; vest?: string; marks?: number; agility?: number; level?: number; hp?: number } = {},
): Unit {
  return makeUnit(id, {
    name: side + id,
    kind: 'Test',
    side,
    color: '#fff',
    at: [x, y],
    facing: o.facing ?? 2,
    stance: o.stance,
    hp: o.hp ?? 60,
    stats: { agility: o.agility ?? 70, dexterity: 70, marksmanship: o.marks ?? 70, medical: o.medical ?? 40, level: o.level ?? 2 },
    weapon: o.weapon ?? 'carbine',
    pack: [['a556', 60], ['grenade', 1], ['medkit', 4]],
    vest: o.vest,
    traits: o.traits,
    likes: o.likes,
  });
}

export function game(rows: string[], units: Unit[], rng: Rand | number = 1) {
  return new Game({ name: 'test', map: mapFrom(rows), units }, rng);
}

/** A generator that returns the given values in order, then repeats the last. */
export const fixed = (...vals: number[]): Rand => {
  let i = 0;
  return { next: () => vals[Math.min(i++, vals.length - 1)] };
};

export const tick = () => new Promise<void>((r) => setTimeout(r, 0));
