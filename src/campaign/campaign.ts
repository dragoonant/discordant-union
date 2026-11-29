import { MERCS } from '../data/mercs';
import type { Game, Scenario } from '../sim/game';
import { addItem, ITEMS, spareRounds } from '../sim/items';
import { Rand, randInt, RNG } from '../sim/rng';
import { makeUnit } from '../sim/scenario';
import { Edge, enemyForce, generateBattle } from '../sim/sectorgen';
import { Unit } from '../sim/types';
import { FORT, neighbours, route, sectorDef, START, WORLD } from './world';

export const START_CASH = 15000;
export const MAX_SQUAD = 4;
export const MILITIA_COST = 600;
export const MILITIA_HOURS = 8;
export const MILITIA_MAX = 12;
export const RESUPPLY_COST = 350;
export const TRAVEL_HOURS = 5;
/** Daily wage as a share of the signing fee. */
export const WAGE = 0.12;

export interface SectorState {
  owner: 'enemy' | 'player' | 'none';
  garrison: number;
  militia: number;
  /** The player has had eyes on it, so its strength is known. */
  scouted: boolean;
}

/** An enemy column on the move. */
export interface Group {
  id: number;
  at: string;
  path: string[];
  size: number;
  tier: number;
  /** Hours until it reaches the next sector on its path. */
  eta: number;
}

export interface PendingBattle {
  sector: string;
  defend: boolean;
  enemies: number;
  tier: number;
  entry: Edge;
  /** The column involved, when it is not a garrison. */
  groupId?: number;
}

export interface BattleReport {
  outcome: 'won' | 'lost' | 'retreat';
  sector: string;
  lines: string[];
}

const wage = (fee: number) => Math.round(fee * WAGE);
const feeOf = (name: string) => MERCS.find((m) => m.name === name)!.fee;

/** Which edge of the destination you arrive on when travelling between two neighbouring sectors. */
function arrivalEdge(from: string, to: string): Edge {
  const a = sectorDef(from);
  const b = sectorDef(to);
  return b.x > a.x ? 'W' : b.x < a.x ? 'E' : b.y > a.y ? 'N' : 'S';
}

/**
 * Everything that happens between battles: where the squad is, what time it is,
 * who holds which sector, what it earns and costs, and what the enemy is doing about it.
 */
export class Campaign {
  /** Hours since midnight on day one. */
  hour = 8;
  cash = START_CASH;
  squadAt = START;
  private cameFrom = START;
  squad: Unit[] = [];
  fallen: string[] = [];
  sectors: Record<string, SectorState> = {};
  groups: Group[] = [];
  log: string[] = [];
  pending: PendingBattle | null = null;
  over: 'won' | 'lost' | null = null;
  private nextGroup = 1;
  private healBank: Record<string, number> = {};
  private seed: number;
  private rng: Rand;

  constructor(seed = 1) {
    this.seed = seed;
    this.rng = new RNG(seed);
    for (const s of WORLD) this.sectors[s.id] = { owner: s.garrison ? 'enemy' : 'none', garrison: s.garrison, militia: 0, scouted: false };
    this.sectors[START].owner = 'player';
    this.scout();
    this.note('You land in the Halden Valley with a contract and a cheque book.');
  }

  // ---------- reading the state ----------

  get day() {
    return Math.floor(this.hour / 24) + 1;
  }
  get clock() {
    return `Day ${this.day}, ${String(this.hour % 24).padStart(2, '0')}:00`;
  }
  income(): number {
    return WORLD.reduce((n, s) => n + (this.sectors[s.id].owner === 'player' ? s.income : 0), 0);
  }
  wages(): number {
    return this.squad.reduce((n, u) => n + wage(feeOf(u.name)), 0);
  }
  /** Can the squad's strength be read on the map? */
  known(id: string): boolean {
    return this.sectors[id].scouted;
  }
  groupsVisible(): Group[] {
    return this.groups.filter((g) => g.at === this.squadAt || neighbours(g.at).some((n) => n === this.squadAt || this.sectors[n].owner === 'player') || this.sectors[g.at].owner === 'player');
  }
  canHireHere(): boolean {
    return !this.squad.length || this.sectors[this.squadAt].owner === 'player';
  }
  hireProblem(id: string): string | null {
    const m = MERCS.find((x) => x.id === id)!;
    if (this.fallen.includes(m.name)) return 'Killed in action';
    if (this.squad.some((u) => u.name === m.name)) return 'Already on the team';
    if (this.squad.length >= MAX_SQUAD) return `The squad is full (${MAX_SQUAD})`;
    if (this.cash < m.fee) return 'Not enough money';
    if (!this.canHireHere()) return 'New hires can only join in a sector you hold';
    return null;
  }

