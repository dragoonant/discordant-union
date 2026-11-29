export type Ground = 'grass' | 'dirt' | 'road' | 'floor';
export type ObjKind = 'wall' | 'window' | 'fence' | 'crate' | 'sandbag' | 'rock' | 'tree' | 'bush';

export interface Obj {
  kind: ObjKind;
  hp: number;
}

/** Wall height: taller than a standing soldier, and the height rooftops sit at. */
export const FULL = 4;
export const HALF = 1.8;

/**
 * height: compared against a sight/fire ray (eye heights are 1-3).
 * stop: chance a stray bullet passing through the tile is absorbed.
 */
export const OBJ: Record<ObjKind, { height: number; blocksMove: boolean; hp: number; stop: number; label: string }> = {
  wall: { height: FULL, blocksMove: true, hp: 140, stop: 1, label: 'wall' },
  fence: { height: 3.2, blocksMove: true, hp: 30, stop: 1, label: 'plank fence' },
  tree: { height: 8, blocksMove: true, hp: 160, stop: 1, label: 'tree' },
  window: { height: HALF, blocksMove: true, hp: 200, stop: 0.5, label: 'window' },
  crate: { height: HALF, blocksMove: true, hp: 40, stop: 0.45, label: 'crate' },
  sandbag: { height: HALF, blocksMove: true, hp: 90, stop: 0.45, label: 'sandbags' },
  rock: { height: HALF, blocksMove: true, hp: Infinity, stop: 0.45, label: 'rock' },
  bush: { height: 0, blocksMove: false, hp: 8, stop: 0, label: 'bush' },
};

export class GameMap {
  ground: Ground[];
  objs: (Obj | null)[];
  rubble: Uint8Array;
  /** Building number for every tile under a roof (walls included), 0 for open sky. */
  roof: Uint8Array;
  buildings = 0;

  constructor(
    public w: number,
    public h: number,
    fill: Ground = 'grass',
  ) {
    this.ground = new Array(w * h).fill(fill);
    this.objs = new Array(w * h).fill(null);
    this.rubble = new Uint8Array(w * h);
    this.roof = new Uint8Array(w * h);
  }

  idx(x: number, y: number) {
    return y * this.w + x;
  }
  inBounds(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  obj(x: number, y: number): Obj | null {
    return this.inBounds(x, y) ? this.objs[this.idx(x, y)] : null;
  }
  put(x: number, y: number, kind: ObjKind | null) {
    this.objs[this.idx(x, y)] = kind ? { kind, hp: OBJ[kind].hp } : null;
  }
  /** Obstacle height for sight and fire. Off-map counts as solid. */
  height(x: number, y: number): number {
    if (!this.inBounds(x, y)) return 99;
    const o = this.objs[this.idx(x, y)];
    return o ? OBJ[o.kind].height : 0;
  }
  blocksMove(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return true;
    const o = this.objs[this.idx(x, y)];
    return !!o && OBJ[o.kind].blocksMove;
  }
  roofAt(x: number, y: number): number {
    return this.inBounds(x, y) ? this.roof[this.idx(x, y)] : 0;
  }
  /** Puts a flat roof over a rectangle and returns its building number. */
  addRoof(x0: number, y0: number, x1: number, y1: number): number {
    const id = ++this.buildings;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.roof[this.idx(x, y)] = id;
    return id;
  }
  /** Returns true if the object was destroyed. */
  damageObj(x: number, y: number, amount: number): boolean {
    const i = this.idx(x, y);
    const o = this.objs[i];
    if (!o) return false;
    o.hp -= amount;
    if (o.hp > 0) return false;
    this.objs[i] = null;
    this.rubble[i] = 1;
    return true;
  }
}
