export type Side = 'player' | 'enemy';
export type Stance = 'stand' | 'crouch' | 'prone';
export type BodyPart = 'head' | 'torso' | 'legs';

export interface Point {
  x: number;
  y: number;
}

/** One step of a path: a tile, and whether it is on the ground or a roof. */
export interface Step extends Point {
  level: number;
}

export interface Weapon {
  id: string;
  name: string;
  caliber: string;
  damage: number;
  /** Effective range in tiles. Shots beyond it are heavily penalised. */
  range: number;
  apSingle: number;
  apBurst?: number;
  burst?: number;
  magSize: number;
  apReload: number;
  accuracy: number;
  /** How far the report carries, in tiles. */
  loud: number;
}

export interface Stats {
  agility: number;
  dexterity: number;
  marksmanship: number;
  medical: number;
  level: number;
}

export interface AIState {
  /** guard holds position, hunter goes looking, patrol walks a route until alerted. */
  role: 'guard' | 'hunter' | 'patrol';
  mode: 'idle' | 'alert' | 'combat';
  lastKnown?: Point;
  route?: Point[];
  routeIdx: number;
  patrolTurn: number;
}

/** qty is rounds for ammo and loaded weapons, a count for grenades, uses for a kit, condition % for armour. */
export interface Item {
  id: string;
  qty: number;
}

export interface Unit {
  id: number;
  name: string;
  kind: string;
  side: Side;
  color: string;
  x: number;
  y: number;
  /** 0 on the ground, 1 on a rooftop. */
  level: number;
  /** 0 = north (y-1), clockwise in 45 degree steps. */
  facing: number;
  stance: Stance;
  hp: number;
  maxHp: number;
  ap: number;
  stats: Stats;
  weapon: Weapon;
  /** Rounds in the weapon. Spare ammunition lives in the pack. */
  ammo: number;
  pack: Item[];
  vest: Item | null;
  helmet: Item | null;
  traits: string[];
  /** Names of teammates this merc is glad, or sorry, to work with. */
  likes: string[];
  dislikes: string[];
  /** 0-100. High morale sharpens a merc, low morale slows and rattles them. */
  morale: number;
  /** HP lost at the start of each turn until bandaged. */
  bleed: number;
  legWounds: number;
  kills: number;
  alive: boolean;
  /** The player's own character. If they die, the battle and the contract are lost. */
  vip?: boolean;
  ai?: AIState;
}

export const EYE: Record<Stance, number> = { stand: 3, crouch: 2, prone: 1 };
/** How high a rooftop is, on the same scale as eye heights. */
export const ROOF_H = 4;
/** The height a unit's head is at, for sight and fire. */
export const eyeOf = (u: { level: number; stance: Stance }) => u.level * ROOF_H + EYE[u.stance];

export const DIRS: Point[] = [
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
];

export function facingTo(dx: number, dy: number): number {
  if (dx === 0 && dy === 0) return 0;
  const a = Math.atan2(dx, -dy); // 0 = north, clockwise
  return ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
}

export type MoveResult = 'done' | 'noap' | 'blocked' | 'spotted' | 'interrupted' | 'stopped';

export type GameEvent =
  | { type: 'move'; unitId: number; from: Step; to: Step }
  | { type: 'stance'; unitId: number }
  | { type: 'face'; unitId: number }
  | { type: 'reload'; unitId: number }
  | { type: 'shot'; shooterId: number; from: Step; to: Step; hit: boolean; /** Set when the shot was on target but cover took it. */ stoppedBy?: string }
  | { type: 'damage'; unitId: number; byId: number; amount: number; part: BodyPart; killed: boolean; stray: boolean; armorBroke: string | null }
  | { type: 'bleed'; unitId: number; amount: number; killed: boolean }
  | { type: 'gear'; unitId: number; action: 'pickup' | 'drop' | 'equip' | 'bandage'; item: string; targetId?: number; heal?: number }
  | { type: 'react'; unitId: number; kind: 'friendDown' | 'rivalDown' | 'allyDown' | 'friendKill'; aboutId: number }
  | { type: 'objHit'; x: number; y: number; destroyed: boolean; kind: string }
  | { type: 'grenade'; unitId: number; from: Step; to: Step }
  | { type: 'explosion'; x: number; y: number; level: number; radius: number }
  | { type: 'spotted'; unitId: number; byId: number }
  | { type: 'noise'; x: number; y: number }
  | { type: 'interrupt'; side: Side; unitIds: number[]; againstId: number }
  | { type: 'interruptEnd'; side: Side }
  | { type: 'turn'; side: Side; turn: number }
  | { type: 'end'; winner: Side };
