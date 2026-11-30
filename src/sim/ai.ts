import { coverBetween, hitChance, MAX_AIM, ShotOpts } from './combat';
import { GRENADE_AP, grenadeRange, type Game } from './game';
import { grenades } from './items';
import { randInt } from './rng';
import { computeReach, findPath, pathFromReach, stepCost, UNREACHABLE } from './path';
import { facingTo, Point, Unit } from './types';

/** Lets one enemy act until it runs out of useful things to do. */
export async function runAIUnit(g: Game, u: Unit, isInterrupt: boolean): Promise<void> {
  for (let i = 0; i < 12 && u.alive && !g.over && u.ap > 0; i++) {
    if (!(await step(g, u, isInterrupt))) break;
  }
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const plain = (aim: number, burst = false): ShotOpts => ({ aim, part: 'torso', burst });

/** Takes one action. Returns false when the unit is finished for now. */
async function step(g: Game, u: Unit, isInterrupt: boolean): Promise<boolean> {
  const ai = u.ai!;
  const w = u.weapon;
  const known = [...g.seen.enemy].map((id) => g.unit(id)).filter((t) => t.alive);

  if (known.length) {
    if (await lob(g, u, known)) return true;
    const targets = known.filter((t) => g.lineOfFire(u, t));
    if (targets.length) {
      if (u.ammo === 0) return g.doReload(u);
      if (u.ap >= w.apSingle) {
        let best = targets[0];
        let bestChance = -1;
        for (const t of targets) {
          const c = hitChance(g, u, t, plain(0)).chance + (t.hp < 25 ? 8 : 0);
          if (c > bestChance) [best, bestChance] = [t, c];
        }
        // a poor shot is worth giving up for a better position, once
        if (bestChance < 25 && !isInterrupt && ai.role !== 'guard' && u.ap >= w.apSingle + 4) {
          if (await advance(g, u, best, u.ap - w.apSingle)) return true;
        }
        const burst = !!w.burst && !!w.apBurst && dist(u, best) <= 6 && u.ap >= w.apBurst && u.ammo >= w.burst;
        const cost = burst ? w.apBurst! : w.apSingle;
        // two quick shots beat one careful one; otherwise spend the spare AP on aim
        const aim = u.ap - cost >= w.apSingle ? 0 : Math.min(MAX_AIM, u.ap - cost);
        return g.doShoot(u, best, plain(aim, burst));
      }
      if (u.stance === 'stand' && u.ap >= 2) return g.doStance(u, 'crouch');
      return false;
    }
    if (isInterrupt) return false;
    const near = known.reduce((a, b) => (dist(u, a) <= dist(u, b) ? a : b));
    if (ai.role === 'guard' && dist(u, near) > 10) {
      await g.doFace(u, facingTo(near.x - u.x, near.y - u.y));
      return false;
    }
    return advance(g, u, near, u.ap - w.apSingle >= 2 ? u.ap - w.apSingle : u.ap);
  }

  if (isInterrupt) return false;
  if (ai.mode === 'combat') ai.mode = 'alert';

  // the last of a beaten garrison does not sit in a corner of a big field: every few turns they come looking
  const left = g.alive('enemy').length;
  if (ai.mode === 'idle' && left <= 2 && left < g.units.filter((o) => o.side === 'enemy').length && g.turn % 4 === 0 && !u.level) {
    const prey = g.alive('player').sort((a, b) => dist(u, a) - dist(u, b))[0];
    if (prey) {
      ai.mode = 'alert';
      ai.role = 'hunter';
      ai.lastKnown = { x: prey.x, y: prey.y };
    }
  }

  if (ai.mode === 'alert' && ai.lastKnown) {
    const lk = ai.lastKnown;
    if (ai.role === 'guard') {
      await g.doFace(u, facingTo(lk.x - u.x, lk.y - u.y));
      if (u.stance === 'stand') await g.doStance(u, 'crouch');
      return false;
    }
    if (dist(u, lk) <= 2) {
      // nothing here: stand down and hold this spot
      ai.mode = 'idle';
      ai.lastKnown = undefined;
      ai.role = 'guard';
      return false;
    }
    if (u.stance !== 'stand') return g.doStance(u, 'stand');
    // keep a shot in hand in case someone steps out
    await moveToward(g, u, lk, u.ap - w.apSingle);
    return false;
  }

  if (ai.role === 'patrol' && ai.route && ai.patrolTurn !== g.turn) {
    ai.patrolTurn = g.turn;
    const wp = ai.route[ai.routeIdx];
    if (dist(u, wp) <= 1.5) ai.routeIdx = (ai.routeIdx + 1) % ai.route.length;
    await moveToward(g, u, ai.route[ai.routeIdx], Math.min(u.ap, 8));
  }
  return false;
}

/** Throws a grenade when it is clearly worth one: mercs bunched together, or one dug in behind cover. */
async function lob(g: Game, u: Unit, known: Unit[]): Promise<boolean> {
  if (u.level || grenades(u) <= 0 || u.ap < GRENADE_AP || randInt(g.rng, 2) === 0) return false;
  for (const t of known) {
    const d = dist(u, t);
    if (t.level || d < 4 || d > grenadeRange(u)) continue;
    const bunched = known.filter((o) => !o.level && dist(o, t) <= 2).length >= 2;
    const dugIn = coverBetween(g.map, u.x, u.y, t.x, t.y).cover && t.stance !== 'stand';
    const ownMen = g.alive('enemy').some((e) => dist(e, t) <= 3);
    if ((bunched || dugIn) && !ownMen) return g.doGrenade(u, t.x, t.y);
  }
  return false;
}

/** Walks as far along the path to a point as the AP budget allows. */
async function moveToward(g: Game, u: Unit, to: Point, budget: number): Promise<boolean> {
  let target = to;
  if (g.map.blocksMove(to.x, to.y) || g.unitAt(to.x, to.y)) {
    // aim for the nearest free neighbour instead
    let best: Point | null = null;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const p = { x: to.x + dx, y: to.y + dy };
        if (g.map.blocksMove(p.x, p.y) || g.unitAt(p.x, p.y)) continue;
        if (!best || dist(u, p) < dist(u, best)) best = p;
      }
    if (!best) return false;
    target = best;
  }
  if (u.level) return false; // nobody chases anything from a rooftop
  const found = findPath(g, u, target.x, target.y, false, 0, false);
  if (!found) return false;
  const steps: (Point & { level: number })[] = [];
  let spent = 0;
  let px = u.x;
  let py = u.y;
  for (const p of found.path) {
    spent += stepCost(g.map, u.stance, px, py, p.x, p.y, p.level, p.level);
    if (spent > budget) break;
    steps.push(p);
    px = p.x;
    py = p.y;
  }
  if (!steps.length) return false;
  const before = u.ap;
  await g.doMove(u, steps);
  return u.ap < before;
}

