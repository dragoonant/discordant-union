import { runAIUnit } from './ai';
import { hitChance, lineOfFire, PART_MULT, shotCost, ShotOpts } from './combat';
import { addItem, def, grenades, ITEMS, itemLabel, spareRounds, takeItem, takeRounds } from './items';
import { canSee, lineTiles, markVisibleTiles, rayBlocked, SIGHT } from './los';
import { FULL, GameMap, OBJ } from './map';
import { stepCost } from './path';
import { Rand, randInt, randRange, RNG } from './rng';
import { changeMorale, has, moraleMod } from './traits';
import { BodyPart, facingTo, GameEvent, Item, MoveResult, Point, ROOF_H, Side, Stance, Unit } from './types';

export interface Scenario {
  name: string;
  /** Fought in the dark: everyone sees less far. */
  night?: boolean;
  map: GameMap;
  units: Unit[];
}

export const GRENADE_AP = 8;
export const GRENADE_RANGE = 9;
export const grenadeRange = (u: Unit) => GRENADE_RANGE + (has(u, 'grenadier') ? 3 : 0);
export const aidCost = (u: Unit) => (has(u, 'surgeon') ? 4 : 6);
export const STANCE_AP = 2;
export const PICKUP_AP = 3;
export const DROP_AP = 1;
export const SWAP_AP = 4;
export const WEAR_AP = 6;
/** How far a shouted warning carries between enemies. */
export const SHOUT_RANGE = 10;
const STANCE_ORDER: Stance[] = ['stand', 'crouch', 'prone'];

const countKit = (u: Unit) => u.pack.reduce((n, p) => n + (p.id === 'medkit' ? p.qty : 0), 0);

export function maxAp(u: Unit): number {
  const base = 10 + u.stats.agility / 10 + u.stats.dexterity / 20 + u.stats.level;
  const hurt = 0.5 + (0.5 * u.hp) / u.maxHp;
  return Math.max(6, Math.round(base * hurt) - 2 * u.legWounds + moraleMod(u).ap);
}

/**
 * The whole tactical state plus the rules that change it.
 *
 * Every action is async and reports what happened through onEvent as it goes,
 * so the UI can animate each step while the state stays the single source of truth.
 * With no onEvent the same code runs instantly, which is how the tests drive it.
 */
export class Game {
  map: GameMap;
  units: Unit[];
  name: string;
  night: boolean;
  rng: Rand;
  turn = 1;
  active: Side = 'player';
  over = false;
  winner: Side | null = null;
  /** Set while one side is acting out of turn. */
  interrupt: { side: Side; unitIds: number[] } | null = null;
  /** True while the enemy turn is paused waiting for the player to finish an interrupt. */
  awaitingPlayer = false;
  busy = false;
  /** Bumped on every event; the UI uses it to know when to redraw panels. */
  version = 0;
  /** unit id -> ids of opposing units it can personally see */
  sight = new Map<number, Set<number>>();
  /** side -> opposing unit ids anyone on that side can see */
  seen: Record<Side, Set<number>> = { player: new Set(), enemy: new Set() };
  private newSeen: Record<Side, number[]> = { player: [], enemy: [] };
  /** Player fog of war. */
  visible: Uint8Array;
  explored: Uint8Array;
  /** Last place each enemy was seen. */
  ghosts = new Map<number, Point>();
  /** Dropped gear, by tile index (plus one map's worth for rooftops). */
  ground = new Map<number, Item[]>();
  /** Buildings the player has laid eyes on, whose roofs and walls are drawn. */
  knownRoofs = new Set<number>();
  onEvent?: (ev: GameEvent) => void | Promise<void>;
  private resume: (() => void) | null = null;

  constructor(scn: Scenario, rng: Rand | number = 1) {
    this.map = scn.map;
    this.units = scn.units;
    this.name = scn.name;
    this.night = !!scn.night;
    this.rng = typeof rng === 'number' ? new RNG(rng) : rng;
    this.visible = new Uint8Array(this.map.w * this.map.h);
    this.explored = new Uint8Array(this.map.w * this.map.h);
    // working alongside a friend, or someone you cannot stand, sets the mood before a shot is fired
    for (const u of this.units) {
      for (const o of this.units) {
        if (o === u || o.side !== u.side) continue;
        if (u.likes.includes(o.name)) u.morale += 8;
        if (u.dislikes.includes(o.name)) u.morale -= 8;
      }
      u.ap = maxAp(u);
    }
    this.refreshSight();
    this.newSeen = { player: [], enemy: [] }; // whoever is in view at the start is not news
    this.updateAwareness();
  }

