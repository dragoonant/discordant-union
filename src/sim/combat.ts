import type { Game } from './game';
import { lineTiles, rayBlocked } from './los';
import { FULL, GameMap, HALF, OBJ } from './map';
import { has, moraleMod } from './traits';
import { BodyPart, eyeOf, Point, Stance, Unit } from './types';

export interface ShotOpts {
  /** Extra AP spent steadying the shot, 0-4. */
  aim: number;
  part: BodyPart;
  burst: boolean;
}

export interface HitCalc {
  chance: number;
  mods: { label: string; value: number }[];
  /** No clear line of fire at all. */
  blocked: boolean;
  ap: number;
  /** Percent chance that the target's cover stops a bullet that was otherwise on target. */
  coverStop: number;
  /** What that cover is, for the tooltip. */
  coverLabel: string;
  /** The tile of that cover. */
  coverAt: Point | null;
  /** Chance the shot actually wounds: `chance` less what the cover stops. */
  net: number;
}

/**
 * How much of each body part low cover screens, by the target's stance. A standing
 * soldier's head is clear of it; a crouched one shows little else.
 */
export const COVER_SCREEN: Record<Stance, Record<BodyPart, number>> = {
  stand: { head: 0, torso: 0.5, legs: 1 },
  crouch: { head: 0.5, torso: 1, legs: 1 },
  prone: { head: 1, torso: 1, legs: 1 },
};

export const MAX_AIM = 4;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function shotCost(u: Unit, o: ShotOpts): number {
  const w = u.weapon;
  return (o.burst && w.apBurst ? w.apBurst : w.apSingle) + o.aim;
}

export function lineOfFire(map: GameMap, s: Unit, t: Unit): boolean {
  return !rayBlocked(map, s.x, s.y, eyeOf(s), t.x, t.y, eyeOf(t));
}

/** What stands between a shooter and a target, ignoring cover the shooter is leaning on. */
export function coverBetween(map: GameMap, sx: number, sy: number, tx: number, ty: number) {
  let cover: Point | null = null;
  let obstruction = 0;
  let foliage = 0;
  for (const p of lineTiles(sx, sy, tx, ty)) {
    const o = map.obj(p.x, p.y);
    if (!o) continue;
    if (o.kind === 'bush') {
      foliage++;
      continue;
    }
    if (p.x === tx && p.y === ty) continue;
    if (map.height(p.x, p.y) !== HALF) continue;
    if (Math.max(Math.abs(p.x - sx), Math.abs(p.y - sy)) <= 1) continue;
    if (Math.max(Math.abs(p.x - tx), Math.abs(p.y - ty)) <= 1) cover = { x: p.x, y: p.y };
    else obstruction++;
  }
  return { cover, obstruction, foliage };
}

/**
 * Chance to hit with every modifier itemised. The same numbers drive the tooltip
 * and the dice, so what the player is shown is exactly what is rolled.
 */
export function hitChance(g: Game, s: Unit, t: Unit, o: ShotOpts, burstIndex = 0): HitCalc {
  const w = s.weapon;
  const mods: { label: string; value: number }[] = [];
  const add = (label: string, value: number) => {
    value = Math.round(value);
    if (value !== 0) mods.push({ label, value });
  };
  const dist = Math.hypot(t.x - s.x, t.y - s.y);

  add('Marksmanship', s.stats.marksmanship * 0.7 + s.stats.dexterity * 0.1 + s.stats.level * 2 + 10);
  add(w.name, w.accuracy);
  add('Range', -(30 * Math.min(dist, w.range)) / w.range);
  if (dist > w.range) add('Beyond effective range', -6 * (dist - w.range));
  if (dist <= 2) add('Point blank', 15);
  add(`Aim ×${o.aim}`, (has(s, 'deadeye') ? 8 : 6) * (has(s, 'shaky') ? Math.min(o.aim, 2) : o.aim));
  if (s.stance === 'crouch') add('Crouched', 5);
  if (s.stance === 'prone') add('Prone', 10);
  if (t.stance === 'crouch') add('Target crouched', -8);
  if (t.stance === 'prone') add('Target prone', dist <= 3 ? -5 : -18);
  const c = coverBetween(g.map, s.x, s.y, t.x, t.y);
  if (s.level > t.level) add('High ground', 8);
  if (s.level < t.level) add('Target above', -12);
  // things on the ground are no cover from, or against, someone on a roof
  const covered = c.cover && s.level === t.level && !s.level ? c.cover : null;
  // a half-hidden target is harder to draw a bead on; the cover itself is a separate roll
  if (covered) add('Target behind cover', t.stance === 'stand' ? -10 : -15);
  if (s.level === t.level && !s.level) add('Obstructed shot', -10 * Math.min(c.obstruction, 2));
  add('Foliage', -6 * Math.min(c.foliage, 3));
  if (o.part === 'head') add('Head shot', -25);
  if (o.part === 'legs') add('Leg shot', -10);
  if (!has(s, 'steady')) add('Wounded', -20 * (1 - s.hp / s.maxHp));
  if (o.burst && w.burst) add('Burst recoil', (-5 - 8 * burstIndex) * (has(s, 'autoweapons') ? 0.5 : 1));
  add('Morale', moraleMod(s).hit);
  if (g.night && dist > 6 && g.sightOf(s) < 12) add('Darkness', -10);
  if (has(s, 'loner') && g.units.some((m) => m.alive && m !== s && m.side === s.side && Math.max(Math.abs(m.x - s.x), Math.abs(m.y - s.y)) <= 1)) add('Loner, crowded', -5);

  const blocked = !lineOfFire(g.map, s, t);
  const sum = mods.reduce((a, m) => a + m.value, 0);
  const chance = blocked ? 0 : clamp(sum, 2, 98);
  const kind = covered && g.map.obj(covered.x, covered.y)?.kind;
  const coverStop = kind ? Math.round(OBJ[kind].stop * COVER_SCREEN[t.stance][o.part] * 100) : 0;
  return {
    chance,
    mods,
    blocked,
    ap: shotCost(s, o),
    coverStop,
    coverLabel: kind ? OBJ[kind].label : '',
    coverAt: coverStop ? covered : null,
    net: Math.round((chance * (100 - coverStop)) / 100),
  };
}

export const PART_MULT: Record<BodyPart, number> = { head: 2, torso: 1, legs: 0.7 };
export { FULL };
