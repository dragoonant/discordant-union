import type { SectorKind } from '../sim/sectorgen';

export interface SectorDef {
  id: string;
  x: number;
  y: number;
  kind: SectorKind;
  name: string;
  /** Money per day while held. */
  income: number;
  /** Enemy soldiers stationed here at the start. */
  garrison: number;
  /** 1-3: how good and how well armed they are. */
  tier: number;
}

export const COLS = 5;
export const ROWS = 4;
export const START = 'A4';
export const FORT = 'E1';

const row = (y: number, cells: [SectorKind, string, number?, number?, number?][]): SectorDef[] =>
  cells.map(([kind, name, income = 0, garrison = 0, tier = 1], x) => ({ id: 'ABCDE'[x] + (y + 1), x, y, kind, name, income, garrison, tier }));

/** The Halden Valley: the Landing in the south-west corner, General Orsk's fort in the north-east. */
export const WORLD: SectorDef[] = [
  ...row(0, [['forest', 'Pine Rise'], ['mine', 'Karst Mine', 1400, 6, 2], ['forest', 'North Woods'], ['checkpoint', 'Gate Road', 0, 7, 3], ['fort', 'Fort Orsk', 0, 11, 3]]),
  ...row(1, [['town', 'Sant Aldo', 700, 5, 1], ['farm', 'Aldo Fields'], ['depot', 'Supply Depot', 900, 8, 2], ['town', 'Marrow', 800, 8, 2], ['checkpoint', 'East Bridge', 0, 7, 3]]),
  ...row(2, [['forest', 'Low Woods'], ['checkpoint', 'Road Block', 0, 4, 1], ['farm', 'Tenant Farms'], ['forest', 'Blackwood'], ['mine', 'Ostra Mine', 1600, 7, 2]]),
  ...row(3, [['camp', 'The Landing'], ['farm', 'River Farms'], ['town', 'Low Ferry', 600, 5, 1], ['forest', 'Fen Wood'], ['forest', 'The Fens']]),
];

export const sectorDef = (id: string) => WORLD.find((s) => s.id === id)!;

export function neighbours(id: string): string[] {
  const s = sectorDef(id);
  return WORLD.filter((o) => Math.abs(o.x - s.x) + Math.abs(o.y - s.y) === 1).map((o) => o.id);
}

/** Shortest route between two sectors, not including the start. */
export function route(from: string, to: string): string[] {
  const prev = new Map<string, string>([[from, '']]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur === to) break;
    for (const n of neighbours(cur)) if (!prev.has(n)) (prev.set(n, cur), queue.push(n));
  }
  const out: string[] = [];
  for (let c = to; c && c !== from; c = prev.get(c)!) out.unshift(c);
  return out;
}
