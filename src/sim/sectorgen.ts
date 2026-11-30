import type { Scenario } from './game';
import { canSee } from './los';
import { GameMap, ObjKind } from './map';
import { RNG, randInt } from './rng';
import { makeUnit, UnitSpec } from './scenario';
import { facingTo, Point, Stance, Unit } from './types';

export type SectorKind = 'forest' | 'farm' | 'town' | 'mine' | 'depot' | 'checkpoint' | 'fort' | 'camp';
export type Edge = 'W' | 'E' | 'N' | 'S';

export interface BattleSetup {
  name: string;
  kind: SectorKind;
  /** The same seed always builds the same ground, so a sector looks the same every visit. */
  seed: number;
  /** Mercs as they stand now: wounds, kit and all. */
  squad: Unit[];
  enemies: UnitSpec[];
  /** Edge the attackers come in from. */
  entry: Edge;
  /** True when the enemy is the one attacking and the squad holds the middle. */
  defend: boolean;
  night?: boolean;
}

/** The whole battlefield. */
export const W = 80;
export const H = 58;
/** Each kind of sector has a set piece, laid out by hand on a 36 by 26 grid, in the middle of the field. */
const CORE_W = 36;
const CORE_H = 26;
const OX = (W - CORE_W) / 2;
const OY = (H - CORE_H) / 2;
const EDGE: Record<Edge, Point> = { W: { x: 2, y: OY + 12 }, E: { x: W - 3, y: OY + 13 }, N: { x: OX + 17, y: 2 }, S: { x: OX + 18, y: H - 3 } };
/** Nobody in the garrison starts closer than this to where the attackers arrive. */
const STANDOFF = 18;

interface Post extends Point {
  role: 'guard' | 'hunter';
  level?: number;
}