  // ---------- queries ----------

  unit(id: number): Unit {
    return this.units[id];
  }
  unitAt(x: number, y: number, level = 0): Unit | undefined {
    return this.units.find((u) => u.alive && u.x === x && u.y === y && u.level === level);
  }
  /** How far this unit can see: less at night, unless it has goggles or the eyes for it. */
  sightOf(u: Unit): number {
    if (!this.night) return SIGHT;
    const goggles = u.pack.some((p) => p.id === 'nvg');
    return Math.round((goggles ? 13 : 8) * (has(u, 'nightowl') ? 1.4 : 1));
  }
  /**
   * Buildings whose roof the player should see through: any with a merc inside,
   * or with an enemy inside that the squad can currently see.
   */
  openRoofs(): Set<number> {
    const open = new Set<number>();
    for (const u of this.units) {
      if (!u.alive || u.level || (u.side === 'enemy' && !this.seen.player.has(u.id))) continue;
      const b = this.map.roofAt(u.x, u.y);
      if (b) open.add(b);
    }
    return open;
  }
  private pileKey(x: number, y: number, level: number) {
    return this.map.idx(x, y) + level * this.map.w * this.map.h;
  }
  alive(side: Side): Unit[] {
    return this.units.filter((u) => u.alive && u.side === side);
  }
  lineOfFire(s: Unit, t: Unit): boolean {
    return lineOfFire(this.map, s, t);
  }
  /** May the player give this unit orders right now? */
  canControl(u: Unit): boolean {
    if (!u.alive || u.side !== 'player' || this.over) return false;
    if (this.interrupt) return this.interrupt.side === 'player' && this.interrupt.unitIds.includes(u.id);
    return this.active === 'player';
  }

  // ---------- player commands ----------

  private async act<T>(u: Unit, fn: () => Promise<T>): Promise<T | undefined> {
    if (this.busy || !this.canControl(u)) return undefined;
    this.busy = true;
    try {
      return await fn();
    } finally {
      this.busy = false;
    }
  }
  cmdMove(u: Unit, path: (Point & { level?: number })[]) {
    return this.act(u, () => this.doMove(u, path));
  }
  cmdShoot(u: Unit, t: Unit, o: ShotOpts) {
    return this.act(u, async () => (this.seen.player.has(t.id) ? this.doShoot(u, t, o) : false));
  }
  cmdStance(u: Unit, s: Stance) {
    return this.act(u, () => this.doStance(u, s));
  }
  cmdFace(u: Unit, facing: number) {
    return this.act(u, () => this.doFace(u, facing));
  }
  cmdReload(u: Unit) {
    return this.act(u, () => this.doReload(u));
  }
  cmdGrenade(u: Unit, x: number, y: number) {
    return this.act(u, () => this.doGrenade(u, x, y));
  }
  cmdPickup(u: Unit, x: number, y: number, index: number) {
    return this.act(u, () => this.doPickup(u, x, y, index));
  }
  cmdDrop(u: Unit, index: number) {
    return this.act(u, () => this.doDrop(u, index));
  }
  cmdEquip(u: Unit, index: number) {
    return this.act(u, () => this.doEquip(u, index));
  }
  cmdBandage(u: Unit, t: Unit) {
    return this.act(u, () => this.doBandage(u, t));
  }

  /** Loot within arm's reach: the unit's own tile and the eight around it. */
  nearbyLoot(u: Unit): { x: number; y: number; index: number; item: Item }[] {
    const out: { x: number; y: number; index: number; item: Item }[] = [];
    for (let y = u.y - 1; y <= u.y + 1; y++)
      for (let x = u.x - 1; x <= u.x + 1; x++) {
        if (!this.map.inBounds(x, y)) continue;
        (this.ground.get(this.pileKey(x, y, u.level)) ?? []).forEach((item, index) => out.push({ x, y, index, item }));
      }
    return out;
  }

