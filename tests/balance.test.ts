import { expect, it } from 'vitest';

// Not a rules test: a rough gauge of difficulty, so tuning changes can be compared.
// Run with `npx vitest run tests/balance.test.ts --disable-console-intercept` to see the numbers.
import { hitChance } from '../src/sim/combat';
import { Game } from '../src/sim/game';
import { findPath } from '../src/sim/path';
import { DEFAULT_SQUAD, MERCS } from '../src/data/mercs';
import { createDepotScenario } from '../src/sim/scenario';
import { facingTo, Unit } from '../src/sim/types';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
// a careful player: set up behind cover at the treeline, shoot what shows itself, creep forward when it goes quiet
const POSTS: Record<number, [number, number]> = { 0: [9, 18], 1: [14, 17], 2: [8, 20], 3: [12, 17] };

async function act(g: Game, u: Unit, quiet: number) {
  for (let n = 0; n < 8 && g.canControl(u); n++) {
    const hurt = g.aidTargets(u)[0];
    if (hurt && hurt.bleed >= 2 && (await g.cmdBandage(u, hurt))) continue;
    const ts = [...g.seen.player].map((id) => g.unit(id)).filter((t) => t.alive && g.lineOfFire(u, t));
    if (u.ammo === 0) { if (!(await g.cmdReload(u))) return; continue; }
    if (ts.length) {
      const w = u.weapon;
      let best = ts[0], bc = -1;
      for (const t of ts) { const c = hitChance(g, u, t, { aim: 0, part: 'torso', burst: false }).chance; if (c > bc) [best, bc] = [t, c]; }
      if (u.ap < w.apSingle) return;
      const aim = bc < 55 ? Math.min(4, u.ap - w.apSingle) : 0;
      if (!(await g.cmdShoot(u, best, { aim, part: 'torso', burst: false }))) return;
      continue;
    }
    if (g.interrupt) return;
    const post = POSTS[u.id];
    const goal = quiet > 3 ? [Math.min(30, post[0] + 3 * (quiet - 3)), Math.max(8, post[1] - 2 * (quiet - 3))] : post;
    if (Math.hypot(u.x - goal[0], u.y - goal[1]) > 1.5 && u.ap >= 12) {
      if (u.stance !== 'stand') { await g.cmdStance(u, 'stand'); continue; }
      const p = findPath(g, u, goal[0], goal[1], true);
      if (!p) return;
      const before = u.ap;
      await g.cmdMove(u, p.path.slice(0, 4));
      if (u.ap === before) return;
      continue;
    }
    if (u.stance === 'stand' && u.ap >= 2) { await g.cmdStance(u, 'crouch'); continue; }
    const f = facingTo(24 - u.x, 8 - u.y);
    if (u.facing !== f) await g.cmdFace(u, f);
    return;
  }
}

it('a careful squad can win the depot raid often enough', async () => {
  let wins = 0, losses = 0, draws = 0, dead = 0, turns = 0, ints = { player: 0, enemy: 0 };
  const N = 30;
  for (let seed = 1; seed <= N; seed++) {
    const g = new Game(createDepotScenario(DEFAULT_SQUAD.map((id) => MERCS.find((m) => m.id === id)!.spec)), seed);
    g.onEvent = (e) => { if (e.type === 'interrupt') ints[e.side]++; };
    let quiet = 0;
    while (!g.over && g.turn < 40) {
      quiet = g.seen.player.size ? 0 : quiet + 1;
      for (const u of g.alive('player')) await act(g, u, quiet);
      const t = g.endTurn();
      while (g.active === 'enemy' && !g.over) { await tick(); if (g.awaitingPlayer) { for (const u of g.alive('player')) await act(g, u, 0); await g.endTurn(); } }
      await t;
    }
    if (g.winner === 'player') { wins++; dead += 4 - g.alive('player').length; turns += g.turn; } else if (g.winner) losses++; else draws++;
  }
  console.log(`wins ${wins}/${N} losses ${losses} standoffs ${draws} | avg mercs lost in wins ${(dead / Math.max(1, wins)).toFixed(2)} avg turns ${(turns / Math.max(1, wins)).toFixed(1)} | interrupts/game player ${(ints.player / N).toFixed(1)} enemy ${(ints.enemy / N).toFixed(1)}`);
  expect(wins).toBeGreaterThanOrEqual(8);
  expect(losses).toBeGreaterThanOrEqual(3); // and it should still be dangerous
}, 60000);