/** Looks for a reachable tile with a decent shot at the target, preferring cover; otherwise just closes in. */
async function advance(g: Game, u: Unit, target: Unit, budget: number): Promise<boolean> {
  if (budget < 2) return false;
  const reach = computeReach(g, u, budget, false, false);
  const ox = u.x;
  const oy = u.y;
  let best = -1;
  let bestScore = -Infinity;
  const base = u.level * reach.n; // stays on its own level
  for (let i = 0; i < reach.n; i++) {
    const c = reach.cost[base + i];
    if (c === UNREACHABLE || c === 0) continue;
    u.x = i % g.map.w;
    u.y = Math.floor(i / g.map.w);
    if (g.lineOfFire(u, target)) {
      const d = dist(u, target);
      let score = hitChance(g, u, target, plain(0)).chance - c * 0.8;
      if (coverBetween(g.map, target.x, target.y, u.x, u.y).cover) score += 15;
      if (d < 3) score -= 12;
      if (score > bestScore) [best, bestScore] = [i, score];
    }
  }
  u.x = ox;
  u.y = oy;
  if (best >= 0) {
    const path = pathFromReach(g.map, reach, best % g.map.w, Math.floor(best / g.map.w), u.level);
    if (path && path.length) {
      const before = u.ap;
      await g.doMove(u, path);
      if (u.ap < before) return true;
    }
  }
  return moveToward(g, u, target, budget);
}