  /** Who this unit could give first aid to right now: itself or anyone alongside who is bleeding. */
  aidTargets(u: Unit): Unit[] {
    return this.units
      .filter((t) => t.alive && t.side === u.side && t.level === u.level && t.bleed > 0 && Math.max(Math.abs(t.x - u.x), Math.abs(t.y - u.y)) <= 1)
      .sort((a, b) => b.bleed - a.bleed);
  }

  /** Pulling out is only possible on your own turn while no enemy has eyes on the squad. */
  canRetreat(): boolean {
    return !this.over && !this.busy && this.active === 'player' && !this.interrupt && this.seen.enemy.size === 0;
  }
  retreat(): boolean {
    if (!this.canRetreat()) return false;
    this.over = true;
    this.winner = null;
    this.version++;
    return true;
  }

  /** Ends the player's turn, or their interrupt if one is in progress. */
  async endTurn(): Promise<void> {
    if (this.over) return;
    if (this.awaitingPlayer) {
      if (this.busy) return;
      const r = this.resume;
      this.resume = null;
      r?.();
      return;
    }
    if (this.busy || this.active !== 'player') return;
    this.busy = true;
    try {
      this.active = 'enemy';
      await this.emit({ type: 'turn', side: 'enemy', turn: this.turn });
      await this.startTurn('enemy');
      await this.runAI(
        this.alive('enemy').map((u) => u.id),
        false,
      );
      if (this.over) return;
      this.active = 'player';
      this.turn++;
      await this.emit({ type: 'turn', side: 'player', turn: this.turn });
      await this.startTurn('player');
    } finally {
      this.busy = false;
    }
  }

  /** Open wounds bleed, then everyone on the side gets their AP back. */
  private async startTurn(side: Side): Promise<void> {
    for (const u of this.alive(side)) {
      if (u.bleed > 0 && !this.over) {
        const amount = Math.min(u.hp, u.bleed);
        u.hp -= amount;
        u.bleed = Math.max(0, u.bleed - 1); // wounds slowly clot on their own
        const reacts = u.hp === 0 ? this.kill(u, null) : [];
        await this.emit({ type: 'bleed', unitId: u.id, amount, killed: !u.alive });
        for (const r of reacts) await this.emit(r);
        await this.checkEnd();
      }
      if (u.alive) u.ap = maxAp(u);
    }
  }

  // ---------- actions (shared by player commands and the AI) ----------

  async doMove(u: Unit, path: (Point & { level?: number })[]): Promise<MoveResult> {
    for (const p of path) {
      const level = p.level ?? u.level;
      if (!u.alive || this.over) return 'stopped';
      if ((level ? !this.map.roofAt(p.x, p.y) : this.map.blocksMove(p.x, p.y)) || this.unitAt(p.x, p.y, level)) return 'blocked';
      const c = stepCost(this.map, u.stance, u.x, u.y, p.x, p.y, u.level, level);
      if (u.ap < c) return 'noap';
      const from = { x: u.x, y: u.y, level: u.level };
      u.facing = facingTo(p.x - u.x, p.y - u.y);
      u.x = p.x;
      u.y = p.y;
      u.level = level;
      u.ap -= c;
      const pairs = this.refreshSight();
      await this.emit({ type: 'move', unitId: u.id, from, to: { x: p.x, y: p.y, level } });
      const r = await this.afterAction(u, pairs, true);
      if (r) return r;
    }
    return 'done';
  }

  async doStance(u: Unit, s: Stance): Promise<boolean> {
    const cost = STANCE_AP * Math.abs(STANCE_ORDER.indexOf(s) - STANCE_ORDER.indexOf(u.stance));
    if (cost === 0 || u.ap < cost) return false;
    u.ap -= cost;
    u.stance = s;
    const pairs = this.refreshSight();
    await this.emit({ type: 'stance', unitId: u.id });
    await this.afterAction(u, pairs, true);
    return true;
  }

  async doFace(u: Unit, facing: number): Promise<boolean> {
    if (facing === u.facing || u.ap < 1) return false;
    u.ap -= 1;
    u.facing = facing;
    const pairs = this.refreshSight();
    await this.emit({ type: 'face', unitId: u.id });
    await this.afterAction(u, pairs, false);
    return true;
  }

