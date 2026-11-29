import { MercDef, MERCS } from '../data/mercs';
import type { Game, Scenario } from '../sim/game';
import { addItem, def as itemDef, itemLabel, ITEMS, sellValue, spareRounds } from '../sim/items';
import { Rand, randInt, RNG } from '../sim/rng';
import { makeUnit } from '../sim/scenario';
import { BOSS, Edge, enemyForce, generateBattle } from '../sim/sectorgen';
import { Item, Unit } from '../sim/types';
import { BRIEFING } from './ending';
import { CLINIC_COST, Local, LOCALS, localsAt, SHOPS } from './locals';
import { buildProfile, draftProblem, PROFILE_FEE, ProfileDraft } from './profile';
import { FORT, neighbours, route, sectorDef, START, WORLD } from './world';

export const START_CASH = 15000;
export const MAX_SQUAD = 6;
export const MILITIA_COST = 600;
export const MILITIA_HOURS = 8;
export const MILITIA_MAX = 12;
export const RESUPPLY_COST = 350;
export const TRAVEL_HOURS = 5;
/** Daily wage as a share of the signing fee. */
export const WAGE = 0.12;
/** What the mail order house adds for flying it in. */
export const MARKUP = 1.25;
export const DELIVERY_HOURS = 24;
/** The mail order catalogue. The gunsmith's back room is not in it. */
export const CATALOGUE = ['pistol', 'spistol', 'revolver', 'smg', 'sawnoff', 'shotgun', 'carbine', 'rifle', 'a9mm', 'a357', 'a556', 'a762', 'a12g', 'grenade', 'medkit', 'flak', 'helmet'];
export const orderPrice = (id: string) => Math.ceil((ITEMS[id].price * ITEMS[id].lot * MARKUP) / 5) * 5;
/** How much of something one purchase is: a loaded weapon, armour in new condition, or a lot of consumables. */
const lotOf = (id: string): Item => {
  const d = ITEMS[id];
  return { id, qty: d.kind === 'weapon' ? d.weapon!.magSize : d.kind === 'vest' || d.kind === 'helmet' ? 100 : d.lot };
};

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
  night: boolean;
  /** The column involved, when it is not a garrison. */
  groupId?: number;
}

export interface Mail {
  id: number;
  from: string;
  subject: string;
  body: string[];
  /** The campaign clock when it arrived. */
  when: string;
  read: boolean;
  /** Which laptop page it points the reader at, if any. */
  link?: 'self' | 'hire' | 'store';
}

/** A mail order on its way. */
export interface Shipment {
  id: number;
  to: string;
  /** The hour it lands. */
  due: number;
  items: Item[];
}

export interface BattleReport {
  outcome: 'won' | 'lost' | 'retreat';
  sector: string;
  lines: string[];
}

const feeOf = (name: string) => MERCS.find((m) => m.name === name)?.fee ?? 0;
/** What a merc costs per day. The player's own character draws nothing. */
export const wageOf = (name: string) => {
  const m = MERCS.find((x) => x.name === name);
  return m ? (m.wage ?? Math.round(m.fee * WAGE)) : 0;
};
export const isNight = (hour: number) => hour % 24 >= 20 || hour % 24 < 5;

