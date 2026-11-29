import { Item, Unit, Weapon } from './types';

export type ItemKind = 'weapon' | 'ammo' | 'grenade' | 'medkit' | 'vest' | 'helmet';

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  weapon?: Weapon;
  caliber?: string;
  /** Share of damage soaked up at full condition. */
  protection?: number;
}

export const WEAPONS = {
  pistol: { id: 'pistol', name: '9mm Pistol', caliber: '9mm', damage: 16, range: 9, apSingle: 5, magSize: 12, apReload: 4, accuracy: 0, loud: 13 },
  smg: { id: 'smg', name: 'Compact SMG', caliber: '9mm', damage: 17, range: 11, apSingle: 5, apBurst: 7, burst: 3, magSize: 30, apReload: 5, accuracy: -2, loud: 15 },
  carbine: { id: 'carbine', name: 'Carbine', caliber: '5.56', damage: 24, range: 16, apSingle: 6, apBurst: 9, burst: 3, magSize: 30, apReload: 5, accuracy: 5, loud: 18 },
  rifle: { id: 'rifle', name: 'Scoped Rifle', caliber: '7.62', damage: 34, range: 24, apSingle: 8, magSize: 5, apReload: 6, accuracy: 14, loud: 20 },
  shotgun: { id: 'shotgun', name: 'Pump Shotgun', caliber: '12g', damage: 36, range: 7, apSingle: 6, magSize: 6, apReload: 6, accuracy: 8, loud: 18 },
} satisfies Record<string, Weapon>;

export const ITEMS: Record<string, ItemDef> = {
  ...Object.fromEntries(Object.values(WEAPONS).map((w): [string, ItemDef] => [w.id, { id: w.id, name: w.name, kind: 'weapon', weapon: w }])),
  a9mm: { id: 'a9mm', name: '9mm rounds', kind: 'ammo', caliber: '9mm' },
  a556: { id: 'a556', name: '5.56 rounds', kind: 'ammo', caliber: '5.56' },
  a762: { id: 'a762', name: '7.62 rounds', kind: 'ammo', caliber: '7.62' },
  a12g: { id: 'a12g', name: '12-gauge shells', kind: 'ammo', caliber: '12g' },
  grenade: { id: 'grenade', name: 'Frag grenade', kind: 'grenade' },
  medkit: { id: 'medkit', name: 'First aid kit', kind: 'medkit' },
  flak: { id: 'flak', name: 'Flak vest', kind: 'vest', protection: 0.35 },
  plate: { id: 'plate', name: 'Plate carrier', kind: 'vest', protection: 0.48 },
  helmet: { id: 'helmet', name: 'Steel helmet', kind: 'helmet', protection: 0.4 },
};

export const PACK_SLOTS = 8;
const STACKS: ItemKind[] = ['ammo', 'grenade', 'medkit'];

export const def = (it: Item): ItemDef => ITEMS[it.id];

/** How an item reads in a list: rounds, charges or condition included. */
export function itemLabel(it: Item): string {
  const d = def(it);
  switch (d.kind) {
    case 'weapon':
      return `${d.name} [${it.qty}/${d.weapon!.magSize}]`;
    case 'ammo':
    case 'grenade':
      return `${d.name} ×${it.qty}`;
    case 'medkit':
      return `${d.name} (${it.qty} uses)`;
    default:
      return `${d.name} ${Math.round(it.qty)}%`;
  }
}

/** Adds to a pack, merging stackable items. False if there is no free slot. */
export function addItem(pack: Item[], it: Item): boolean {
  if (STACKS.includes(def(it).kind)) {
    const same = pack.find((p) => p.id === it.id);
    if (same) {
      same.qty += it.qty;
      return true;
    }
  }
  if (pack.length >= PACK_SLOTS) return false;
  pack.push({ ...it });
  return true;
}

export function countItem(u: Unit, id: string): number {
  return u.pack.reduce((n, p) => n + (p.id === id ? p.qty : 0), 0);
}

/** Removes up to n of an item from the pack and returns how many it got. */
export function takeItem(u: Unit, id: string, n: number): number {
  let got = 0;
  for (const p of u.pack) {
    if (p.id !== id || got >= n) continue;
    const t = Math.min(p.qty, n - got);
    p.qty -= t;
    got += t;
  }
  u.pack = u.pack.filter((p) => p.qty > 0);
  return got;
}

const ammoId = (caliber: string) => Object.values(ITEMS).find((d) => d.kind === 'ammo' && d.caliber === caliber)!.id;

/** Spare rounds the unit carries for the weapon in hand. */
export function spareRounds(u: Unit): number {
  return countItem(u, ammoId(u.weapon.caliber));
}
export function takeRounds(u: Unit, n: number): number {
  return takeItem(u, ammoId(u.weapon.caliber), n);
}
export const grenades = (u: Unit) => countItem(u, 'grenade');