  async doReload(u: Unit): Promise<boolean> {
    if (spareRounds(u) <= 0 || u.ammo >= u.weapon.magSize || u.ap < u.weapon.apReload) return false;
    u.ap -= u.weapon.apReload;
    u.ammo += takeRounds(u, u.weapon.magSize - u.ammo);
    await this.emit({ type: 'reload', unitId: u.id });
    return true;
  }

  async doShoot(u: Unit, t: Unit, o: ShotOpts): Promise<boolean> {
    const w = u.weapon;
    if (o.burst && !w.burst) o = { ...o, burst: false };
    const cost = shotCost(u, o);
    if (!t.alive || u.ap < cost || u.ammo <= 0 || !this.lineOfFire(u, t)) return false;
    u.ap -= cost;
    u.facing = facingTo(t.x - u.x, t.y - u.y);
    this.noise(u, w.loud);
    const rounds = o.burst ? Math.min(w.burst!, u.ammo) : 1;
    for (let i = 0; i < rounds && t.alive && !this.over; i++) {
      u.ammo--;
      const calc = hitChance(this, u, t, o, i);
      const from = { x: u.x, y: u.y, level: u.level };
      if (this.rng.next() * 100 >= calc.chance) {
        await this.strayBullet(u, t);
      } else if (calc.coverAt && this.rng.next() * 100 < calc.coverStop) {
        // on target, but the cover in front of him takes it
        await this.emit({ type: 'shot', shooterId: u.id, from, to: { ...calc.coverAt, level: 0 }, hit: false, stoppedBy: calc.coverLabel });
        await this.damageObj(calc.coverAt.x, calc.coverAt.y, w.damage);
      } else {
        await this.emit({ type: 'shot', shooterId: u.id, from, to: { x: t.x, y: t.y, level: t.level }, hit: true });
        const dmg = Math.round(w.damage * randRange(this.rng, 0.75, 1.25) * PART_MULT[o.part]);
        await this.damageUnit(t, u, dmg, o.part, false);
      }
    }
    await this.afterAction(u, this.refreshSight(), false);
    return true;
  }

  /** A miss is still a bullet: it flies on past the target and can hit cover, walls or anyone behind. */
  private async strayBullet(u: Unit, t: Unit): Promise<void> {
    const w = u.weapon;
    const dist = Math.hypot(t.x - u.x, t.y - u.y);
    const dev = ((3 + this.rng.next() * 9) * Math.PI) / 180 * (this.rng.next() < 0.5 ? -1 : 1);
    const ang = Math.atan2(t.y - u.y, t.x - u.x) + dev;
    const len = Math.max(w.range * 1.3, dist + 5);
    const ex = Math.round(u.x + Math.cos(ang) * len);
    const ey = Math.round(u.y + Math.sin(ang) * len);
    let end: Point = { x: u.x, y: u.y };
    let hitObj: Point | null = null;
    let victim: Unit | null = null;
    // a miss to or from a rooftop sails off over everything
    const high = u.level > 0 || t.level > 0;
    for (const p of lineTiles(u.x, u.y, ex, ey)) {
      if (!this.map.inBounds(p.x, p.y)) break;
      end = { x: p.x, y: p.y };
      if (high) {
        if (Math.hypot(p.x - u.x, p.y - u.y) > dist + 3) break;
        continue;
      }
      const o = this.map.obj(p.x, p.y);
      if (o && OBJ[o.kind].stop > 0) {
        const mine = Math.max(Math.abs(p.x - u.x), Math.abs(p.y - u.y)) <= 1 && OBJ[o.kind].height < FULL;
        if (!mine && this.rng.next() < OBJ[o.kind].stop) {
          hitObj = end;
          break;
        }
      }
      const other = this.unitAt(p.x, p.y);
      if (other && other !== u && other !== t) {
        const pr = other.stance === 'prone' ? 0.1 : other.stance === 'crouch' ? 0.2 : 0.3;
        if (this.rng.next() < pr) {
          victim = other;
          break;
        }
      }
    }
    await this.emit({ type: 'shot', shooterId: u.id, from: { x: u.x, y: u.y, level: u.level }, to: { ...end, level: t.level }, hit: false });
    if (hitObj) await this.damageObj(hitObj.x, hitObj.y, w.damage);
    if (victim) await this.damageUnit(victim, u, Math.round(w.damage * randRange(this.rng, 0.6, 1.1)), 'torso', true);
  }

