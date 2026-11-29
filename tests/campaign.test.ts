import { describe, expect, it } from 'vitest';
import { Campaign, MILITIA_COST, START_CASH, WAGE } from '../src/campaign/campaign';
import { neighbours, route, WORLD } from '../src/campaign/world';
import { MERCS } from '../src/data/mercs';
import { Game } from '../src/sim/game';
import { findPath } from '../src/sim/path';
import { enemyForce, generateBattle, SectorKind } from '../src/sim/sectorgen';
import { makeUnit } from '../src/sim/scenario';

const team = (c: Campaign, ids = ['vega', 'brick', 'okafor', 'wren']) => ids.forEach((id) => expect(c.hire(id)).toBe(true));
const fee = (id: string) => MERCS.find((m) => m.id === id)!.fee;
/** Ends a battle by decree: the losing side simply drops dead. */
function decide(c: Campaign, winner: 'player' | 'enemy', alsoKill: string[] = []) {
  const g = new Game(c.startBattle(), 1);
  for (const u of g.units) if (u.side !== winner || alsoKill.includes(u.name)) u.alive = false;
  g.over = true;
  g.winner = winner;
  return c.finishBattle(g);
}

describe('battle maps', () => {
  const kinds: SectorKind[] = ['forest', 'farm', 'town', 'mine', 'depot', 'checkpoint', 'fort', 'camp'];
  it.each(kinds)('%s: everyone stands on open ground and the squad can reach the enemy', (kind) => {
    let lookouts = 0;
    for (const entry of ['W', 'E', 'N', 'S'] as const) {
      for (const defend of [false, true]) {
        const squad = MERCS.slice(0, 4).map((m, i) => makeUnit(i, m.spec));
        const scn = generateBattle({ name: kind, kind, seed: 5, squad, enemies: enemyForce(9, 3, 2), entry, defend });
        const g = new Game(scn, 1);
        expect(g.units.length).toBe(13);
        const spots = new Set(g.units.map((u) => g.map.idx(u.x, u.y) + u.level * 10000));
        expect(spots.size).toBe(13);
        for (const u of g.units) expect(u.level ? g.map.roofAt(u.x, u.y) > 0 : !g.map.blocksMove(u.x, u.y)).toBe(true);
        g.units.forEach((u, i) => expect(u.id).toBe(i));
        const reachable = g.alive('enemy').filter((e) => e.level ? findPath(g, g.units[0], e.x, e.y, false, 1) || g.unitAt(e.x, e.y, 1) : [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => findPath(g, g.units[0], e.x + dx, e.y + dy)));
        expect(reachable.length).toBeGreaterThanOrEqual(8);
        if (!defend && kind !== 'forest' && kind !== 'camp') lookouts += g.units.filter((u) => u.level).length;
        if (!defend) expect(g.seen.enemy.size).toBe(0); // nobody starts in plain view of the garrison
      }
    }
    if (kind !== 'forest' && kind !== 'camp') expect(lookouts).toBeGreaterThan(0); // someone is posted on a roof
  });
});

