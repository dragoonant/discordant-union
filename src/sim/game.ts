import { runAIUnit } from './ai';
import { hitChance, lineOfFire, PART_MULT, shotCost, ShotOpts } from './combat';
import { canSee, lineTiles, markVisibleTiles, rayBlocked } from './los';
import { FULL, GameMap, OBJ } from './map';
import { stepCost } from './path';
import { Rand, randInt, randRange, RNG } from './rng';
import { BodyPart, facingTo, GameEvent, MoveResult, Point, Side, Stance, Unit } from './types';

export interface Scenario {
  name: string;
  map: GameMap;
  units: Unit[];
}

export const GRENADE_AP = 8;
export const GRENADE_RANGE = 9;
export const STANCE_AP = 2;
/** How far a shouted warning carries between enemies. */
export const SHOUT_RANGE = 10;
const STANCE_ORDER: Stance[] = ['stand', 'crouch', 'prone'];

export function maxAp(u: Unit): number {
  const base = 10 + u.stats.agility / 10 + u.stats.dexterity / 20 + u.stats.level;
  const hurt = 0.5 + (0.5 * u.hp) / u.maxHp;
  return Math.max(6, Math.round(base * hurt) - 2 * u.legWounds);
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
  onEvent?: (ev: GameEvent) => void | Promise<void>;
  private resume: (() => void) | null = null;

  constructor(scn: Scenario, rng: Rand | number = 1) {
    this.map = scn.map;
    this.units = scn.units;
    this.name = scn.name;
    this.rng = typeof rng === 'number' ? new RNG(rng) : rng;
    this.visible = new Uint8Array(this.map.w * this.map.h);
    this.explored = new Uint8Array(this.map.w * this.map.h);
    for (const u of this.units) u.ap = maxAp(u);
    this.refreshSight();
    this.newSeen = { player: [], enemy: [] }; // whoever is in view at the start is not news
    this.updateAwareness();
  }

  // ---------- queries ----------

  unit(id: number): Unit {
    return this.units[id];
  }
  unitAt(x: number, y: number): Unit | undefined {
    return this.units.find((u) => u.alive && u.x === x && u.y === y);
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
  cmdMove(u: Unit, path: Point[]) {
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
      for (const u of this.alive('enemy')) u.ap = maxAp(u);
      await this.emit({ type: 'turn', side: 'enemy', turn: this.turn });
      await this.runAI(
        this.alive('enemy').map((u) => u.id),
        false,
      );
      if (this.over) return;
      this.active = 'player';
      this.turn++;
      for (const u of this.alive('player')) u.ap = maxAp(u);
      await this.emit({ type: 'turn', side: 'player', turn: this.turn });
    } finally {
      this.busy = false;
    }
  }

  // ---------- actions (shared by player commands and the AI) ----------

  async doMove(u: Unit, path: Point[]): Promise<MoveResult> {
    for (const p of path) {
      if (!u.alive || this.over) return 'stopped';
      if (this.map.blocksMove(p.x, p.y) || this.unitAt(p.x, p.y)) return 'blocked';
      const c = stepCost(this.map, u.stance, u.x, u.y, p.x, p.y);
      if (u.ap < c) return 'noap';
      const from = { x: u.x, y: u.y };
      u.facing = facingTo(p.x - u.x, p.y - u.y);
      u.x = p.x;
      u.y = p.y;
      u.ap -= c;
      const pairs = this.refreshSight();
      await this.emit({ type: 'move', unitId: u.id, from, to: { x: p.x, y: p.y } });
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
    if (u.mags <= 0 || u.ammo >= u.weapon.magSize || u.ap < u.weapon.apReload) return false;
    u.ap -= u.weapon.apReload;
    u.mags--;
    u.ammo = u.weapon.magSize;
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
      const from = { x: u.x, y: u.y };
      if (this.rng.next() * 100 < calc.chance) {
        await this.emit({ type: 'shot', shooterId: u.id, from, to: { x: t.x, y: t.y }, hit: true });
        const dmg = Math.round(w.damage * randRange(this.rng, 0.75, 1.25) * PART_MULT[o.part]);
        await this.damageUnit(t, u, dmg, o.part, false);
      } else {
        await this.strayBullet(u, t);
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
    for (const p of lineTiles(u.x, u.y, ex, ey)) {
      if (!this.map.inBounds(p.x, p.y)) break;
      end = { x: p.x, y: p.y };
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
    await this.emit({ type: 'shot', shooterId: u.id, from: { x: u.x, y: u.y }, to: end, hit: false });
    if (hitObj) await this.damageObj(hitObj.x, hitObj.y, w.damage);
    if (victim) await this.damageUnit(victim, u, Math.round(w.damage * randRange(this.rng, 0.6, 1.1)), 'torso', true);
  }

  async doGrenade(u: Unit, tx: number, ty: number): Promise<boolean> {
    const dist = Math.hypot(tx - u.x, ty - u.y);
    if (u.grenades <= 0 || u.ap < GRENADE_AP || dist > GRENADE_RANGE || dist < 1 || !this.map.inBounds(tx, ty)) return false;
    u.ap -= GRENADE_AP;
    u.grenades--;
    u.facing = facingTo(tx - u.x, ty - u.y);
    let lx = tx;
    let ly = ty;
    const acc = Math.max(20, Math.min(95, 55 + u.stats.dexterity * 0.3 - dist * 3));
    if (this.rng.next() * 100 >= acc) {
      lx += randInt(this.rng, 3) - 1;
      ly += randInt(this.rng, 3) - 1;
    }
    // a wall in the way stops the throw short
    let last = { x: u.x, y: u.y };
    for (const p of lineTiles(u.x, u.y, lx, ly)) {
      if (this.map.height(p.x, p.y) >= FULL) break;
      last = { x: p.x, y: p.y };
    }
    await this.emit({ type: 'grenade', unitId: u.id, from: { x: u.x, y: u.y }, to: last });
    await this.explode(last.x, last.y, u);
    await this.afterAction(u, this.refreshSight(), false);
    return true;
  }

  private async explode(cx: number, cy: number, by: Unit): Promise<void> {
    const R = 2.5;
    this.noise(by, 28, { x: cx, y: cy });
    await this.emit({ type: 'explosion', x: cx, y: cy, radius: R });
    // work out who is caught before any cover is blown away
    const hurt: [Unit, number][] = [];
    for (const v of this.units) {
      if (!v.alive) continue;
      const d = Math.hypot(v.x - cx, v.y - cy);
      if (d > R || rayBlocked(this.map, cx, cy, 1, v.x, v.y, 1)) continue;
      const dmg = (50 - 14 * d) * (v.stance === 'prone' ? 0.6 : 1) * randRange(this.rng, 0.8, 1.2);
      hurt.push([v, Math.round(dmg)]);
    }
    for (let y = cy - 2; y <= cy + 2; y++) {
      for (let x = cx - 2; x <= cx + 2; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= R && this.map.obj(x, y)) await this.damageObj(x, y, 75 - 22 * d);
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
    if (part === 'torso') amount *= 1 - t.armor;
    amount = Math.max(1, Math.round(amount));
    t.hp = Math.max(0, t.hp - amount);
    if (part === 'legs') t.legWounds++;
    t.ap = Math.max(0, t.ap - Math.floor(amount / 6)); // getting shot costs you time
    if (t.hp === 0) t.alive = false;
    if (t.ai && t.alive && t.ai.mode !== 'combat') {
      t.ai.mode = 'alert';
      t.ai.lastKnown = { x: by.x, y: by.y };
    }
    if (!t.alive) this.refreshSight();
    await this.emit({ type: 'damage', unitId: t.id, byId: by.id, amount, part, killed: !t.alive, stray });
    await this.checkEnd();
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
      for (const t of this.units) {
        if (!t.alive || t.side === v.side || !canSee(this.map, v, t)) continue;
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
    for (const u of this.alive('player')) markVisibleTiles(this.map, u, this.visible);
    for (let i = 0; i < this.visible.length; i++) if (this.visible[i]) this.explored[i] = 1;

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
    return u.stats.level + u.stats.agility / 20 + randInt(this.rng, 10);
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
    if (p && e) return;
    this.over = true;
    this.winner = p ? 'player' : 'enemy';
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
