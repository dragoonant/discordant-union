import { describe, expect, it } from 'vitest';
import { hitChance } from '../src/sim/combat';
import { Game, maxAp } from '../src/sim/game';
import { canSee, lineTiles } from '../src/sim/los';
import { CLIMB_DOWN, CLIMB_UP, findPath } from '../src/sim/path';
import { RNG } from '../src/sim/rng';
import { DEFAULT_SQUAD, MERCS } from '../src/data/mercs';
import { grenades, spareRounds } from '../src/sim/items';
import { createDepotScenario, WEAPONS } from '../src/sim/scenario';
import { changeMorale } from '../src/sim/traits';
import { GameEvent } from '../src/sim/types';
import { fixed, game, soldier, tick } from './helpers';

const open = (w = 12, h = 5) => Array.from({ length: h }, () => '.'.repeat(w));
const torso = { aim: 0, part: 'torso' as const, burst: false };
const squad = () => DEFAULT_SQUAD.map((id) => MERCS.find((m) => m.id === id)!.spec);

describe('line of sight', () => {
  it('walks every tile on a line', () => {
    expect(lineTiles(0, 0, 3, 0)).toEqual([{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }]);
    expect(lineTiles(0, 0, 2, 2).map((p) => [p.x, p.y])).toEqual([[1, 1], [2, 2]]);
  });

  it('is blocked by walls and limited to the vision cone', () => {
    const g = game(['.....#....', '..........'], [soldier(0, 'player', 1, 0), soldier(1, 'enemy', 8, 0), soldier(2, 'enemy', 8, 1)]);
    const [a, b, c] = g.units;
    expect(canSee(g.map, a, b)).toBe(false);
    expect(canSee(g.map, a, c)).toBe(true);
    a.facing = 6; // turn his back
    expect(canSee(g.map, a, c)).toBe(false);
  });

  it('lets low cover hide a prone man but not a standing one', () => {
    const g = game(['......s...'], [soldier(0, 'player', 0, 0), soldier(1, 'enemy', 7, 0)]);
    const [a, b] = g.units;
    expect(canSee(g.map, a, b)).toBe(true);
    b.stance = 'prone';
    expect(canSee(g.map, a, b)).toBe(false);
    expect(g.lineOfFire(a, b)).toBe(false);
  });

  it('keeps unseen enemies out of the player fog', () => {
    const g = game(['.....#....'], [soldier(0, 'player', 1, 0), soldier(1, 'enemy', 8, 0)]);
    expect(g.seen.player.size).toBe(0);
    expect(g.visible[g.map.idx(8, 0)]).toBe(0);
    expect(g.visible[g.map.idx(5, 0)]).toBe(1); // the wall itself is visible
  });
});

describe('movement', () => {
  it('paths around walls and charges more for crawling', () => {
    const g = game(['...#...', '...#...', '.......'], [soldier(0, 'player', 1, 0)]);
    const u = g.units[0];
    const standing = findPath(g, u, 5, 0)!;
    expect(standing.path.at(-1)).toMatchObject({ x: 5, y: 0 });
    expect(standing.path.every((p) => !g.map.blocksMove(p.x, p.y))).toBe(true);
    u.stance = 'prone';
    expect(findPath(g, u, 5, 0)!.cost).toBeGreaterThan(standing.cost);
  });

  it('spends AP per step and stops when it runs out', async () => {
    const g = game(open(), [soldier(0, 'player', 0, 0), soldier(1, 'enemy', 11, 4, { facing: 2 })]);
    const u = g.units[0];
    u.ap = 5;
    const r = await g.cmdMove(u, findPath(g, u, 6, 0)!.path);
    expect(r).toBe('noap');
    expect(u.x).toBe(2);
    expect(u.ap).toBe(1);
  });
});