describe('campaign', () => {
  it('knows the map', () => {
    expect(WORLD.length).toBe(20);
    expect(neighbours('A4').sort()).toEqual(['A3', 'B4']);
    expect(route('E1', 'A2')).toHaveLength(5);
  });

  it('hiring costs the fee and wages come due at midnight', () => {
    const c = new Campaign(1);
    team(c);
    const paid = fee('vega') + fee('brick') + fee('okafor') + fee('wren');
    expect(c.cash).toBe(START_CASH - paid);
    expect(c.hireProblem('pike')).toMatch(/full/);
    expect(c.wages()).toBe(Math.round(fee('vega') * WAGE) + Math.round(fee('brick') * WAGE) + Math.round(fee('okafor') * WAGE) + Math.round(fee('wren') * WAGE));
    const before = c.cash;
    c.wait(16); // 08:00 to midnight
    expect(c.cash).toBe(before - c.wages());
  });

  it('walking into a garrison starts a battle, and winning it takes the sector', () => {
    const c = new Campaign(1);
    team(c);
    expect(c.travel('B4')).toBe(true);
    expect(c.pending).toBeNull();
    expect(c.travel('C4')).toBe(true);
    expect(c.pending).toMatchObject({ sector: 'C4', defend: false, enemies: 5, entry: 'W' });
    expect(c.travel('D4')).toBe(false); // not while a fight is waiting
    const cash = c.cash;
    const rep = decide(c, 'player', ['Wren']);
    expect(rep.outcome).toBe('won');
    expect(c.sectors.C4.owner).toBe('player');
    expect(c.cash).toBeGreaterThan(cash);
    expect(c.income()).toBe(600);
    expect(c.squad.map((u) => u.name)).toEqual(['Vega', 'Brick', 'Okafor']);
    expect(c.fallen).toEqual(['Wren']);
    expect(c.hireProblem('wren')).toMatch(/Killed/);
  });

  it('a retreat leaves the survivors of the garrison in place and sends the squad back', () => {
    const c = new Campaign(1);
    team(c);
    c.travel('A3');
    c.travel('B3');
    const g = new Game(c.startBattle(), 1);
    g.alive('enemy')[0].alive = false;
    expect(g.retreat()).toBe(true);
    const rep = c.finishBattle(g);
    expect(rep.outcome).toBe('retreat');
    expect(c.sectors.B3).toMatchObject({ owner: 'enemy', garrison: 3 });
    expect(c.squadAt).toBe('A3');
  });

  it('wounds heal with time, faster with a medic', () => {
    const rest = (ids: string[]) => {
      const c = new Campaign(1);
      team(c, ids);
      c.squad[0].hp = 20;
      c.wait(10);
      return c.squad[0].hp;
    };
    expect(rest(['vega'])).toBeGreaterThan(20);
    expect(rest(['vega', 'okafor'])).toBeGreaterThan(rest(['vega']));
  });

  it('militia hold a sector when the squad is away, and an empty one falls', () => {
    const play = (militia: boolean) => {
      const c = new Campaign(3);
      team(c);
      c.travel('B4');
      c.travel('C4');
      decide(c, 'player');
      if (militia) for (let i = 0; i < 3; i++) expect(c.trainMilitia()).toBe(true);
      c.travel('B4');
      c.groups.push({ id: 99, at: 'D4', path: ['C4'], size: 3, tier: 2, eta: 1 });
      c.wait(2);
      return c;
    };
    const held = play(true);
    expect(held.cash).toBeLessThan(START_CASH - MILITIA_COST * 3);
    const lost = play(false);
    expect(lost.sectors.C4.owner).toBe('enemy');
    expect(lost.sectors.C4.garrison).toBe(3);
    expect(held.groups.length + lost.groups.length).toBe(0);
    expect(held.log.some((l) => /militia/i.test(l))).toBe(true);
  });

  it('a column reaching the squad forces a defence', () => {
    const c = new Campaign(1);
    team(c);
    c.travel('B4');
    c.groups.push({ id: 7, at: 'C4', path: ['B4'], size: 4, tier: 2, eta: 1 });
    c.wait(3);
    expect(c.pending).toMatchObject({ sector: 'B4', defend: true, enemies: 4, entry: 'E' });
    const scn = c.startBattle();
    expect(scn.units.filter((u) => u.side === 'enemy').every((u) => u.ai!.mode === 'alert')).toBe(true);
    decide(c, 'player');
    expect(c.groups).toHaveLength(0);
  });

  it('the contract ends when nobody is left and nobody can be hired', () => {
    const c = new Campaign(1);
    team(c);
    c.cash = 0;
    c.travel('A3');
    c.travel('B3');
    decide(c, 'enemy');
    expect(c.squad).toHaveLength(0);
    expect(c.over).toBe('lost');
  });

  it('taking the fort wins', () => {
    const c = new Campaign(1);
    team(c);
    c.squadAt = 'D1';
    c.travel('E1');
    decide(c, 'player');
    expect(c.over).toBe('won');
  });

  it('survives a save and load', () => {
    const c = new Campaign(4);
    team(c);
    c.travel('B4');
    c.squad[0].hp = 33;
    const d = Campaign.load(c.save());
    expect(d.clock).toBe(c.clock);
    expect(d.squad[0].hp).toBe(33);
    expect(d.squad[0].weapon.id).toBe('rifle');
    expect(d.sectors).toEqual(c.sectors);
    c.wait(100);
    d.wait(100);
    expect(d.log).toEqual(c.log); // same dice after loading
    expect(d.travel('C4')).toBe(true);
  });
});