  private note(text: string) {
    this.log.push(`${this.clock} · ${text}`);
    if (this.log.length > 60) this.log.shift();
  }
  private scout() {
    for (const id of [this.squadAt, ...neighbours(this.squadAt)]) this.sectors[id].scouted = true;
    for (const s of WORLD) if (this.sectors[s.id].owner === 'player') for (const n of [s.id, ...neighbours(s.id)]) this.sectors[n].scouted = true;
  }

  // ---------- things the player does ----------

  hire(id: string): boolean {
    if (this.pending || this.over || this.hireProblem(id)) return false;
    const m = MERCS.find((x) => x.id === id)!;
    if (!this.squad.length) this.squadAt = this.cameFrom = START; // a fresh team starts over at the Landing
    this.cash -= m.fee;
    this.squad.push(makeUnit(this.squad.length, m.spec));
    this.note(`${m.name} signs on for $${m.fee.toLocaleString('en-US')}, then $${wage(m.fee)} a day.`);
    this.scout();
    return true;
  }

  dismiss(name: string): boolean {
    const i = this.squad.findIndex((u) => u.name === name);
    if (i < 0 || this.pending) return false;
    this.squad.splice(i, 1);
    this.note(`${name} is paid off and leaves the valley.`);
    this.checkLost();
    return true;
  }

  canTravel(to: string): boolean {
    return !this.pending && !this.over && this.squad.length > 0 && neighbours(this.squadAt).includes(to);
  }

  /** Marches the squad to a neighbouring sector. Walking into the enemy starts a battle. */
  travel(to: string): boolean {
    if (!this.canTravel(to)) return false;
    const from = this.squadAt;
    this.advance(TRAVEL_HOURS, 0.25);
    if (this.pending || this.over) return true; // something caught the squad before it set off
    this.cameFrom = from;
    this.squadAt = to;
    this.scout();
    const s = this.sectors[to];
    const column = this.groups.find((g) => g.at === to);
    if (s.owner === 'enemy' && s.garrison > 0) {
      this.pending = { sector: to, defend: false, enemies: s.garrison, tier: sectorDef(to).tier, entry: arrivalEdge(from, to) };
      this.note(`The squad reaches ${sectorDef(to).name}. ${s.garrison} hostiles hold it.`);
    } else if (column) {
      this.pending = { sector: to, defend: false, enemies: column.size, tier: column.tier, entry: arrivalEdge(from, to), groupId: column.id };
      this.note(`The squad runs into an enemy column at ${sectorDef(to).name}.`);
    } else {
      if (s.owner === 'enemy') {
        // an abandoned post is there for the taking
        s.owner = sectorDef(to).income ? 'player' : 'none';
        s.garrison = 0;
      }
      this.note(`The squad reaches ${sectorDef(to).name}.`);
    }
    return true;
  }

  wait(hours: number) {
    if (this.pending || this.over) return;
    this.advance(hours, 1);
  }

  canTrain(): string | null {
    const s = this.sectors[this.squadAt];
    if (!this.squad.length) return 'No one to do the training';
    if (s.owner !== 'player' || !sectorDef(this.squadAt).income) return 'Militia can only be raised in a town, mine or depot you hold';
    if (s.militia >= MILITIA_MAX) return 'This sector has all the militia it can support';
    if (this.cash < MILITIA_COST) return 'Not enough money';
    return null;
  }
  trainMilitia(): boolean {
    if (this.pending || this.over || this.canTrain()) return false;
    const s = this.sectors[this.squadAt];
    this.cash -= MILITIA_COST;
    this.advance(MILITIA_HOURS, 0.5);
    s.militia = Math.min(MILITIA_MAX, s.militia + 4);
    this.note(`Militia trained at ${sectorDef(this.squadAt).name}: ${s.militia} now stand guard.`);
    return true;
  }

  canResupply(): string | null {
    if (!this.squad.length) return 'No squad';
    if (this.sectors[this.squadAt].owner !== 'player') return 'Supplies only reach sectors you hold';
    if (this.cash < RESUPPLY_COST) return 'Not enough money';
    return null;
  }
  /** Tops everyone up to a sensible load of ammunition for the weapon in hand, plus dressings. */
  resupply(): boolean {
    if (this.pending || this.over || this.canResupply()) return false;
    this.cash -= RESUPPLY_COST;
    for (const u of this.squad) {
      u.ammo = u.weapon.magSize;
      const want = Math.max(u.weapon.magSize * 3, 18);
      const ammo = Object.values(ITEMS).find((d) => d.kind === 'ammo' && d.caliber === u.weapon.caliber)!;
      if (spareRounds(u) < want) addItem(u.pack, { id: ammo.id, qty: want - spareRounds(u) });
      const kits = u.pack.reduce((n, p) => n + (p.id === 'medkit' ? p.qty : 0), 0);
      const wantKits = u.traits.includes('surgeon') ? 10 : 3;
      if (kits < wantKits) addItem(u.pack, { id: 'medkit', qty: wantKits - kits });
    }
    this.note('The squad draws ammunition and dressings.');
    return true;
  }