describe('shooting', () => {
  it('shows a chance that falls with range and cover and rises with aim', () => {
    const g = game(open(20, 3), [soldier(0, 'player', 0, 1), soldier(1, 'enemy', 4, 1), soldier(2, 'enemy', 14, 1)]);
    const [s, near, far] = g.units;
    const a = hitChance(g, s, near, torso).chance;
    const b = hitChance(g, s, far, torso).chance;
    expect(a).toBeGreaterThan(b);
    expect(hitChance(g, s, far, { ...torso, aim: 3 }).chance).toBe(b + 18);
    g.map.put(13, 1, 'sandbag');
    const covered = hitChance(g, s, far, torso);
    expect(covered.chance).toBe(b - 10);
    expect(covered.mods.some((m) => m.label === 'Target behind cover')).toBe(true);
    // the itemised modifiers are the whole story
    expect(covered.mods.reduce((n, m) => n + m.value, 0)).toBe(covered.chance);
    // and the sandbags get their own say on a shot that was on target
    expect(covered.coverStop).toBe(23);
    expect(covered.coverLabel).toBe('sandbags');
    expect(covered.net).toBe(Math.round((covered.chance * 77) / 100));
  });

  it('screens more of a crouched target than a standing one, and never a standing head', () => {
    const g = game(['.............s..', '................'], [soldier(0, 'player', 0, 0), soldier(1, 'enemy', 14, 0), soldier(2, 'enemy', 14, 1)]);
    const [s, t, clear] = g.units;
    const stop = (part: 'head' | 'torso' | 'legs') => hitChance(g, s, t, { ...torso, part }).coverStop;
    expect([stop('head'), stop('torso'), stop('legs')]).toEqual([0, 23, 45]);
    t.stance = 'crouch';
    expect([stop('head'), stop('torso'), stop('legs')]).toEqual([23, 45, 45]);
    const open = hitChance(g, s, clear, torso);
    expect(open.coverStop).toBe(0);
    expect(open.net).toBe(open.chance);
  });

  it('lets cover stop a bullet that was on target', async () => {
    // first roll passes the to-hit check, second falls under the stop chance
    const g = game(['.....c..'], [soldier(0, 'player', 0, 0), soldier(1, 'enemy', 6, 0)], fixed(0, 0.1));
    const events: GameEvent[] = [];
    g.onEvent = (e) => void events.push(e);
    await g.cmdShoot(g.units[0], g.units[1], torso);
    expect(g.units[1].hp).toBe(60);
    expect(events.some((e) => e.type === 'shot' && !e.hit && e.to.x === 5)).toBe(true);
    expect(events.some((e) => e.type === 'objHit' && e.kind === 'crate')).toBe(true);
    expect(g.map.obj(5, 0)!.hp).toBeLessThan(40);
  });

  it('wounds through cover when the stop roll fails, and always on a standing head shot', async () => {
    const g = game(['.....c..'], [soldier(0, 'player', 0, 0), soldier(1, 'enemy', 6, 0)], fixed(0, 0.9, 0.5));
    await g.cmdShoot(g.units[0], g.units[1], torso);
    expect(g.units[1].hp).toBeLessThan(60);
    const h = game(['.....c..'], [soldier(0, 'player', 0, 0), soldier(1, 'enemy', 6, 0, { hp: 200 })], fixed(0));
    await h.cmdShoot(h.units[0], h.units[1], { ...torso, part: 'head' });
    expect(h.units[1].hp).toBeLessThan(200);
    expect(h.map.obj(5, 0)!.hp).toBe(40);
  });

  it('spends AP and ammo, and a hit can kill and end the fight', async () => {
    const g = game(open(), [soldier(0, 'player', 0, 0), soldier(1, 'enemy', 4, 0, { hp: 10 })], fixed(0));
    const events: GameEvent[] = [];
    g.onEvent = (e) => void events.push(e);
    const [s, t] = g.units;
    const ap = s.ap;
    expect(await g.cmdShoot(s, t, { ...torso, aim: 2 })).toBe(true);
    expect(s.ap).toBe(ap - WEAPONS.carbine.apSingle - 2);
    expect(s.ammo).toBe(WEAPONS.carbine.magSize - 1);
    expect(t.alive).toBe(false);
    expect(g.over && g.winner).toBe('player');
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['shot', 'damage', 'end']));
  });

  it('lets a miss fly on and chew up cover', async () => {
    const g = game(['........#...', '........#...', '........#...', '........#...', '........#...'], [soldier(0, 'player', 0, 2), soldier(1, 'enemy', 4, 2)], fixed(0.999, 0.5, 0.9));
    const events: GameEvent[] = [];
    g.onEvent = (e) => void events.push(e);
    await g.cmdShoot(g.units[0], g.units[1], torso);
    expect(g.units[1].hp).toBe(60);
    expect(events.some((e) => e.type === 'objHit' && e.kind === 'wall')).toBe(true);
  });

  it('refuses a shot with no line of fire', async () => {
    const g = game(['.....#....', '..........'], [soldier(0, 'player', 1, 0), soldier(1, 'enemy', 8, 0), soldier(2, 'player', 6, 1)]);
    expect(g.seen.player.has(1)).toBe(true); // the second merc spots him
    expect(hitChance(g, g.units[0], g.units[1], torso).blocked).toBe(true);
    expect(await g.cmdShoot(g.units[0], g.units[1], torso)).toBe(false);
  });

  it('grenades hurt what they land on and flatten weak cover', async () => {
    const g = game(open(12, 5), [soldier(0, 'player', 0, 2), soldier(1, 'enemy', 6, 2), soldier(2, 'enemy', 11, 4)], fixed(0, 0.5));
    g.map.put(6, 1, 'crate');
    await g.cmdGrenade(g.units[0], 6, 2);
    expect(g.units[1].hp).toBeLessThan(30);
    expect(g.map.obj(6, 1)).toBeNull();
    expect(g.units[2].hp).toBe(60);
  });
});