/** Builds the ground for a sector and puts both sides on it. */
export function generateBattle(b: BattleSetup): Scenario {
  const m = new GameMap(W, H, 'grass');
  const rng = new RNG(b.seed);
  const posts: Post[] = [];
  // set pieces are written in their own coordinates; these shift them to the middle of the field
  let ox = OX;
  let oy = OY;
  const roofs: [number, number, number, number][] = [];
  const keep = new Uint8Array(W * H); // tiles the scatter must leave open
  const P = (x: number, y: number): Point => ({ x, y });

  const ground = (x0: number, y0: number, x1: number, y1: number, g: 'dirt' | 'road' | 'floor', hold = false) => {
    for (let y = y0 + oy; y <= y1 + oy; y++)
      for (let x = x0 + ox; x <= x1 + ox; x++)
        if (m.inBounds(x, y)) {
          m.ground[m.idx(x, y)] = g;
          if (hold) keep[m.idx(x, y)] = 1;
        }
  };
  const put = (kind: ObjKind, list: [number, number][]) =>
    list.forEach(([cx, cy]) => {
      const [x, y] = [cx + ox, cy + oy];
      if (!m.inBounds(x, y)) return;
      m.put(x, y, kind);
      keep[m.idx(x, y)] = 1;
    });
  const post = (x: number, y: number, role: Post['role'] = 'hunter') => posts.push({ x: x + ox, y: y + oy, role });

  const building = (cx0: number, cy0: number, cx1: number, cy1: number, men = 2) => {
    const [x0, y0, x1, y1] = [cx0 + ox, cy0 + oy, cx1 + ox, cy1 + oy];
    const mx = (x0 + x1) >> 1;
    const my = (y0 + y1) >> 1;
    const side = rng.next() < 0.5 ? x0 : x1;
    const doors = [P(mx, y1), P(side, my)];
    const windows = [P(x0 + 2, y0), P(x1 - 2, y0), P(side === x0 ? x1 : x0, my), P(x0 + 1, y1), P(x1 - 1, y1)];
    const is = (l: Point[], x: number, y: number) => l.some((p) => p.x === x && p.y === y);
    m.addRoof(x0, y0, x1, y1);
    roofs.push([x0, y0, x1, y1]);
    for (let y = y0 - 1; y <= y1 + 1; y++)
      for (let x = x0 - 1; x <= x1 + 1; x++) {
        if (!m.inBounds(x, y)) continue;
        keep[m.idx(x, y)] = 1;
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        m.ground[m.idx(x, y)] = 'floor';
        const edge = x === x0 || x === x1 || y === y0 || y === y1;
        m.put(x, y, !edge || is(doors, x, y) ? null : is(windows, x, y) ? 'window' : 'wall');
      }
    for (let k = 0; k < men; k++) post(cx0 + 1 + randInt(rng, x1 - x0 - 1), cy0 + 1 + randInt(rng, y1 - y0 - 1));
  };
  const roadH = () => ground(-OX, 12, W - 1 - OX, 13, 'road', true);
  const roadV = () => ground(17, -OY, 18, H - 1 - OY, 'road', true);
  const noise = (size: number) => {
    const gw = Math.ceil(W / size) + 2;
    const v = Array.from({ length: gw * (Math.ceil(H / size) + 2) }, () => rng.next());
    return (x: number, y: number) => {
      const [gx, gy] = [Math.floor(x / size), Math.floor(y / size)];
      const [fx, fy] = [x / size - gx, y / size - gy];
      const at = (i: number, j: number) => v[(gy + j) * gw + gx + i];
      return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
    };
  };
  const scatter = (treeAvg: number, bushAvg: number, rock: number, dirt: number) => {
    outskirts();
    const wood = noise(7);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = m.idx(x, y);
        const r = rng.next();
        const inCore = x >= OX && x < OX + CORE_W && y >= OY && y < OY + CORE_H;
        const thick = inCore ? 1 : Math.max(0.35, (wood(x, y) - 0.3) * 5);
        const tree = treeAvg * thick;
        const bush = bushAvg * (inCore ? 1 : 0.7 + thick * 0.8);
        if (keep[i] || m.objs[i] || m.ground[i] !== 'grass') continue;
        if (r < tree) m.put(x, y, 'tree');
        else if (r < tree + bush) m.put(x, y, 'bush');
        else if (r < tree + bush + rock * (inCore ? 1 : 2.5)) m.put(x, y, 'rock');
        else if (r < tree + bush + rock + dirt) m.ground[i] = 'dirt';
      }
  };

  const outer: Post[] = [];
  /** The country round the set piece: steadings, fields, outposts and stockpiles, by what the sector is. */
  const outskirts = () => {
    [ox, oy] = [0, 0];
    const core = posts.splice(0);
    // chances out of one, in order: house, field, outpost, stockpile, rocks; whatever is left is open country
    const MIX: Record<SectorKind, number[]> = {
      forest: [0.05, 0, 0.05, 0.05, 0.25], camp: [0.05, 0, 0, 0.05, 0.25], farm: [0.2, 0.5, 0.03, 0.08, 0.05],
      town: [0.5, 0.18, 0.06, 0.1, 0], mine: [0.12, 0, 0.14, 0.2, 0.4], depot: [0.15, 0.08, 0.2, 0.25, 0.1],
      checkpoint: [0.15, 0.18, 0.18, 0.06, 0.12], fort: [0.1, 0, 0.35, 0.12, 0.18],
    };
    const mix = MIX[b.kind];
    const [CW, CH] = [13, 11];
    for (let gy = 0; gy + CH <= H; gy += CH) {
      for (let gx = 1; gx + CW <= W; gx += CW) {
        let r = rng.next();
        const pick = mix.findIndex((c) => (r -= c) < 0);
        const w = 5 + randInt(rng, 4);
        const h = 4 + randInt(rng, 3);
        const x = gx + 2 + randInt(rng, CW - w - 3);
        const y = gy + 2 + randInt(rng, CH - h - 3);
        // leave the set piece, its roads and the four arrival points alone
        let clear = pick >= 0 && !(x - 2 < OX + CORE_W && x + w + 2 > OX && y - 2 < OY + CORE_H && y + h + 2 > OY);
        for (const e of Object.values(EDGE)) if (Math.abs(x + w / 2 - e.x) < 11 && Math.abs(y + h / 2 - e.y) < 10) clear = false;
        for (let yy = y - 1; clear && yy <= y + h + 1; yy++) for (let xx = x - 1; xx <= x + w + 1; xx++) if (!m.inBounds(xx, yy) || keep[m.idx(xx, yy)]) clear = false;
        if (!clear) continue;
        if (pick === 0) {
          building(x, y, x + w, y + h, 1);
          if (rng.next() < 0.6) put('crate', [[x - 1, y + 1], [x - 1, y + 2]]);
        } else if (pick === 1) {
          ground(x - 1, y, x + w + 1, y + h, 'dirt');
          const gap = randInt(rng, w);
          put('fence', Array.from({ length: w }, (_, k): [number, number] => [x + k, y - 1]).filter((_, k) => k !== gap && k !== gap + 1));
        } else if (pick === 2) {
          put('sandbag', [[x, y + 1], [x, y + 2], [x + 1, y], [x + 2, y], [x + 4, y + 1], [x + 4, y + 2]]);
          post(x + 1, y + 1, 'guard');
          post(x + 3, y + 1);
        } else if (pick === 3) {
          ground(x, y, x + w, y + h, 'dirt');
          put('crate', [[x + 1, y + 1], [x + 2, y + 1], [x + 1, y + 2], [x + 4, y + 3], [x + 5, y + 3]]);
          post(x + 3, y + 2);
        } else {
          for (let k = 0; k < 7; k++) put('rock', [[x + randInt(rng, w), y + randInt(rng, h)]]);
        }
      }
    }
    outer.push(...posts.splice(0));
    posts.push(...core);
  };

  switch (b.kind) {
    case 'forest':
    case 'camp':
      scatter(0.085, 0.1, 0.02, 0.06);
      break;
    case 'farm':
      for (const [x, y] of [[6, 4], [8, 16], [21, 15]] as const) ground(x, y, x + 8, y + 5, 'dirt');
      building(22, 6, 29, 11);
      put('fence', [[5, 10], [6, 10], [7, 10], [8, 10], [9, 10], [20, 14], [21, 14], [22, 14], [23, 14]]);
      put('crate', [[20, 8], [20, 9], [30, 12]]);
      post(19, 10, 'guard');
      post(26, 13, 'guard');
      scatter(0.025, 0.04, 0.008, 0);
      break;
    case 'town':
      roadH();
      roadV();
      building(5, 4, 11, 9);
      building(23, 4, 30, 9);
      building(5, 16, 12, 21);
      building(23, 16, 30, 21);
      put('sandbag', [[15, 11], [16, 11], [19, 14], [20, 14], [21, 11]]);
      put('crate', [[13, 10], [21, 15], [14, 15], [31, 11]]);
      post(15, 10, 'guard');
      post(20, 15, 'guard');
      post(21, 10, 'guard');
      post(14, 14);
      scatter(0.02, 0.03, 0.004, 0.04);
      break;
    case 'mine':
      ground(9, 3, 32, 22, 'dirt');
      building(24, 5, 31, 10);
      for (let n = 0; n < 16; n++) {
        const cx = OX + 9 + randInt(rng, 14);
        const cy = OY + 4 + randInt(rng, 18);
        for (let k = 0; k < 2 + randInt(rng, 3); k++) {
          const x = cx + randInt(rng, 3) - 1;
          const y = cy + randInt(rng, 3) - 1;
          if (!keep[m.idx(x, y)]) m.put(x, y, 'rock');
        }
      }
      put('crate', [[22, 12], [23, 12], [22, 13], [28, 14], [29, 14]]);
      put('sandbag', [[20, 9], [20, 10], [24, 17], [25, 17]]);
      post(21, 9, 'guard');
      post(25, 16, 'guard');
      post(27, 13);
      post(24, 13);
      scatter(0.05, 0.07, 0.01, 0);
      break;
    case 'depot':
      ground(15, 2, 33, 11, 'dirt');
      roadH();
      building(22, 4, 31, 9);
      building(5, 4, 10, 8);
      put('sandbag', [[23, 11], [24, 11], [25, 11], [28, 11], [29, 11], [30, 11], [19, 11], [20, 11], [17, 7], [17, 8]]);
      put('crate', [[19, 4], [20, 4], [19, 5], [33, 8], [14, 10], [12, 16], [13, 16]]);
      post(24, 10, 'guard');
      post(29, 10, 'guard');
      post(20, 10, 'guard');
      post(18, 9);
      post(16, 5);
      scatter(0.055, 0.075, 0.012, 0.05);
      break;
    case 'checkpoint':
      roadH();
      building(15, 5, 20, 9);
      put('sandbag', [[13, 11], [13, 10], [13, 14], [13, 15], [23, 11], [23, 10], [23, 14], [23, 15], [18, 15], [19, 15]]);
      put('fence', [[10, 9], [11, 9], [12, 9], [24, 16], [25, 16], [26, 16]]);
      put('crate', [[21, 10], [22, 10], [16, 15]]);
      post(14, 10, 'guard');
      post(22, 10, 'guard');
      post(14, 15, 'guard');
      post(22, 15, 'guard');
      post(18, 16, 'guard');
      scatter(0.05, 0.07, 0.012, 0.05);
      break;
    case 'fort': {
      ground(11, 4, 31, 21, 'dirt', true);
      for (let x = 11; x <= 31; x++) for (const y of [4, 21]) m.put(OX + x, OY + y, 'wall');
      for (let y = 4; y <= 21; y++) for (const x of [11, 31]) m.put(OX + x, OY + y, 'wall');
      for (const [x, y] of [[11, 12], [11, 13], [17, 21], [18, 21]]) m.put(OX + x, OY + y, null); // gates
      building(13, 6, 19, 10);
      building(23, 6, 29, 10);
      building(23, 15, 29, 19);
      put('sandbag', [[14, 11], [14, 14], [15, 11], [15, 14], [16, 18], [19, 18], [16, 17], [19, 17], [21, 12], [21, 13]]);
      put('crate', [[13, 16], [13, 17], [14, 17], [21, 6], [21, 7], [29, 12], [28, 12]]);
      post(15, 12, 'guard');
      post(15, 13, 'guard');
      post(17, 17, 'guard');
      post(18, 17, 'guard');
      post(22, 12, 'guard');
      post(20, 14);
      post(26, 12);
      post(16, 15);
      post(27, 13);
      scatter(0.06, 0.08, 0.012, 0.05);
      break;
    }
  }

  // ---- placing people ----
  const taken = new Set<number>();
  const free = (x: number, y: number) => m.inBounds(x, y) && !m.blocksMove(x, y) && !taken.has(m.idx(x, y)) && joined[m.idx(x, y)] === 1;
  const nearestFree = (c: Point, n: number, ok: (p: Point) => boolean = () => true): Point[] => {
    const all: Point[] = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (free(x, y) && ok(P(x, y))) all.push(P(x, y));
    all.sort((p, q) => Math.hypot(p.x - c.x, p.y - c.y) - Math.hypot(q.x - c.x, q.y - c.y));
    return all.slice(0, n);
  };
  // everyone starts on ground that can be walked to from where the attackers arrive
  const joined = new Uint8Array(W * H);
  const join = () => {
    const todo = [m.idx(EDGE[b.entry].x, EDGE[b.entry].y)];
    joined[todo[0]] = 1;
    while (todo.length) {
      const i = todo.pop()!;
      const [x, y] = [i % W, Math.floor(i / W)];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (m.blocksMove(x + dx, y + dy)) continue;
        const j = m.idx(x + dx, y + dy);
        if (!joined[j]) (joined[j] = 1), todo.push(j);
      }
    }
  };
  const claim = (p: Point) => taken.add(m.idx(p.x, p.y));
  const edgeC = EDGE[b.entry];
  // open ground where the attackers arrive
  for (let y = edgeC.y - 4; y <= edgeC.y + 4; y++)
    for (let x = edgeC.x - (b.entry === 'N' || b.entry === 'S' ? 5 : 2); x <= edgeC.x + (b.entry === 'N' || b.entry === 'S' ? 5 : 2); x++)
      if (m.inBounds(x, y) && Math.abs(y - edgeC.y) <= (b.entry === 'N' || b.entry === 'S' ? 2 : 4)) m.put(x, y, null);

  join();

  const units: Unit[] = [];
  const centre = P(OX + 18, OY + 12);
  const squadTiles = b.defend ? nearestFree(centre, b.squad.length, (p) => m.ground[m.idx(p.x, p.y)] !== 'floor' || b.kind !== 'fort') : nearestFree(edgeC, b.squad.length);
  b.squad.forEach((u, i) => {
    const t = squadTiles[i];
    claim(t);
    const target = b.defend ? edgeC : centre;
    units.push({ ...u, id: units.length, x: t.x, y: t.y, level: 0, facing: facingTo(target.x - t.x, target.y - t.y), stance: 'stand', alive: true, ap: 0 });
  });

  const far = (p: Point, d: number) => Math.hypot(p.x - edgeC.x, p.y - edgeC.y) >= d;
  const shuffled = (list: Post[]) => {
    const l = list.filter((p) => free(p.x, p.y) && far(p, STANDOFF));
    for (let i = l.length - 1; i > 0; i--) {
      const j = randInt(rng, i + 1);
      [l[i], l[j]] = [l[j], l[i]];
    }
    return l;
  };
  // filled from the end: the set piece first, with every third man out in the country round it
  const inner = shuffled(posts);
  const out = shuffled(outer);
  const spots: Post[] = [];
  while (inner.length || out.length) {
    const next = spots.length % 3 === 2 ? out.pop() ?? inner.pop() : inner.pop() ?? out.pop();
    spots.unshift(next!);
  }
  // a lookout on a roof or two, on the corner nearest the way the attackers come
  const lookouts: Post[] = [];
  for (const [x0, y0, x1, y1] of roofs) {
    const corner = P(Math.abs(x0 - edgeC.x) < Math.abs(x1 - edgeC.x) ? x0 : x1, Math.abs(y0 - edgeC.y) < Math.abs(y1 - edgeC.y) ? y0 : y1);
    if (far(corner, STANDOFF) && Math.abs(corner.x - W / 2) < CORE_W / 2 && Math.abs(corner.y - H / 2) < CORE_H / 2 && lookouts.length < (b.kind === 'fort' ? 3 : 1) && rng.next() < 0.7) lookouts.push({ ...corner, role: 'guard', level: 1 });
  }
  const roofTaken = new Set<number>();
  b.enemies.forEach((spec, i) => {
    let at: Point;
    let role: Post['role'] | 'patrol' = 'hunter';
    let stance: Stance = 'stand';
    let level = 0;
    // the best shot the garrison has goes up top
    const lookout = !b.defend && lookouts.length && (spec.kind === 'Marksman' || b.enemies.length - i <= lookouts.length) ? lookouts.pop()! : null;
    if (lookout && !roofTaken.has(m.idx(lookout.x, lookout.y))) {
      at = lookout;
      role = 'guard';
      stance = 'crouch';
      level = 1;
      roofTaken.add(m.idx(at.x, at.y));
    } else if (b.defend) {
      // attackers spread along their edge and come straight in
      const along = b.entry === 'N' || b.entry === 'S';
      const c = along ? P(edgeC.x - 14 + randInt(rng, 29), edgeC.y) : P(edgeC.x, edgeC.y - 10 + randInt(rng, 21));
      at = nearestFree(c, 1)[0];
    } else if (spots.some((q) => free(q.x, q.y))) {
      let s = spots.pop()!;
      while (!free(s.x, s.y)) s = spots.pop()!;
      at = s;
      role = s.role;
      if (role === 'guard') stance = 'crouch';
    } else {
      const c = P(OX + randInt(rng, CORE_W), OY + randInt(rng, CORE_H));
      at = nearestFree(c, 1, (p) => far(p, STANDOFF))[0] ?? nearestFree(centre, 1)[0];
    }
    if (!level) claim(at);
    const face = role === 'guard' || b.defend ? facingTo(edgeC.x - at.x, edgeC.y - at.y) : randInt(rng, 8);
    let route: Point[] | undefined;
    if (!b.defend && role === 'hunter' && i % 4 === 3) {
      const to = nearestFree(P(at.x - 16 + randInt(rng, 33), at.y - 12 + randInt(rng, 25)), 1, (p) => far(p, STANDOFF))[0];
      if (to) {
        role = 'patrol';
        route = [to, { ...at }];
      }
    }
    const squadAt = units[0] ?? centre;
    units.push(
      makeUnit(units.length, {
        ...spec, side: 'enemy', at: [at.x, at.y], level, facing: face, stance,
        ai: b.defend ? { role: 'hunter', mode: 'alert', lastKnown: { x: squadAt.x, y: squadAt.y } } : { role, route },
      }),
    );
  });
  for (const u of units) if (!u.level) m.put(u.x, u.y, null);
  // an attack begins unseen: any sentry who would have spotted the squad arriving happens to be looking elsewhere
  if (!b.defend) {
    const mercs = units.filter((u) => u.side === 'player');
    for (const e of units) {
      if (e.side !== 'enemy') continue;
      for (let turn = 0; turn < 8 && mercs.some((p) => canSee(m, e, p)); turn++) e.facing = (e.facing + 3) % 8;
    }
  }
  return { name: b.name, night: b.night, map: m, units };
}