  // ---------- time ----------

  private advance(hours: number, rest: number) {
    for (let h = 0; h < hours && !this.pending && !this.over; h++) {
      this.hour++;
      this.heal(rest);
      if (this.hour % 24 === 0) this.payday();
      if (this.hour % 24 === 6) this.enemyPlans();
      this.moveGroups();
    }
  }

  private heal(rest: number) {
    const medic = Math.max(0, ...this.squad.map((u) => u.stats.medical)) >= 60;
    const held = this.sectors[this.squadAt].owner === 'player';
    for (const u of this.squad) {
      u.bleed = 0;
      u.morale += Math.sign(60 - u.morale);
      if (u.hp >= u.maxHp) continue;
      const bank = (this.healBank[u.name] ?? 0) + 0.6 * rest * (medic ? 2 : 1) * (held ? 1.5 : 1);
      const whole = Math.floor(bank);
      this.healBank[u.name] = bank - whole;
      u.hp = Math.min(u.maxHp, u.hp + whole);
      if (u.hp === u.maxHp) u.legWounds = 0;
    }
  }

  private payday() {
    const inc = this.income();
    const owed = this.wages();
    this.cash += inc - owed;
    this.note(`Midnight accounts: +$${inc.toLocaleString('en-US')} income, -$${owed.toLocaleString('en-US')} wages.`);
    while (this.cash < 0 && this.squad.length) {
      // whoever costs the most walks first
      const u = [...this.squad].sort((a, b) => feeOf(b.name) - feeOf(a.name))[0];
      this.squad.splice(this.squad.indexOf(u), 1);
      this.cash += wage(feeOf(u.name));
      this.note(`${u.name} has not been paid and walks out.`);
    }
    this.cash = Math.max(0, this.cash);
    this.checkLost();
  }

  /** Each dawn the fort may send a column to take something back. */
  private enemyPlans() {
    const held = WORLD.filter((s) => this.sectors[s.id].owner === 'player' && s.id !== START && s.income > 0);
    if (this.day < 3 || !held.length || this.sectors[FORT].owner !== 'enemy' || this.groups.length >= 2) return;
    if (this.rng.next() > Math.min(0.7, 0.3 + 0.07 * held.length)) return;
    const target = held[randInt(this.rng, held.length)];
    const size = Math.min(8, 3 + Math.floor(this.day / 3));
    this.groups.push({ id: this.nextGroup++, at: FORT, path: route(FORT, target.id), size, tier: 2, eta: 6 });
    if (this.sectors[FORT].scouted && neighbours(FORT).some((n) => this.sectors[n].owner === 'player' || n === this.squadAt)) this.note('A column marches out of Fort Orsk.');
  }

  private moveGroups() {
    for (const g of [...this.groups]) {
      if (this.pending) return;
      if (--g.eta > 0) continue;
      const next = g.path.shift();
      if (!next) continue;
      const from = g.at;
      g.at = next;
      g.eta = 6;
      const s = this.sectors[next];
      const d = sectorDef(next);
      if (next === this.squadAt && this.squad.length) {
        let size = g.size;
        if (s.militia > 0) {
          // the militia fight on the outskirts before the column reaches the squad
          const stopped = Math.min(size - 1, Math.floor(s.militia / 2));
          const lost = Math.min(s.militia, Math.ceil(stopped * 0.75) + 1);
          size -= stopped;
          s.militia -= lost;
          this.note(`Militia at ${d.name} stop ${stopped} of the attackers and lose ${lost} doing it.`);
        }
        g.size = size;
        this.pending = { sector: next, defend: true, enemies: size, tier: g.tier, entry: arrivalEdge(from, next), groupId: g.id };
        this.note(`${size} hostiles attack the squad at ${d.name}!`);
        return;
      }
      if (s.owner === 'player' && next !== START) {
        this.autoResolve(g, next);
      } else if (!g.path.length) {
        // nothing left to retake: they dig in where they are, or go home
        if (s.owner === 'enemy') s.garrison += g.size;
        this.groups.splice(this.groups.indexOf(g), 1);
      }
    }
  }