describe('interrupts', () => {
  const corridor = ['....#.....', '....#.....', '..........'];

  it('lets a waiting enemy fire on a merc who walks into view', async () => {
    // rolls: enemy interrupt 0.9 (high), merc 0.0 (low), then the shot hits
    const g = game(corridor, [soldier(0, 'player', 2, 0, { facing: 4 }), soldier(1, 'enemy', 7, 0, { facing: 5 })], fixed(0.9, 0, 0));
    const events: GameEvent[] = [];
    g.onEvent = (e) => void events.push(e);
    const [m, e] = g.units;
    expect(g.sight.get(1)!.has(0)).toBe(false);
    const r = await g.cmdMove(m, [{ x: 2, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }, { x: 5, y: 2 }]);
    expect(r).toBe('interrupted');
    expect(events.some((ev) => ev.type === 'interrupt' && ev.side === 'enemy')).toBe(true);
    expect(m.hp).toBeLessThan(60);
    expect(e.ap).toBeLessThan(maxAp(e));
    expect(g.interrupt).toBeNull();
    expect(g.busy).toBe(false);
  });

  it('pauses the enemy turn so the player can act, then resumes it', async () => {
    const g = game(corridor, [soldier(0, 'player', 7, 0, { facing: 5, level: 4 }), soldier(1, 'enemy', 2, 0, { facing: 4, hp: 200 })], new RNG(3));
    const [m, e] = g.units;
    e.ai!.mode = 'alert';
    e.ai!.lastKnown = { x: 7, y: 2 };
    let interrupted = false;
    const turn = g.endTurn();
    for (let i = 0; i < 50 && g.active === 'enemy'; i++) {
      await tick();
      if (g.awaitingPlayer) {
        interrupted = true;
        expect(g.canControl(m)).toBe(true);
        const hp = e.hp;
        await g.cmdShoot(m, e, torso);
        expect(e.hp <= hp).toBe(true);
        await g.endTurn();
      }
    }
    await turn;
    expect(interrupted).toBe(true);
    expect(g.active).toBe('player');
    expect(g.turn).toBe(2);
    expect(g.busy).toBe(false);
  });
});

