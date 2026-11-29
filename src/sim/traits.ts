import { Unit } from './types';

export interface Trait {
  name: string;
  desc: string;
  /** A flaw rather than a talent. */
  bad?: boolean;
}

export const TRAITS: Record<string, Trait> = {
  deadeye: { name: 'Deadeye', desc: 'Each level of aim is worth +8 instead of +6.' },
  tough: { name: 'Tough', desc: 'Takes 15% less damage from everything.' },
  surgeon: { name: 'Field Surgeon', desc: 'First aid costs 4 AP instead of 6 and uses half the supplies.' },
  alert: { name: 'Alert', desc: 'Much more likely to win an interrupt.' },
  autoweapons: { name: 'Auto Weapons', desc: 'Burst recoil is halved.' },
  grenadier: { name: 'Grenadier', desc: 'Throws 3 tiles farther and rarely misses the spot.' },
  steady: { name: 'Steady', desc: 'Wounds do not spoil the aim.' },
  oldhand: { name: 'Old Hand', desc: 'Has seen worse. Morale never falls below Steady.' },
  loner: { name: 'Loner', desc: '−5 to hit with a teammate standing alongside.', bad: true },
  glassjaw: { name: 'Glass Jaw', desc: 'Loses twice as much AP when hit.', bad: true },
  hothead: { name: 'Hothead', desc: 'Morale swings twice as hard, up and down.', bad: true },
  arrogant: { name: 'Arrogant', desc: "Takes no heart from anyone else's kills.", bad: true },
  shaky: { name: 'Shaky Hands', desc: 'Aiming past the second level gains nothing.', bad: true },
  nightowl: { name: 'Night Eyes', desc: 'Sees half as far again in the dark, with or without goggles.' },
  softhearted: { name: 'Soft-hearted', desc: 'Takes a teammate going down twice as hard.', bad: true },
};

export const has = (u: Unit, t: string) => u.traits.includes(t);

export function moraleWord(m: number): string {
  return m >= 80 ? 'Confident' : m >= 35 ? 'Steady' : m >= 15 ? 'Shaken' : 'Panicking';
}

/** What morale does to AP and to-hit. */
export function moraleMod(u: Unit): { ap: number; hit: number } {
  if (u.side !== 'player') return { ap: 0, hit: 0 };
  if (u.morale >= 80) return { ap: 1, hit: 5 };
  if (u.morale >= 35) return { ap: 0, hit: 0 };
  if (u.morale >= 15) return { ap: -2, hit: -8 };
  return { ap: -4, hit: -15 };
}

export function changeMorale(u: Unit, d: number) {
  if (has(u, 'hothead')) d *= 2;
  u.morale = Math.max(has(u, 'oldhand') ? 40 : 0, Math.min(100, u.morale + d));
}
