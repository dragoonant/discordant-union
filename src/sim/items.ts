import { Item, Unit, Weapon } from './types';

export type ItemKind = 'weapon' | 'ammo' | 'grenade' | 'medkit' | 'vest' | 'helmet' | 'gadget';

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  weapon?: Weapon;
  caliber?: string;
  /** Share of damage soaked up at full condition. */
  protection?: number;
  /** Shop price for one: one round, one grenade, one use of a kit, or the whole item. */
  price: number;
  /** How many a shop sells at a time. */
  lot: number;
  note?: string;
}

const gun = (id: string, name: string, caliber: string, damage: number, range: number, apSingle: number, magSize: number, apReload: number, accuracy: number, loud: number, burst?: [count: number, ap: number]): Weapon => ({
  id, name, caliber, damage, range, apSingle, magSize, apReload, accuracy, loud, ...(burst ? { burst: burst[0], apBurst: burst[1] } : {}),
});

export const WEAPONS = {
  pistol: gun('pistol', '9mm Pistol', '9mm', 16, 9, 5, 12, 4, 0, 13),
  spistol: gun('spistol', 'Suppressed Pistol', '9mm', 14, 8, 5, 12, 4, 2, 3),
  revolver: gun('revolver', '.357 Revolver', '.357', 25, 9, 5, 6, 5, 3, 15),
  smg: gun('smg', 'Compact SMG', '9mm', 17, 11, 5, 30, 5, -2, 15, [3, 7]),
  sawnoff: gun('sawnoff', 'Sawn-off Shotgun', '12g', 42, 4, 5, 2, 4, 10, 18),
  shotgun: gun('shotgun', 'Pump Shotgun', '12g', 36, 7, 6, 6, 6, 8, 18),
  carbine: gun('carbine', 'Carbine', '5.56', 24, 16, 6, 30, 5, 5, 18, [3, 9]),
  arifle: gun('arifle', 'Assault Rifle', '5.56', 27, 18, 6, 30, 5, 8, 19, [3, 9]),
  lmg: gun('lmg', 'Light Machine Gun', '5.56', 26, 18, 7, 100, 9, 0, 21, [5, 10]),
  rifle: gun('rifle', 'Scoped Rifle', '7.62', 34, 24, 8, 5, 6, 14, 20),
  brifle: gun('brifle', 'Battle Rifle', '7.62', 33, 20, 7, 20, 5, 8, 21),
  sniper: gun('sniper', 'Sniper Rifle', '7.62', 46, 30, 9, 5, 6, 22, 21),
} satisfies Record<string, Weapon>;

const GUN_PRICE: Record<keyof typeof WEAPONS, number> = { pistol: 250, spistol: 900, revolver: 450, smg: 800, sawnoff: 350, shotgun: 700, carbine: 1300, arifle: 2200, lmg: 3200, rifle: 1500, brifle: 2600, sniper: 3800 };
const GUN_NOTE: Partial<Record<keyof typeof WEAPONS, string>> = { spistol: 'Almost silent: a shot rarely carries past the next room.', lmg: 'Five-round bursts from a hundred-round belt. Slow to reload.', sniper: 'Reaches across the whole map.', sawnoff: 'Two barrels. Useless past a few steps, final within them.' };

export const ITEMS: Record<string, ItemDef> = {
  ...Object.fromEntries(Object.values(WEAPONS).map((w): [string, ItemDef] => [w.id, { id: w.id, name: w.name, kind: 'weapon', weapon: w, price: GUN_PRICE[w.id as keyof typeof WEAPONS], lot: 1, note: GUN_NOTE[w.id as keyof typeof WEAPONS] }])),
  a9mm: { id: 'a9mm', name: '9mm rounds', kind: 'ammo', caliber: '9mm', price: 2, lot: 30 },
  a357: { id: 'a357', name: '.357 rounds', kind: 'ammo', caliber: '.357', price: 3, lot: 18 },
  a556: { id: 'a556', name: '5.56 rounds', kind: 'ammo', caliber: '5.56', price: 3, lot: 30 },
  a762: { id: 'a762', name: '7.62 rounds', kind: 'ammo', caliber: '7.62', price: 4, lot: 20 },
  a12g: { id: 'a12g', name: '12-gauge shells', kind: 'ammo', caliber: '12g', price: 3, lot: 12 },
  grenade: { id: 'grenade', name: 'Frag grenade', kind: 'grenade', price: 150, lot: 1 },
  medkit: { id: 'medkit', name: 'First aid kit', kind: 'medkit', price: 30, lot: 4 },
  flak: { id: 'flak', name: 'Flak vest', kind: 'vest', protection: 0.35, price: 600, lot: 1 },
  plate: { id: 'plate', name: 'Plate carrier', kind: 'vest', protection: 0.48, price: 1400, lot: 1 },
  helmet: { id: 'helmet', name: 'Steel helmet', kind: 'helmet', protection: 0.4, price: 400, lot: 1 },
  nvg: { id: 'nvg', name: 'Night goggles', kind: 'gadget', price: 1200, lot: 1, note: 'Carried in the pack. At night the wearer sees nearly as far as by day.' },
};

/** What a merchant pays for something out of a pack. */
export function sellValue(it: Item): number {
  const d = ITEMS[it.id];
  const worth = d.kind === 'ammo' || d.kind === 'grenade' || d.kind === 'medkit' ? d.price * it.qty : d.kind === 'vest' || d.kind === 'helmet' ? (d.price * it.qty) / 100 : d.price;
  return Math.floor(worth * 0.4);
}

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
    case 'gadget':
      return d.name;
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