describe('rooftops', () => {
  // a 5x5 building with a door in the south wall, in the middle of open ground
  const yard = () => {
    const rows = Array.from({ length: 11 }, () => '.'.repeat(16));
    return rows;
  };
  const withHouse = (units: ReturnType<typeof soldier>[], rng: Parameters<typeof game>[2] = 1) => {
    const g = game(yard(), units, rng);
    g.map.addRoof(5, 3, 9, 7);
    for (let y = 3; y <= 7; y++) for (let x = 5; x <= 9; x++) if ((x === 5 || x === 9 || y === 3 || y === 7) && !(x === 7 && y === 7)) g.map.put(x, y, 'wall');
    g.refreshSight();
    return g;
  };

  it('can be climbed from outside, walked across and climbed down from', async () => {
    const g = withHouse([soldier(0, 'player', 3, 5), soldier(1, 'enemy', 7, 5)]); // the enemy is indoors, out of sight
    const u = g.units[0];
    const up = findPath(g, u, 6, 5, false, 1)!;
    expect(up.path.map((p) => p.level)).toEqual([0, 1, 1]);
    expect(up.cost).toBe(2 + CLIMB_UP + 2);
    u.ap = 99;
    expect(await g.cmdMove(u, up.path)).toBe('done');
    expect([u.x, u.y, u.level]).toEqual([6, 5, 1]);
    const down = findPath(g, u, 3, 5, false, 0)!;
    expect(down.cost).toBe(2 + CLIMB_DOWN + 2);
    // nobody inside can be walked through, but someone on the roof is not in the way of the room below
    expect(g.unitAt(6, 5)).toBeUndefined();
    expect(g.unitAt(6, 5, 1)).toBe(u);
  });

  it('hides the room below from the roof, and the roof from the room', () => {
    const g = withHouse([
      soldier(0, 'player', 5, 5, { facing: 6 }), // on the west edge of the roof, looking out
      soldier(1, 'enemy', 7, 5), // inside
      soldier(2, 'enemy', 1, 5, { facing: 2 }), // outside to the west
    ]);
    const [top, inside] = g.units;
    top.level = 1;
    g.refreshSight();
    expect(g.sight.get(0)!.has(2)).toBe(true);
    expect(g.sight.get(2)!.has(0)).toBe(true);
    top.facing = 2;
    inside.facing = 6;
    g.refreshSight();
    expect(g.sight.get(0)!.has(1)).toBe(false);
    expect(g.sight.get(1)!.has(0)).toBe(false);
    expect(g.lineOfFire(top, inside)).toBe(false);
    expect(g.visible[g.map.idx(7, 5)]).toBe(0);
  });

  it('gives the high ground an edge both ways', () => {
    const g = withHouse([soldier(0, 'player', 5, 5, { facing: 6 }), soldier(1, 'enemy', 0, 5, { facing: 2 })]);
    const [top, low] = g.units;
    const level = hitChance(g, top, low, torso).chance;
    top.level = 1;
    const down = hitChance(g, top, low, torso);
    const up = hitChance(g, low, top, torso);
    expect(down.chance).toBe(level + 8);
    expect(up.mods.some((m) => m.label === 'Target above')).toBe(true);
  });

  it('a grenade thrown at a building lands on the roof, not in the room', async () => {
    const g = withHouse([soldier(0, 'player', 2, 5), soldier(1, 'enemy', 7, 5), soldier(2, 'enemy', 6, 5), soldier(3, 'enemy', 15, 10)], fixed(0, 0.5));
    const [thrower, inside, onRoof] = g.units;
    onRoof.level = 1;
    g.refreshSight();
    await g.cmdGrenade(thrower, 6, 5);
    expect(onRoof.hp).toBeLessThan(60);
    expect(inside.hp).toBe(60);
  });
});