  async doGrenade(u: Unit, tx: number, ty: number): Promise<boolean> {
    const dist = Math.hypot(tx - u.x, ty - u.y);
    if (grenades(u) <= 0 || u.ap < GRENADE_AP || dist > grenadeRange(u) || dist < 1 || !this.map.inBounds(tx, ty)) return false;
    u.ap -= GRENADE_AP;
    takeItem(u, 'grenade', 1);
    u.facing = facingTo(tx - u.x, ty - u.y);
    let lx = tx;
    let ly = ty;
    const acc = Math.max(20, Math.min(97, 55 + u.stats.dexterity * 0.3 - dist * 3 + (has(u, 'grenadier') ? 30 : 0)));
    if (this.rng.next() * 100 >= acc) {
      lx += randInt(this.rng, 3) - 1;
      ly += randInt(this.rng, 3) - 1;
    }
    // thrown from outside or from a roof, a grenade aimed at a building lands on its roof
    lx = Math.max(0, Math.min(this.map.w - 1, lx));
    ly = Math.max(0, Math.min(this.map.h - 1, ly));
    const indoors = !u.level && this.map.roofAt(u.x, u.y) > 0;
    const level = !indoors && this.map.roofAt(lx, ly) ? 1 : 0;
    let last = { x: u.x, y: u.y };
    for (const p of lineTiles(u.x, u.y, lx, ly)) {
      // a wall in the way stops a ground-level throw short
      if (!level && !u.level && this.map.height(p.x, p.y) >= FULL) break;
      last = { x: p.x, y: p.y };
    }
    if (level || u.level) last = { x: lx, y: ly };
    await this.emit({ type: 'grenade', unitId: u.id, from: { x: u.x, y: u.y, level: u.level }, to: { ...last, level } });
    await this.explode(last.x, last.y, level, u);
    await this.afterAction(u, this.refreshSight(), false);
    return true;
  }

  private async explode(cx: number, cy: number, level: number, by: Unit): Promise<void> {
    const R = 2.5;
    const h = level * ROOF_H + 1;
    this.noise(by, 28, { x: cx, y: cy });
    await this.emit({ type: 'explosion', x: cx, y: cy, level, radius: R });
    // work out who is caught before any cover is blown away
    const hurt: [Unit, number][] = [];
    for (const v of this.units) {
      if (!v.alive) continue;
      const d = Math.hypot(v.x - cx, v.y - cy);
      if (d > R || v.level !== level || rayBlocked(this.map, cx, cy, h, v.x, v.y, h)) continue;
      const dmg = (50 - 14 * d) * (v.stance === 'prone' ? 0.6 : 1) * randRange(this.rng, 0.8, 1.2);
      hurt.push([v, Math.round(dmg)]);
    }
    for (let y = cy - 2; y <= cy + 2; y++) {
      for (let x = cx - 2; x <= cx + 2; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (!level && d <= R && this.map.obj(x, y)) await this.damageObj(x, y, 75 - 22 * d);
      }
    }
    for (const [v, dmg] of hurt) if (v.alive) await this.damageUnit(v, by, dmg, 'torso', true);
  }

  private async damageObj(x: number, y: number, amount: number): Promise<void> {
    const kind = this.map.obj(x, y)?.kind;
    if (!kind) return;
    const destroyed = this.map.damageObj(x, y, amount);
    if (destroyed) this.refreshSight();
    await this.emit({ type: 'objHit', x, y, destroyed, kind: OBJ[kind].label });
  }