  /** Militia against a column, with nobody watching. */
  private autoResolve(g: Group, id: string) {
    const s = this.sectors[id];
    const d = sectorDef(id);
    let m = s.militia;
    let a = g.size;
    while (m > 0 && a > 0) {
      if (this.rng.next() < 0.42) a--;
      if (a > 0 && this.rng.next() < 0.5) m--;
    }
    this.groups.splice(this.groups.indexOf(g), 1);
    if (a > 0) {
      this.note(s.militia ? `${d.name} has fallen. The militia were overrun.` : `${d.name} has fallen without a fight. Nobody was there to hold it.`);
      s.owner = 'enemy';
      s.garrison = a;
      s.militia = 0;
    } else {
      this.note(`The militia at ${d.name} beat off an attack, losing ${s.militia - m}.`);
      s.militia = m;
    }
    this.scout();
  }

  // ---------- battles ----------

  /** Builds the tactical battle for whatever is pending. */
  startBattle(): Scenario {
    const p = this.pending!;
    const d = sectorDef(p.sector);
    const salt = WORLD.indexOf(d) * 7919 + this.seed;
    return generateBattle({
      name: d.name,
      kind: d.kind,
      seed: salt,
      squad: this.squad.map((u) => structuredClone(u)),
      enemies: enemyForce(p.enemies, p.tier, salt + this.hour),
      entry: p.entry,
      defend: p.defend,
    });
  }

  /** Folds the result of a finished battle back into the campaign. */
  finishBattle(g: Game): BattleReport {
    const p = this.pending!;
    this.pending = null;
    const s = this.sectors[p.sector];
    const d = sectorDef(p.sector);
    const lines: string[] = [];
    const left = g.alive('enemy').length;
    const outcome: BattleReport['outcome'] = g.winner === 'player' ? 'won' : g.winner === 'enemy' ? 'lost' : 'retreat';
    const group = this.groups.find((x) => x.id === p.groupId);

    // bring the mercs home as the battle left them
    const before = this.squad;
    this.squad = [];
    for (const old of before) {
      const u = g.units.find((x) => x.side === 'player' && x.name === old.name)!;
      if (!u.alive) {
        this.fallen.push(u.name);
        lines.push(`${u.name} was killed.`);
        continue;
      }
      const gained = u.kills - old.kills;
      u.stats.marksmanship = Math.min(95, u.stats.marksmanship + gained);
      if (Math.floor(u.kills / 5) > Math.floor(old.kills / 5) && u.stats.level < 9) {
        u.stats.level++;
        lines.push(`${u.name} is now level ${u.stats.level}.`);
      }
      u.bleed = 0;
      u.stance = 'stand';
      u.level = 0;
      this.squad.push(u);
    }

    if (outcome === 'won') {
      if (group) this.groups.splice(this.groups.indexOf(group), 1);
      if (!p.defend && !p.groupId) {
        const found = p.enemies * 150;
        s.owner = 'player';
        s.garrison = 0;
        this.cash += found;
        lines.unshift(`${d.name} is yours.${d.income ? ` It pays $${d.income.toLocaleString('en-US')} a day.` : ''} $${found.toLocaleString('en-US')} found on the premises.`);
        if (p.sector === FORT) this.over = 'won';
      } else lines.unshift(p.defend ? `The attack on ${d.name} is beaten off.` : 'The column is destroyed.');
    } else {
      if (group) group.size = left;
      else s.garrison = left;
      if (p.defend && s.owner === 'player' && p.sector !== START) {
        // the attackers take what they came for
        s.owner = 'enemy';
        s.garrison = left;
        s.militia = 0;
        if (group) this.groups.splice(this.groups.indexOf(group), 1);
        lines.unshift(`${d.name} is lost.`);
      } else lines.unshift(outcome === 'lost' ? `The squad is wiped out at ${d.name}.` : `The squad pulls out of ${d.name}. ${left} hostiles remain.`);
      if (this.squad.length) {
        const safe = [this.cameFrom, ...neighbours(p.sector)].find((n) => n !== p.sector && this.sectors[n].owner !== 'enemy' && !this.groups.some((x) => x.at === n));
        this.squadAt = safe ?? START;
      }
    }
    this.advance(2, 0);
    for (const l of lines) this.note(l);
    this.scout();
    this.checkLost();
    return { outcome, sector: p.sector, lines };
  }

  private checkLost() {
    if (this.over || this.squad.length) return;
    const cheapest = Math.min(...MERCS.filter((m) => !this.fallen.includes(m.name)).map((m) => m.fee), Infinity);
    if (this.cash < cheapest) {
      this.over = 'lost';
      this.note('No mercs, and no money to hire any. The contract is over.');
    }
  }

  // ---------- saving ----------

  save(): string {
    return JSON.stringify(this);
  }
  static load(json: string): Campaign {
    const data = JSON.parse(json);
    const c = new Campaign(data.seed);
    Object.assign(c, data);
    const r = new RNG(1);
    Object.assign(r, data.rng);
    c.rng = r;
    for (const u of c.squad) {
      u.weapon = ITEMS[u.weapon.id].weapon!;
      u.level = 0;
    }
    return c;
  }
}