/** Adds to a pile with no limit on its size, merging rounds, grenades and dressings. */
function pile(heap: Item[], it: Item) {
  const same = ['ammo', 'grenade', 'medkit'].includes(itemDef(it).kind) ? heap.find((p) => p.id === it.id) : undefined;
  if (same) same.qty += it.qty;
  else heap.push({ ...it });
}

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
  /** Why the contract ended, when it ended badly. */
  lostWhy = '';
  /** The player's own character, once the profile is on file. Stays on record if they die. */
  you: MercDef | null = null;
  mail: Mail[] = [];
  shipments: Shipment[] = [];
  /** Gear left lying in a sector you hold: delivered orders, and anything the squad put down. */
  stash: Record<string, Item[]> = {};
  private nextMail = 1;
  private nextShipment = 1;
  /** Locals the squad has spoken to, and whether their job is done. */
  locals: Record<string, 'met' | 'done'> = {};
  /** Extra daily income earned by doing people favours. */
  bonus: Record<string, number> = {};
  unlocked: string[] = [];
  arsenals: string[] = [];
  bossDead = false;
  battles = 0;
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
    this.send('Halden Valley Council', 'Your contract', [...BRIEFING, 'The cheque book is yours until the General is gone or the money is. Ilse Brandt, for the council.']);
    this.send('Halberd Register', 'Your account is open', ['Halberd keeps the books on freelance soldiers of good standing and bad reputation. Signing fee up front, wages at midnight, no refunds on either.', 'Our people join you at the Landing, or in any sector you hold.'], 'hire');
    this.send('Kessler & Daughter', 'Catalogue enclosed', [`Small arms, ammunition and protective wear, flown to the Landing or to any town you hold within ${DELIVERY_HOURS} hours of payment.`, 'We do not ask what it is for. We do ask that you do not send it back.'], 'store');
    this.send('S.E.L.F. Bureau', 'You are not yet on file', ['Our records show that you intend to command armed personnel in the Halden Valley without a Standard Evaluation for Licensed Freelancers on file. This is irregular.', `For a one-time fee of $${PROFILE_FEE.toLocaleString('en-US')} the Bureau will assess your aptitudes and temperament, issue your field kit, and add you to your own payroll, where you will draw no wage.`, 'The Bureau is obliged to point out that a contract held by a dead commander is void.'], 'self');
  }

  // ---------- reading the state ----------

  get day() {
    return Math.floor(this.hour / 24) + 1;
  }
  get clock() {
    return `Day ${this.day}, ${String(this.hour % 24).padStart(2, '0')}:00`;
  }
  income(): number {
    return WORLD.reduce((n, s) => n + (this.sectors[s.id].owner === 'player' ? s.income + (this.bonus[s.id] ?? 0) : 0), 0);
  }
  /** The file on anyone who has ever been on the team: a hired merc, or the player. */
  def(name: string): MercDef | undefined {
    return this.you?.name === name ? this.you : MERCS.find((m) => m.name === name);
  }
  /** The player's character, if they are on the team and breathing. */
  get leader(): Unit | undefined {
    return this.squad.find((u) => u.vip);
  }
  unread(): number {
    return this.mail.filter((m) => !m.read).length;
  }
  wages(): number {
    return this.squad.reduce((n, u) => n + wageOf(u.name), 0);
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
    if (m.locked && !this.unlocked.includes(m.id)) return 'Not for hire';
    if (this.squad.some((u) => u.name === m.name)) return 'Already on the team';
    if (this.squad.length >= MAX_SQUAD) return `The squad is full (${MAX_SQUAD})`;
    if (this.cash < m.fee) return 'Not enough money';
    if (!this.canHireHere()) return 'New hires can only join in a sector you hold';
    return null;
  }

  private send(from: string, subject: string, body: string[], link?: Mail['link']) {
    this.mail.push({ id: this.nextMail++, from, subject, body, when: this.clock, read: false, link });
  }
  readMail(id: number) {
    const m = this.mail.find((x) => x.id === id);
    if (m) m.read = true;
  }

  private note(text: string) {
    this.log.push(`${this.clock} · ${text}`);
    if (this.log.length > 60) this.log.shift();
  }
  private scout() {
    this.meetLocals();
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
    this.note(`${m.name} signs on for $${m.fee.toLocaleString('en-US')}, then $${wageOf(m.name)} a day.`);
    this.scout();
    return true;
  }

  /** Why the profile cannot be filed as it stands, if it cannot. */
  profileProblem(d: ProfileDraft): string | null {
    if (this.you) return 'Your file is already closed to changes';
    const bad = draftProblem(d);
    if (bad) return bad;
    if (this.squad.length >= MAX_SQUAD) return `The squad is full (${MAX_SQUAD})`;
    if (this.cash < PROFILE_FEE) return 'Not enough money for the fee';
    if (!this.canHireHere()) return 'You can only join the squad in a sector you hold';
    return null;
  }

  /** Files the profile and puts the player on the team. One per contract. */
  enlist(d: ProfileDraft): boolean {
    if (this.pending || this.over || this.profileProblem(d)) return false;
    this.you = buildProfile(d);
    if (!this.squad.length) this.squadAt = this.cameFrom = START;
    this.cash -= PROFILE_FEE;
    this.squad.unshift(makeUnit(0, this.you.spec));
    this.note(`${this.you.fullName} is on file as "${this.you.name}" and takes the field in person.`);
    this.send('S.E.L.F. Bureau', 'Your evaluation', [`Thank you for your payment. ${this.you.fullName}, callsign ${this.you.name}, is now on file as a Licensed Freelancer, grade: Commander.`, 'Your assessment and field kit are attached to your personnel file. The Bureau does not accept appeals.', 'Please try not to die. The paperwork is considerable, and your contract does not survive you.']);
    this.scout();
    return true;
  }

  dismiss(name: string): boolean {
    const i = this.squad.findIndex((u) => u.name === name);
    if (i < 0 || this.pending || this.squad[i].vip) return false;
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
      this.pending = { sector: to, defend: false, enemies: s.garrison, tier: sectorDef(to).tier, entry: arrivalEdge(from, to), night: isNight(this.hour) };
      this.note(`The squad reaches ${sectorDef(to).name}. ${s.garrison} hostiles hold it.`);
    } else if (column) {
      this.pending = { sector: to, defend: false, enemies: column.size, tier: column.tier, entry: arrivalEdge(from, to), groupId: column.id, night: isNight(this.hour) };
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
  /** Rests until the given hour of the day next comes round. */
  waitUntil(hourOfDay: number) {
    this.wait(((hourOfDay - (this.hour % 24) + 23) % 24) + 1);
  }

  // ---------- people ----------

  /** Locals speak up once the squad holds their sector, or is standing in it unopposed. */
  private meetLocals() {
    for (const l of LOCALS) {
      const s = this.sectors[l.sector];
      const here = this.squad.length > 0 && this.squadAt === l.sector && s.owner !== 'enemy';
      if (this.locals[l.id] || !(s.owner === 'player' || here)) continue;
      this.locals[l.id] = l.job ? 'met' : 'done';
      this.note(`${l.name}, ${l.role.toLowerCase()}, wants a word.`);
    }
    this.checkJobs();
  }

  /** Locals the player can talk to in a sector right now. */
  localsIn(sector: string): Local[] {
    return localsAt(sector).filter((l) => this.locals[l.id]);
  }
  openJobs(): Local[] {
    return LOCALS.filter((l) => this.locals[l.id] === 'met');
  }

  private checkJobs() {
    for (const l of this.openJobs()) if (l.job!.hold && this.sectors[l.job!.hold].owner === 'player') this.completeJob(l);
  }

  canPay(id: string): string | null {
    const l = LOCALS.find((x) => x.id === id)!;
    if (this.locals[id] !== 'met' || !l.job?.pay) return 'Nothing to pay for';
    if (this.squadAt !== l.sector || !this.squad.length) return `The squad has to be at ${sectorDef(l.sector).name}`;
    if (this.cash < l.job.pay) return 'Not enough money';
    return null;
  }
  payLocal(id: string): boolean {
    if (this.pending || this.over || this.canPay(id)) return false;
    const l = LOCALS.find((x) => x.id === id)!;
    this.cash -= l.job!.pay!;
    this.completeJob(l);
    return true;
  }

  private completeJob(l: Local) {
    const r = l.job!.reward;
    this.locals[l.id] = 'done';
    if (r.cash) this.cash += r.cash;
    if (r.income) this.bonus[r.income.sector] = (this.bonus[r.income.sector] ?? 0) + r.income.amount;
    if (r.recruit) {
      this.unlocked.push(r.recruit);
      const m = MERCS.find((x) => x.id === r.recruit)!;
      this.send('Halberd Register', `New listing: ${m.fullName}`, [`${m.fullName}, known as ${m.name}, ${m.role.toLowerCase()}, of ${m.from}, has asked to be listed and to be offered to you first.`, m.bio], 'hire');
    }
    if (r.arsenal) this.arsenals.push(r.arsenal);
    if (r.weakenFort && this.sectors[FORT].owner === 'enemy') this.sectors[FORT].garrison = Math.max(4, this.sectors[FORT].garrison - r.weakenFort);
    this.note(`${l.job!.title}: done. ${l.job!.rewardText}.`);
  }

  canClinic(): string | null {
    if (this.squadAt !== 'A2' || this.sectors.A2.owner !== 'player') return 'The clinic is in Sant Aldo, once you hold it';
    if (!this.squad.some((u) => u.hp < u.maxHp)) return 'Nobody is hurt';
    if (this.cash < CLINIC_COST) return 'Not enough money';
    return null;
  }
  /** A day in the sisters' care puts everyone back on their feet. */
  clinic(): boolean {
    if (this.pending || this.over || this.canClinic()) return false;
    this.cash -= CLINIC_COST;
    this.advance(12, 1);
    for (const u of this.squad) {
      u.hp = u.maxHp;
      u.legWounds = 0;
    }
    this.note('Twelve hours with Sister Amara. Everyone is patched up.');
    return true;
  }

  // ---------- shops ----------

  /** What can be bought where the squad is standing, if anything. */
  shop(): { keeper: string; stock: string[] } | null {
    const s = SHOPS[this.squadAt];
    if (!s || this.sectors[this.squadAt].owner !== 'player' || !this.squad.length) return null;
    return { keeper: s.keeper, stock: [...s.stock, ...(this.arsenals.includes(this.squadAt) ? (s.arsenal ?? []) : [])] };
  }
  buy(mercName: string, itemId: string): boolean {
    const u = this.squad.find((x) => x.name === mercName);
    const d = ITEMS[itemId];
    if (this.pending || !u || !d || !this.shop()?.stock.includes(itemId)) return false;
    const cost = d.price * d.lot;
    if (this.cash < cost || !addItem(u.pack, lotOf(itemId))) return false;
    this.cash -= cost;
    return true;
  }

  // ---------- mail order and stores ----------

  /** Where an order can be flown to: the Landing, or any town you hold. */
  destinations(): string[] {
    return WORLD.filter((s) => s.id === START || (s.kind === 'town' && this.sectors[s.id].owner === 'player')).map((s) => s.id);
  }
  /** Pays for one lot from the catalogue. Everything ordered in the same hour for the same place travels together. */
  order(itemId: string, to: string): boolean {
    if (this.pending || this.over || !CATALOGUE.includes(itemId) || !this.destinations().includes(to)) return false;
    const cost = orderPrice(itemId);
    if (this.cash < cost) return false;
    this.cash -= cost;
    const due = this.hour + DELIVERY_HOURS;
    let sh = this.shipments.find((x) => x.to === to && x.due === due);
    if (!sh) this.shipments.push((sh = { id: this.nextShipment++, to, due, items: [] }));
    pile(sh.items, lotOf(itemId));
    return true;
  }
  private deliver() {
    for (const sh of this.shipments.filter((x) => x.due <= this.hour)) {
      this.shipments.splice(this.shipments.indexOf(sh), 1);
      // a town that has fallen since cannot take a delivery: it goes to the Landing instead
      const to = this.destinations().includes(sh.to) ? sh.to : START;
      for (const it of sh.items) pile((this.stash[to] ??= []), it);
      const where = sectorDef(to).name;
      this.note(`A Kessler shipment has landed at ${where}.`);
      this.send('Kessler & Daughter', `Delivered: ${where}`, [`Your order is waiting at ${where}${to === sh.to ? '' : `, because ${sectorDef(sh.to).name} was not in a state to receive it`}:`, sh.items.map((it) => itemLabel(it)).join(', ') + '.', 'Bring the squad there and open the stores to hand it out.'], 'store');
    }
  }
  /** Whether the squad can leave things here and pick them up again. */
  canStore(): boolean {
    return this.squad.length > 0 && this.sectors[this.squadAt].owner === 'player';
  }
  stashHere(): Item[] {
    return this.canStore() ? (this.stash[this.squadAt] ?? []) : [];
  }
  /** Hands something from the stores to a merc. */
  take(mercName: string, index: number): boolean {
    const u = this.squad.find((x) => x.name === mercName);
    const heap = this.stashHere();
    if (this.pending || !u || !heap[index] || !addItem(u.pack, heap[index])) return false;
    heap.splice(index, 1);
    return true;
  }
  /** Leaves something from a pack in the stores, for someone else or for later. */
  stow(mercName: string, index: number): boolean {
    const u = this.squad.find((x) => x.name === mercName);
    if (this.pending || !u || !u.pack[index] || !this.canStore()) return false;
    pile((this.stash[this.squadAt] ??= []), u.pack[index]);
    u.pack.splice(index, 1);
    return true;
  }
  /** Between battles there is time to change weapons or armour properly. */
  equip(mercName: string, index: number): boolean {
    const u = this.squad.find((x) => x.name === mercName);
    const it = u?.pack[index];
    if (this.pending || !u || !it) return false;
    const d = ITEMS[it.id];
    if (d.kind === 'weapon') {
      u.pack[index] = { id: u.weapon.id, qty: u.ammo };
      u.weapon = d.weapon!;
      u.ammo = it.qty;
    } else if (d.kind === 'vest' || d.kind === 'helmet') {
      const old = u[d.kind];
      if (old) u.pack[index] = old;
      else u.pack.splice(index, 1);
      u[d.kind] = it;
    } else return false;
    return true;
  }
  sell(mercName: string, index: number): boolean {
    const u = this.squad.find((x) => x.name === mercName);
    if (this.pending || !u || !u.pack[index] || !this.shop()) return false;
    this.cash += sellValue(u.pack[index]);
    u.pack.splice(index, 1);
    return true;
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
      this.deliver();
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
    while (this.cash < 0 && this.squad.some((u) => !u.vip)) {
      // whoever costs the most walks first. You cannot walk out on yourself.
      const u = this.squad.filter((x) => !x.vip).sort((a, b) => feeOf(b.name) - feeOf(a.name))[0];
      this.squad.splice(this.squad.indexOf(u), 1);
      this.cash += wageOf(u.name);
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
        this.pending = { sector: next, defend: true, enemies: size, tier: g.tier, entry: arrivalEdge(from, next), groupId: g.id, night: isNight(this.hour) };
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
      delete this.stash[id];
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
      enemies: enemyForce(p.enemies, p.tier, salt + this.hour, p.sector === FORT && !p.groupId && !this.bossDead),
      entry: p.entry,
      defend: p.defend,
      night: p.night,
    });
  }

  /** Folds the result of a finished battle back into the campaign. */
  finishBattle(g: Game): BattleReport {
    const p = this.pending!;
    this.pending = null;
    const s = this.sectors[p.sector];
    const d = sectorDef(p.sector);
    const lines: string[] = [];
    if (g.units.some((u) => u.name === BOSS && !u.alive)) this.bossDead = true;
    this.battles++;
    const left = g.alive('enemy').filter((u) => u.name !== BOSS).length;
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
        delete this.stash[p.sector];
        if (group) this.groups.splice(this.groups.indexOf(group), 1);
        lines.unshift(`${d.name} is lost.`);
      } else lines.unshift(outcome !== 'lost' ? `The squad pulls out of ${d.name}. ${left} hostiles remain.` : this.squad.length ? `The squad breaks and runs from ${d.name}.` : `The squad is wiped out at ${d.name}.`);
      if (this.squad.length) {
        const safe = [this.cameFrom, ...neighbours(p.sector)].find((n) => n !== p.sector && this.sectors[n].owner !== 'enemy' && !this.groups.some((x) => x.at === n));
        this.squadAt = safe ?? START;
      }
    }
    if (this.you && this.fallen.includes(this.you.name) && !this.over) {
      this.over = 'lost';
      this.lostWhy = `${this.you.fullName} is dead, and the contract was in that name. The council has nobody left to pay.`;
      lines.push('Your contract dies with you.');
    } else this.advance(2, 0);
    for (const l of lines) this.note(l);
    this.scout();
    this.checkJobs();
    this.checkLost();
    return { outcome, sector: p.sector, lines };
  }

  private checkLost() {
    if (this.over || this.squad.length) return;
    const cheapest = Math.min(...MERCS.filter((m) => !this.fallen.includes(m.name) && (!m.locked || this.unlocked.includes(m.id))).map((m) => m.fee), this.you ? Infinity : PROFILE_FEE);
    if (this.cash < cheapest) {
      this.over = 'lost';
      this.lostWhy = 'No mercs left, and no money to hire more.';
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
