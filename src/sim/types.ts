export type Side = 'player' | 'enemy';
export type Stance = 'stand' | 'crouch' | 'prone';
export type BodyPart = 'head' | 'torso' | 'legs';

export interface Point {
  x: number;
  y: number;
}

export interface Weapon {
  id: string;
  name: string;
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

export interface Unit {
  id: number;
  name: string;
  kind: string;
  side: Side;
  color: string;
  x: number;
  y: number;
  /** 0 = north (y-1), clockwise in 45 degree steps. */
  facing: number;
  stance: Stance;
  hp: number;
  maxHp: number;
  ap: number;
  stats: Stats;
  weapon: Weapon;
  ammo: number;
  mags: number;
  grenades: number;
  legWounds: number;
  /** Share of torso damage a vest soaks up, 0-1. */
  armor: number;
  alive: boolean;
  ai?: AIState;
}

export const EYE: Record<Stance, number> = { stand: 3, crouch: 2, prone: 1 };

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
  | { type: 'move'; unitId: number; from: Point; to: Point }
  | { type: 'stance'; unitId: number }
  | { type: 'face'; unitId: number }
  | { type: 'reload'; unitId: number }
  | { type: 'shot'; shooterId: number; from: Point; to: Point; hit: boolean }
  | { type: 'damage'; unitId: number; byId: number; amount: number; part: BodyPart; killed: boolean; stray: boolean }
  | { type: 'objHit'; x: number; y: number; destroyed: boolean; kind: string }
  | { type: 'grenade'; unitId: number; from: Point; to: Point }
  | { type: 'explosion'; x: number; y: number; radius: number }
  | { type: 'spotted'; unitId: number; byId: number }
  | { type: 'noise'; x: number; y: number }
  | { type: 'interrupt'; side: Side; unitIds: number[]; againstId: number }
  | { type: 'interruptEnd'; side: Side }
  | { type: 'turn'; side: Side; turn: number }
  | { type: 'end'; winner: Side };