const st = (agility: number, dexterity: number, marksmanship: number, level: number) => ({ agility, dexterity, marksmanship, medical: 0, level });
const RED = '#b8443c';
const DARK = '#8f2f5a';

export const BOSS = 'General Orsk';

/** Who is in a garrison or column of a given size. Higher tiers are better armed and better shots. */
export function enemyForce(n: number, tier: number, seed: number, boss = false): UnitSpec[] {
  const rng = new RNG(seed);
  const guard = (): UnitSpec => ({ name: 'Guard', kind: 'Guard', side: 'enemy', color: RED, hp: 40, stats: st(58, 50, 40, 1), weapon: 'pistol', pack: [['a9mm', 18]] });
  const regular = (): UnitSpec => ({ name: 'Regular', kind: 'Regular', side: 'enemy', color: RED, hp: 50, stats: st(62, 55, 48, 2), weapon: rng.next() < 0.25 ? 'shotgun' : 'smg', pack: [['a9mm', 45], ['a12g', 8]] });
  const marksman = (): UnitSpec => ({ name: 'Marksman', kind: 'Marksman', side: 'enemy', color: DARK, hp: 45, stats: st(60, 60, 60, 2), weapon: 'rifle', pack: [['a762', 12]] });
  const sergeant = (): UnitSpec => ({ name: 'Sergeant', kind: 'Sergeant', side: 'enemy', color: DARK, hp: 60, stats: st(66, 62, 58, 3), weapon: 'carbine', pack: [['a556', 40], ['grenade', 1], ['medkit', 4]], vest: 'flak', helmet: 'helmet' });
  const elite = (): UnitSpec => ({ name: 'Elite', kind: 'Elite', side: 'enemy', color: '#5d3a8f', hp: 65, stats: st(70, 68, 66, 3), weapon: 'carbine', pack: [['a556', 60], ['medkit', 2]], vest: 'plate', helmet: 'helmet' });
  const grenadier = (): UnitSpec => ({ name: 'Grenadier', kind: 'Grenadier', side: 'enemy', color: '#a8632c', hp: 55, stats: st(60, 64, 46, 2), weapon: 'smg', pack: [['a9mm', 45], ['grenade', 3]], traits: ['grenadier'] });
  const gunner = (): UnitSpec => ({ name: 'Gunner', kind: 'Gunner', side: 'enemy', color: '#5d3a8f', hp: 70, stats: st(54, 58, 60, 3), weapon: 'lmg', pack: [['a556', 100]], vest: 'flak', helmet: 'helmet', traits: ['autoweapons'] });
  const out: UnitSpec[] = [];
  if (boss) {
    // the man himself, with the best rifle in the valley
    out.push({ name: BOSS, kind: 'General', side: 'enemy', color: '#c9a227', hp: 120, stats: st(64, 72, 80, 6), weapon: 'brifle', pack: [['a762', 60], ['medkit', 4], ['nvg', 1], ['grenade', 1]], vest: 'plate', helmet: 'helmet', traits: ['tough', 'steady'] });
  }
  for (let i = 0; i < n; i++) {
    const r = rng.next();
    if (i === 0 && n >= 5 && tier >= 2) out.push(sergeant());
    else if (i === 1 && n >= 4 && tier >= 2) out.push(marksman());
    else if (i === 2 && n >= 6 && tier >= 2) out.push(grenadier());
    else if (i === 3 && n >= 7 && tier >= 3) out.push(gunner());
    else if (tier >= 3) out.push(r < 0.4 ? { ...elite(), pack: [...elite().pack!, ...(r < 0.15 ? [['nvg', 1] as [string, number]] : [])] } : r < 0.8 ? regular() : r < 0.9 ? grenadier() : marksman());
    else if (tier === 2) out.push(r < 0.5 ? regular() : r < 0.6 ? grenadier() : guard());
    else out.push(r < 0.25 ? regular() : guard());
  }
  return out;
}