  private async damageUnit(t: Unit, by: Unit, amount: number, part: BodyPart, stray: boolean): Promise<void> {
    // armour takes its share and wears out doing it
    let armorBroke: string | null = null;
    const slot = part === 'torso' ? 'vest' : part === 'head' ? 'helmet' : null;
    const worn = slot && t[slot];
    if (slot && worn) {
      const soaked = amount * ITEMS[worn.id].protection! * (worn.qty / 100);
      amount -= soaked;
      worn.qty -= Math.ceil(soaked * 1.2);
      if (worn.qty <= 0) {
        armorBroke = ITEMS[worn.id].name;
        t[slot] = null;
      }
    }
    if (has(t, 'tough')) amount *= 0.85;
    amount = Math.max(1, Math.round(amount));
    t.hp = Math.max(0, t.hp - amount);
    t.bleed += Math.ceil(amount / 10);
    if (part === 'legs') t.legWounds++;
    t.ap = Math.max(0, t.ap - Math.floor(amount / 6) * (has(t, 'glassjaw') ? 2 : 1)); // getting shot costs you time
    changeMorale(t, -3);
    if (t.ai && t.ai.mode !== 'combat') {
      t.ai.mode = 'alert';
      t.ai.lastKnown = { x: by.x, y: by.y };
    }
    const reacts = t.hp === 0 ? this.kill(t, by) : [];
    await this.emit({ type: 'damage', unitId: t.id, byId: by.id, amount, part, killed: !t.alive, stray, armorBroke });
    for (const r of reacts) await this.emit(r);
    await this.checkEnd();
  }

  /** Marks a unit dead, drops what it carried, and works out how the squad takes it. */
  private kill(t: Unit, by: Unit | null): GameEvent[] {
    t.alive = false;
    t.bleed = 0;
    const key = this.pileKey(t.x, t.y, t.level);
    const pile = this.ground.get(key) ?? [];
    pile.push({ id: t.weapon.id, qty: t.ammo }, ...t.pack);
    for (const a of [t.vest, t.helmet]) if (a && a.qty >= 20) pile.push(a);
    this.ground.set(key, pile);
    t.pack = [];
    t.vest = t.helmet = null;
    this.refreshSight();

    if (by && by.side !== t.side) by.kills++;
    const reacts: GameEvent[] = [];
    for (const m of this.alive('player')) {
      if (t.side === 'player') {
        const liked = m.likes.includes(t.name);
        const disliked = m.dislikes.includes(t.name);
        changeMorale(m, (liked ? -25 : disliked ? -3 : -12) * (has(m, 'softhearted') ? 2 : 1));
        reacts.push({ type: 'react', unitId: m.id, kind: liked ? 'friendDown' : disliked ? 'rivalDown' : 'allyDown', aboutId: t.id });
      } else if (by && by.side === 'player') {
        if (m === by) changeMorale(m, 10);
        else if (!has(m, 'arrogant')) {
          changeMorale(m, m.likes.includes(by.name) ? 6 : 3);
          if (m.likes.includes(by.name)) reacts.push({ type: 'react', unitId: m.id, kind: 'friendKill', aboutId: by.id });
        }
      }
    }
    return reacts;
  }

  // ---------- gear ----------

  async doPickup(u: Unit, x: number, y: number, index: number): Promise<boolean> {
    const key = this.pileKey(x, y, u.level);
    const pile = this.ground.get(key);
    const it = pile?.[index];
    if (!pile || !it || u.ap < PICKUP_AP || Math.max(Math.abs(x - u.x), Math.abs(y - u.y)) > 1) return false;
    if (!addItem(u.pack, it)) return false;
    pile.splice(index, 1);
    if (!pile.length) this.ground.delete(key);
    u.ap -= PICKUP_AP;
    await this.emit({ type: 'gear', unitId: u.id, action: 'pickup', item: itemLabel(it) });
    return true;
  }

  async doDrop(u: Unit, index: number): Promise<boolean> {
    const it = u.pack[index];
    if (!it || u.ap < DROP_AP) return false;
    u.ap -= DROP_AP;
    u.pack.splice(index, 1);
    const i = this.pileKey(u.x, u.y, u.level);
    this.ground.set(i, [...(this.ground.get(i) ?? []), it]);
    await this.emit({ type: 'gear', unitId: u.id, action: 'drop', item: itemLabel(it) });
    return true;
  }