describe('mercs and gear', () => {
  it('reloads from the rounds carried and runs dry when they are gone', async () => {
    const g = game(open(), [soldier(0, 'player', 0, 0), soldier(1, 'enemy', 11, 4)]);
    const u = g.units[0];
    u.ammo = 0;
    u.pack = [{ id: 'a556', qty: 40 }];
    expect(await g.cmdReload(u)).toBe(true);
    expect([u.ammo, spareRounds(u)]).toEqual([30, 10]);
    u.ammo = 0;
    await g.cmdReload(u);
    expect([u.ammo, spareRounds(u)]).toEqual([10, 0]);
    u.ammo = 0;
    expect(await g.cmdReload(u)).toBe(false);
  });

  it('armour soaks up part of a torso hit and wears out', async () => {
    const shoot = async (vest?: string) => {
      const g = game(open(), [soldier(0, 'player', 0, 0), soldier(1, 'enemy', 4, 0, { vest, hp: 200 })], fixed(0, 0.5));
      await g.cmdShoot(g.units[0], g.units[1], torso);
      return g.units[1];
    };
    const bare = await shoot();
    const vested = await shoot('plate');
    expect(200 - vested.hp).toBeLessThan(200 - bare.hp);
    expect(vested.vest!.qty).toBeLessThan(100);
  });

  it('wounds bleed each turn until someone bandages them', async () => {
    const g = game(['....#....', '....#....'], [soldier(0, 'player', 0, 0, { medical: 80 }), soldier(1, 'player', 1, 0), soldier(2, 'enemy', 8, 1, { facing: 2 })]);
    const [medic, hurt] = g.units;
    hurt.hp = 40;
    hurt.bleed = 4;
    await g.endTurn();
    expect(hurt.hp).toBe(36);
    expect(hurt.bleed).toBe(3);
    expect(g.aidTargets(medic)).toEqual([hurt]);
    expect(await g.cmdBandage(medic, hurt)).toBe(true);
    expect(hurt.bleed).toBe(0);
    expect(hurt.hp).toBe(46);
    await g.endTurn();
    expect(hurt.hp).toBe(46);
  });

  it('the dead drop their kit, and it can be picked up and used', async () => {
    const g = game(open(), [soldier(0, 'player', 0, 0), soldier(1, 'enemy', 1, 0, { hp: 5, weapon: 'shotgun' }), soldier(2, 'enemy', 11, 4)], fixed(0));
    const u = g.units[0];
    await g.cmdShoot(u, g.units[1], torso);
    const loot = g.nearbyLoot(u);
    const gun = loot.find((l) => l.item.id === 'shotgun')!;
    expect(gun).toBeTruthy();
    expect(await g.cmdPickup(u, gun.x, gun.y, gun.index)).toBe(true);
    expect(await g.cmdEquip(u, u.pack.findIndex((p) => p.id === 'shotgun'))).toBe(true);
    expect(u.weapon.id).toBe('shotgun');
    expect(u.pack.some((p) => p.id === 'carbine')).toBe(true);
    expect(grenades(u)).toBe(1);
  });

  it('a friend going down hits morale harder, and morale changes what a merc can do', async () => {
    const g = game(open(), [soldier(0, 'player', 0, 0, { likes: ['player1'] }), soldier(1, 'player', 1, 0, { hp: 5 }), soldier(2, 'player', 2, 0), soldier(3, 'enemy', 5, 0, { facing: 6 })], fixed(0));
    const [friend, victim, other, enemy] = g.units;
    const events: GameEvent[] = [];
    g.onEvent = (e) => void events.push(e);
    const before = [friend.morale, other.morale];
    await g.doShoot(enemy, victim, torso);
    expect(victim.alive).toBe(false);
    expect(before[0] - friend.morale).toBeGreaterThan(before[1] - other.morale);
    expect(events.some((e) => e.type === 'react' && e.kind === 'friendDown' && e.unitId === 0)).toBe(true);
    const calm = maxAp(other);
    changeMorale(other, -100);
    expect(maxAp(other)).toBeLessThan(calm);
    expect(hitChance(g, other, enemy, torso).mods.some((m) => m.label === 'Morale')).toBe(true);
  });

  it('traits change the numbers', () => {
    const g = game(open(20, 3), [soldier(0, 'player', 0, 1, { traits: ['deadeye'] }), soldier(1, 'player', 0, 2), soldier(2, 'enemy', 10, 1)]);
    const [eye, plain, t] = g.units;
    const gain = (u: typeof eye) => hitChance(g, u, t, { ...torso, aim: 2 }).chance - hitChance(g, u, t, torso).chance;
    expect(gain(eye)).toBe(16);
    expect(gain(plain)).toBe(12);
  });
});

describe('whole fight', () => {
  // a crude player: shoot the best target, otherwise creep towards the depot
  async function playerTurn(g: Game) {
    for (const u of g.alive('player')) {
      for (let n = 0; n < 6 && g.canControl(u); n++) {
        const targets = [...g.seen.player].map((id) => g.unit(id)).filter((t) => t.alive && g.lineOfFire(u, t));
        if (u.ammo === 0) {
          if (!(await g.cmdReload(u))) break;
        } else if (targets.length) {
          if (!(await g.cmdShoot(u, targets[0], torso))) break;
        } else {
          const p = findPath(g, u, 22 + u.id, 14 + u.id, true);
          if (!p || u.ap < 10) break;
          await g.cmdMove(u, p.path.slice(0, 3));
        }
      }
    }
  }

  it.each([1, 2, 3, 4, 5])('plays the depot raid to a finish or a standoff without hanging (seed %i)', async (seed) => {
    const g = new Game(createDepotScenario(squad()), seed);
    let guard = 0;
    while (!g.over && g.turn < 40 && guard++ < 200) {
      await playerTurn(g);
      const turn = g.endTurn();
      while (g.active === 'enemy' && !g.over) {
        await tick();
        if (g.awaitingPlayer) {
          await playerTurn(g);
          await g.endTurn();
        }
      }
      await turn;
      expect(g.busy).toBe(false);
    }
    expect(g.over || g.turn === 40).toBe(true);
    for (const u of g.units) expect(u.hp).toBeGreaterThanOrEqual(0);
  });
});