  /** Swaps a weapon or piece of armour from the pack with the one in use. */
  async doEquip(u: Unit, index: number): Promise<boolean> {
    const it = u.pack[index];
    if (!it) return false;
    const d = def(it);
    if (d.kind === 'weapon') {
      if (u.ap < SWAP_AP) return false;
      u.ap -= SWAP_AP;
      u.pack[index] = { id: u.weapon.id, qty: u.ammo };
      u.weapon = d.weapon!;
      u.ammo = it.qty;
    } else if (d.kind === 'vest' || d.kind === 'helmet') {
      if (u.ap < WEAR_AP) return false;
      u.ap -= WEAR_AP;
      const old = u[d.kind];
      if (old) u.pack[index] = old;
      else u.pack.splice(index, 1);
      u[d.kind] = it;
    } else return false;
    await this.emit({ type: 'gear', unitId: u.id, action: 'equip', item: d.name });
    return true;
  }

  /** Stops the bleeding and patches up a little of the damage, better in trained hands. */
  async doBandage(u: Unit, t: Unit): Promise<boolean> {
    const cost = aidCost(u);
    const uses = has(u, 'surgeon') ? 1 : 2;
    const close = Math.max(Math.abs(t.x - u.x), Math.abs(t.y - u.y)) <= 1 && t.level === u.level;
    if (!t.alive || t.side !== u.side || t.bleed <= 0 || !close || u.ap < cost || countKit(u) < uses) return false;
    u.ap -= cost;
    takeItem(u, 'medkit', uses);
    t.bleed = 0;
    const heal = Math.min(t.maxHp - t.hp, Math.round(u.stats.medical / 8));
    t.hp += heal;
    await this.emit({ type: 'gear', unitId: u.id, action: 'bandage', item: 'First aid kit', targetId: t.id, heal });
    return true;
  }

  // ---------- awareness ----------

  /** Recomputes who sees whom. Returns the [viewer, target] pairs that are new. */
  refreshSight(): [number, number][] {
    const old = this.sight;
    const next = new Map<number, Set<number>>();
    const pairs: [number, number][] = [];
    const seen: Record<Side, Set<number>> = { player: new Set(), enemy: new Set() };
    for (const v of this.units) {
      if (!v.alive) continue;
      const set = new Set<number>();
      const sight = this.sightOf(v);
      for (const t of this.units) {
        if (!t.alive || t.side === v.side || !canSee(this.map, v, t, sight)) continue;
        set.add(t.id);
        seen[v.side].add(t.id);
        if (!old.get(v.id)?.has(t.id)) pairs.push([v.id, t.id]);
      }
      next.set(v.id, set);
    }
    for (const side of ['player', 'enemy'] as Side[]) {
      for (const id of seen[side]) if (!this.seen[side].has(id)) this.newSeen[side].push(id);
    }
    this.sight = next;
    this.seen = seen;

    this.visible.fill(0);
    for (const u of this.alive('player')) markVisibleTiles(this.map, u, this.visible, this.sightOf(u));
    for (let i = 0; i < this.visible.length; i++) {
      if (!this.visible[i]) continue;
      this.explored[i] = 1;
      const b = this.map.roof[i];
      if (b && !this.knownRoofs.has(b)) {
        // seeing any part of a building is enough to know its outline: walls, windows and doorways
        this.knownRoofs.add(b);
        const { w, h, roof } = this.map;
        for (let j = 0; j < roof.length; j++) {
          if (roof[j] !== b) continue;
          const x = j % w;
          const y = (j - x) / w;
          const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h || roof[j + dx + dy * w] !== b);
          if (edge) this.explored[j] = 1;
        }
      }
    }

    for (const e of this.units) {
      if (e.side !== 'enemy') continue;
      const ghost = this.ghosts.get(e.id);
      if (!e.alive) this.ghosts.delete(e.id);
      else if (seen.player.has(e.id)) this.ghosts.set(e.id, { x: e.x, y: e.y });
      else if (ghost && this.visible[this.map.idx(ghost.x, ghost.y)]) this.ghosts.delete(e.id);
    }
    return pairs;
  }

  /** Enemies who see a merc go to combat and shout; anyone in earshot of the shout comes looking. */
  private updateAwareness() {
    if (!this.seen.enemy.size) return;
    const enemies = this.alive('enemy').filter((e) => e.ai);
    const spotters = enemies.filter((e) => this.sight.get(e.id)?.size);
    for (const e of spotters) {
      const t = this.unit([...this.sight.get(e.id)!][0]);
      e.ai!.mode = 'combat';
      e.ai!.lastKnown = { x: t.x, y: t.y };
    }
    for (const e of enemies) {
      if (spotters.includes(e)) continue;
      const caller = spotters.find((s) => Math.hypot(s.x - e.x, s.y - e.y) <= SHOUT_RANGE);
      if (!caller) continue;
      if (e.ai!.mode === 'idle') e.ai!.mode = 'alert';
      e.ai!.lastKnown = { ...caller.ai!.lastKnown! };
    }
  }

  private noise(by: Unit, loud: number, at: Point = by) {
    if (by.side === 'player') {
      for (const e of this.alive('enemy')) {
        if (!e.ai || e.ai.mode === 'combat' || Math.hypot(e.x - at.x, e.y - at.y) > loud) continue;
        e.ai.mode = 'alert';
        e.ai.lastKnown = { x: by.x, y: by.y };
      }
    } else if (!this.seen.player.has(by.id)) {
      void this.emit({ type: 'noise', x: at.x, y: at.y });
    }
  }

  private interruptScore(u: Unit): number {
    return u.stats.level + u.stats.agility / 20 + randInt(this.rng, 10) + (has(u, 'alert') ? 3 : 0);
  }

  /**
   * Runs after anything that can change who sees whom.
   * An opponent who gains sight of the acting unit may win an interrupt and act
   * immediately with whatever AP they held back from their own turn.
   */
  private async afterAction(actor: Unit, pairs: [number, number][], allowInterrupt: boolean): Promise<MoveResult | null> {
    let result: MoveResult | null = null;
    const spotted = this.newSeen.player;
    this.newSeen = { player: [], enemy: [] };
    for (const id of spotted) {
      const by = pairs.find(([, t]) => t === id)?.[0] ?? actor.id;
      await this.emit({ type: 'spotted', unitId: id, byId: by });
      if (actor.side === 'player') result = 'spotted';
    }
    if (pairs.some(([v]) => v === actor.id)) result = 'spotted';

    const winners: number[] = [];
    if (allowInterrupt && !this.interrupt && actor.alive && !this.over) {
      for (const [v, t] of pairs) {
        if (t !== actor.id) continue;
        const o = this.unit(v);
        if (!o.alive || o.side === actor.side || o.ammo <= 0 || o.ap < o.weapon.apSingle) continue;
        // the one already watching has the edge, unless he had no idea anyone was out there
        const edge = o.ai ? (o.ai.mode === 'idle' ? -2 : 1) : 2;
        if (this.interruptScore(o) + edge > this.interruptScore(actor)) winners.push(o.id);
      }
    }
    this.updateAwareness();
    if (winners.length) {
      await this.runInterrupt(this.unit(winners[0]).side, winners, actor);
      return 'interrupted';
    }
    return result;
  }

  private async runInterrupt(side: Side, ids: number[], against: Unit): Promise<void> {
    this.interrupt = { side, unitIds: ids };
    await this.emit({ type: 'interrupt', side, unitIds: ids, againstId: against.id });
    if (side === 'enemy') {
      await this.runAI(ids, true);
    } else if (!this.over) {
      // hand control to the player and wait for them to end the interrupt
      this.awaitingPlayer = true;
      this.busy = false;
      await new Promise<void>((r) => (this.resume = r));
      this.busy = true;
      this.awaitingPlayer = false;
    }
    this.interrupt = null;
    await this.emit({ type: 'interruptEnd', side });
  }

  private async runAI(ids: number[], isInterrupt: boolean): Promise<void> {
    for (const id of ids) {
      const u = this.unit(id);
      if (this.over) return;
      if (u.alive && u.ai) await runAIUnit(this, u, isInterrupt);
    }
  }

  private async checkEnd(): Promise<void> {
    if (this.over) return;
    const p = this.alive('player').length;
    const e = this.alive('enemy').length;
    // the squad does not fight on without the one who signed the contract
    const leaderDown = this.units.some((u) => u.side === 'player' && u.vip && !u.alive);
    if (p && e && !leaderDown) return;
    this.over = true;
    this.winner = p && !leaderDown ? 'player' : 'enemy';
    await this.emit({ type: 'end', winner: this.winner });
    const r = this.resume;
    this.resume = null;
    r?.();
  }

  private async emit(ev: GameEvent): Promise<void> {
    this.version++;
    if (this.onEvent) await this.onEvent(ev);
  }
}
