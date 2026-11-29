import type { HitCalc } from '../sim/combat';
import type { Game } from '../sim/game';
import { Ground, ObjKind } from '../sim/map';
import { Reach, stepCost } from '../sim/path';
import { DIRS, Point, Step, Unit } from '../sim/types';

const TW = 64;
const TH = 32;
/** How far up the screen a rooftop sits: the height walls are drawn. */
const ROOF_PX = 46;

const GROUND: Record<Ground, string> = { grass: '#4f6d3d', dirt: '#7d6b4d', road: '#66635d', floor: '#958870' };

const shadeCache = new Map<string, string>();
function shade(hex: string, f: number): string {
  const key = hex + f.toFixed(2);
  let v = shadeCache.get(key);
  if (!v) {
    const n = parseInt(hex.slice(1), 16);
    const c = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
    v = `rgb(${c(16)},${c(8)},${c(0)})`;
    shadeCache.set(key, v);
  }
  return v;
}

export interface UIView {
  selectedId: number;
  hover: Step | null;
  path: { path: Step[]; cost: number } | null;
  reach: Reach | null;
  target: Unit | null;
  calc: HitCalc | null;
  mode: 'normal' | 'grenade' | 'look';
  grenadeOk: boolean;
}

interface Fx {
  t0: number;
  dur: number;
  draw(ctx: CanvasRenderingContext2D, k: number): void;
}

export class Renderer {
  ctx: CanvasRenderingContext2D;
  cam = { x: 0, y: 0 };
  private camTarget: Point | null = null;
  w = 0;
  h = 0;
  /** Camera zoom. Everything in the world is drawn this many times larger. */
  zoom = 1;
  /** Size of the view in world-drawing pixels, which shrinks as you zoom in. */
  get vw() {
    return this.w / this.zoom;
  }
  get vh() {
    return this.h / this.zoom;
  }
  moves = new Map<number, { from: Step; to: Step; t0: number; dur: number }>();
  private fx: Fx[] = [];
  private flashes = new Map<number, number>();
  private bubbles = new Map<number, { text: string; until: number }>();
  private corpses = new Set<number>();

  constructor(
    public canvas: HTMLCanvasElement,
    private game: () => Game,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
  }

  /** World (tile units, fractional) to screen pixels. */
  toScreen(wx: number, wy: number): Point {
    return { x: ((wx - wy) * TW) / 2 + this.cam.x, y: ((wx + wy) * TH) / 2 + this.cam.y };
  }
  toTile(sx: number, sy: number): Point {
    const a = (sx - this.cam.x) / (TW / 2);
    const b = (sy - this.cam.y) / (TH / 2);
    return { x: Math.floor((a + b) / 2), y: Math.floor((b - a) / 2) };
  }
  centerOn(wx: number, wy: number) {
    this.cam.x = this.vw / 2 - ((wx - wy) * TW) / 2;
    this.cam.y = this.vh / 2 - ((wx + wy) * TH) / 2;
    this.camTarget = null;
  }
  /** Glide the camera over if the point is off screen, or (loosely) just near the edge. */
  focus(wx: number, wy: number, loose = true) {
    const p = this.toScreen(wx, wy);
    const mx = loose ? this.vw * 0.2 : 40;
    const my = loose ? this.vh * 0.25 : 120;
    if (p.x > mx && p.x < this.vw - mx && p.y > my && p.y < this.vh - my) return;
    this.camTarget = { x: this.vw / 2 - ((wx - wy) * TW) / 2, y: this.vh / 2 - ((wx + wy) * TH) / 2 };
  }
  /** Moves the camera by a distance given in screen pixels. */
  pan(dx: number, dy: number) {
    this.cam.x += dx / this.zoom;
    this.cam.y += dy / this.zoom;
    this.camTarget = null;
  }
  /** Zooms by a factor, keeping whatever is under the given screen point where it is. */
  zoomAt(factor: number, sx: number, sy: number) {
    const z = Math.max(0.5, Math.min(2.2, this.zoom * factor));
    this.cam.x += sx / z - sx / this.zoom;
    this.cam.y += sy / z - sy / this.zoom;
    this.zoom = z;
    this.camTarget = null;
  }

  /** The unit drawn under a screen point, if any (sprites stand taller than their tile). */
  pickUnit(sx: number, sy: number): Unit | null {
    const g = this.game();
    sx /= this.zoom;
    sy /= this.zoom;
    let best: Unit | null = null;
    for (const u of g.units) {
      if (!u.alive || (u.side === 'enemy' && !g.seen.player.has(u.id))) continue;
      const p = this.toScreen(u.x + 0.5, u.y + 0.5);
      p.y -= u.level * ROOF_PX;
      const top = u.stance === 'stand' ? 44 : u.stance === 'crouch' ? 32 : 16;
      if (Math.abs(sx - p.x) <= 12 && sy <= p.y + 6 && sy >= p.y - top) if (!best || u.x + u.y > best.x + best.y) best = u;
    }
    return best;
  }

  /**
   * The tile under a screen point. A roof you can see hides whatever is behind it,
   * so a point over a drawn roof or wall top picks the rooftop.
   */
  pick(sx: number, sy: number): Step {
    const g = this.game();
    sx /= this.zoom;
    sy /= this.zoom;
    const r = this.toTile(sx, sy + ROOF_PX);
    const b = g.map.roofAt(r.x, r.y);
    if (b && g.knownRoofs.has(b)) {
      if (g.map.blocksMove(r.x, r.y) || !g.openRoofs().has(b) || g.unitAt(r.x, r.y, 1)) return { ...r, level: 1 };
    }
    return { ...this.toTile(sx, sy), level: 0 };
  }

  // ---------- effects ----------

  addFx(dur: number, draw: Fx['draw']) {
    this.fx.push({ t0: performance.now(), dur, draw });
  }
  animateMove(id: number, from: Step, to: Step, dur: number) {
    this.moves.set(id, { from, to, t0: performance.now(), dur });
  }
  tracer(from: Step, to: Step, dur: number, hit: boolean) {
    this.addFx(dur, (ctx, k) => {
      const a = this.toScreen(from.x + 0.5, from.y + 0.5);
      const b = this.toScreen(to.x + 0.5, to.y + 0.5);
      a.y -= from.level * ROOF_PX;
      b.y -= to.level * ROOF_PX;
      const h = Math.min(1, k * 1.15);
      const t = Math.max(0, h - 0.3);
      ctx.strokeStyle = hit ? '#fff3b0' : '#ffd27a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(a.x + (b.x - a.x) * t, a.y - 20 + (b.y - a.y) * t);
      ctx.lineTo(a.x + (b.x - a.x) * h, a.y - 20 + (b.y - a.y) * h);
      ctx.stroke();
      if (k < 0.25) {
        ctx.fillStyle = 'rgba(255,230,150,0.9)';
        ctx.beginPath();
        ctx.arc(a.x, a.y - 20, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
  arc(from: Step, to: Step, dur: number) {
    this.addFx(dur, (ctx, k) => {
      const a = this.toScreen(from.x + 0.5, from.y + 0.5);
      const b = this.toScreen(to.x + 0.5, to.y + 0.5);
      a.y -= from.level * ROOF_PX;
      b.y -= to.level * ROOF_PX;
      const x = a.x + (b.x - a.x) * k;
      const y = a.y - 20 + (b.y - a.y + 20) * k - Math.sin(k * Math.PI) * 60;
      ctx.fillStyle = '#2d3a22';
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  blast(x: number, y: number, radius: number, level = 0) {
    this.addFx(450, (ctx, k) => {
      const p = this.toScreen(x + 0.5, y + 0.5);
      p.y -= level * ROOF_PX;
      const r = radius * (TW / 2) * (0.3 + 0.7 * k);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(1, 0.5);
      ctx.fillStyle = `rgba(255,${Math.round(200 - 120 * k)},60,${0.75 * (1 - k)})`;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = `rgba(255,240,200,${1 - k})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 10 - 20 * k, 18 * (1 - k * 0.5), 0, Math.PI * 2);
      ctx.fill();
    });
  }
  puff(x: number, y: number, color: string) {
    this.addFx(300, (ctx, k) => {
      const p = this.toScreen(x + 0.5, y + 0.5);
      ctx.fillStyle = color;
      ctx.globalAlpha = 1 - k;
      for (let i = 0; i < 5; i++) {
        const a = i * 1.3;
        ctx.fillRect(p.x + Math.cos(a) * 14 * k - 1.5, p.y - 14 + Math.sin(a) * 9 * k - 10 * k, 3, 3);
      }
      ctx.globalAlpha = 1;
    });
  }
  ripple(x: number, y: number) {
    this.addFx(900, (ctx, k) => {
      const p = this.toScreen(x + 0.5, y + 0.5);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(1, 0.5);
      ctx.strokeStyle = `rgba(255,200,90,${1 - k})`;
      ctx.lineWidth = 2;
      for (const r of [14, 26]) {
        ctx.beginPath();
        ctx.arc(0, 0, r * (0.4 + k), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      this.label(ctx, '?', p.x, p.y - 16, `rgba(255,200,90,${1 - k})`, 15);
    });
  }
  float(at: { x: number; y: number; level?: number }, text: string, color: string, dur = 1100) {
    const { x, y } = at;
    this.addFx(dur, (ctx, k) => {
      const p = this.toScreen(x + 0.5, y + 0.5);
      p.y -= (at.level ?? 0) * ROOF_PX;
      ctx.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3;
      this.label(ctx, text, p.x, p.y - 48 - 26 * k, color, 13);
      ctx.globalAlpha = 1;
    });
  }
  flash(id: number) {
    this.flashes.set(id, performance.now() + 220);
  }
  say(id: number, text: string) {
    this.bubbles.set(id, { text, until: performance.now() + 2600 });
  }

  private label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, size: number) {
    ctx.font = `700 ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(10,12,10,0.85)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  // ---------- drawing ----------

  private diamond(x: number, y: number, inset = 0, lift = 0) {
    const ctx = this.ctx;
    const t = this.toScreen(x + inset, y + inset);
    const r = this.toScreen(x + 1 - inset, y + inset);
    const b = this.toScreen(x + 1 - inset, y + 1 - inset);
    const l = this.toScreen(x + inset, y + 1 - inset);
    ctx.beginPath();
    ctx.moveTo(t.x, t.y - lift);
    ctx.lineTo(r.x, r.y - lift);
    ctx.lineTo(b.x, b.y - lift);
    ctx.lineTo(l.x, l.y - lift);
    ctx.closePath();
  }

  private block(x: number, y: number, h: number, color: string, f: number, inset = 0, base = 0) {
    const ctx = this.ctx;
    const r = this.toScreen(x + 1 - inset, y + inset);
    const b = this.toScreen(x + 1 - inset, y + 1 - inset);
    const l = this.toScreen(x + inset, y + 1 - inset);
    ctx.fillStyle = shade(color, 0.62 * f);
    ctx.beginPath();
    ctx.moveTo(l.x, l.y - base);
    ctx.lineTo(b.x, b.y - base);
    ctx.lineTo(b.x, b.y - h);
    ctx.lineTo(l.x, l.y - h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = shade(color, 0.8 * f);
    ctx.beginPath();
    ctx.moveTo(b.x, b.y - base);
    ctx.lineTo(r.x, r.y - base);
    ctx.lineTo(r.x, r.y - h);
    ctx.lineTo(b.x, b.y - h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = shade(color, f);
    this.diamond(x, y, inset, h);
    ctx.fill();
  }

  private drawObj(kind: ObjKind, x: number, y: number, f: number, fade: boolean) {
    const ctx = this.ctx;
    const c = this.toScreen(x + 0.5, y + 0.5);
    if (fade) ctx.globalAlpha = 0.35;
    switch (kind) {
      case 'wall':
        this.block(x, y, 46, '#b7aa90', f);
        break;
      case 'window':
        ctx.globalAlpha = 1;
        this.block(x, y, 18, '#b7aa90', f);
        ctx.globalAlpha = fade ? 0.12 : 0.28;
        this.block(x, y, 40, '#9fd0e6', f, 0.3, 18);
        ctx.globalAlpha = fade ? 0.35 : 1;
        this.block(x, y, 46, '#b7aa90', f, 0, 40);
        break;
      case 'fence':
        this.block(x, y, 30, '#8d6c42', f, 0.02);
        break;
      case 'crate':
        ctx.globalAlpha = 1;
        this.block(x, y, 20, '#b08448', f, 0.13);
        break;
      case 'sandbag':
        ctx.globalAlpha = 1;
        this.block(x, y, 8, '#b9a87c', f, 0.04);
        this.block(x, y, 15, '#c4b388', f, 0.1, 8);
        break;
      case 'rock':
        ctx.globalAlpha = 1;
        this.block(x, y, 12, '#8b8d8a', f, 0.08);
        this.block(x, y, 18, '#9a9c98', f, 0.24, 12);
        break;
      case 'tree':
        this.block(x, y, 30, '#6b4b2c', f, 0.4);
        for (const [dx, dy, r, col] of [[-9, -34, 15, '#2c5529'], [9, -36, 15, '#31602d'], [0, -48, 17, '#3a7034']] as const) {
          ctx.fillStyle = shade(col, f);
          ctx.beginPath();
          ctx.arc(c.x + dx, c.y + dy, r, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      case 'bush':
        ctx.globalAlpha = 0.92;
        for (const [dx, dy, r, col] of [[-8, -4, 9, '#3b6a31'], [7, -5, 10, '#447838'], [0, -11, 10, '#4d8640']] as const) {
          ctx.fillStyle = shade(col, f);
          ctx.beginPath();
          ctx.arc(c.x + dx, c.y + dy, r, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
    }
    ctx.globalAlpha = 1;
  }

  private drawUnit(u: Unit, wx: number, wy: number, lift: number, selected: boolean, canAct: boolean, now: number) {
    const ctx = this.ctx;
    const p = this.toScreen(wx, wy);
    p.y -= lift;
    const d = DIRS[u.facing];
    let fx = (d.x - d.y) * 2;
    let fy = d.x + d.y;
    const fl = Math.hypot(fx, fy);
    fx /= fl;
    fy /= fl;
    const hit = (this.flashes.get(u.id) ?? 0) > now;
    const body = hit ? '#ffffff' : u.color;
    const dark = shade(u.color, 0.55);

    if (selected || canAct) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(1, 0.5);
      ctx.strokeStyle = selected ? '#f4e9a6' : 'rgba(244,233,166,0.35)';
      ctx.lineWidth = selected ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 17, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 11, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    let top: number;
    if (u.stance === 'prone') {
      top = p.y - 14;
      ctx.strokeStyle = body;
      ctx.lineCap = 'round';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(p.x - fx * 11, p.y - 4 - fy * 11);
      ctx.lineTo(p.x + fx * 6, p.y - 4 + fy * 6);
      ctx.stroke();
      ctx.fillStyle = '#d9b48f';
      ctx.beginPath();
      ctx.arc(p.x + fx * 12, p.y - 6 + fy * 12, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1b1b1b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x + fx * 10, p.y - 3 + fy * 10);
      ctx.lineTo(p.x + fx * 24, p.y - 3 + fy * 24);
      ctx.stroke();
    } else {
      const h = u.stance === 'stand' ? 28 : 17;
      top = p.y - h - 12;
      ctx.fillStyle = dark;
      ctx.fillRect(p.x - 5, p.y - 9, 4, 8);
      ctx.fillRect(p.x + 1, p.y - 9, 4, 8);
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.roundRect(p.x - 7, p.y - h, 14, h - 7, 4);
      ctx.fill();
      ctx.fillStyle = '#d9b48f';
      ctx.beginPath();
      ctx.arc(p.x, p.y - h - 4, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = u.side === 'enemy' ? '#3b1d1d' : dark;
      ctx.beginPath();
      ctx.arc(p.x, p.y - h - 5.5, 5, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = '#1b1b1b';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x + fx * 3, p.y - h * 0.62 + fy * 3);
      ctx.lineTo(p.x + fx * 16, p.y - h * 0.62 + fy * 16);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';

    // health bar: exact for your own people, a rough read for the enemy
    const frac = u.hp / u.maxHp;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(p.x - 13, top - 6, 26, 4);
    ctx.fillStyle = frac > 0.6 ? '#7ed36b' : frac > 0.3 ? '#e6c14a' : '#e0564a';
    ctx.fillRect(p.x - 12, top - 5, 24 * (u.side === 'player' ? frac : Math.ceil(frac * 4) / 4), 2);
    if (u.side === 'player') this.label(ctx, u.name, p.x, top - 13, selected ? '#f4e9a6' : '#dfe6d8', 10);
    if (u.bleed > 0 && u.side === 'player') {
      ctx.fillStyle = '#e0564a';
      ctx.beginPath();
      ctx.moveTo(p.x + 17, top - 9);
      ctx.quadraticCurveTo(p.x + 21, top - 3, p.x + 17, top - 1);
      ctx.quadraticCurveTo(p.x + 13, top - 3, p.x + 17, top - 9);
      ctx.fill();
    }

    const b = this.bubbles.get(u.id);
    if (b && b.until > now) {
      ctx.font = '600 12px system-ui, sans-serif';
      const tw = ctx.measureText(b.text).width + 14;
      const bx = Math.max(6, Math.min(this.vw - tw - 6, p.x - tw / 2));
      const by = top - 44;
      ctx.fillStyle = 'rgba(245,240,220,0.96)';
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, 22, 6);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(p.x - 5, by + 22);
      ctx.lineTo(p.x, by + 28);
      ctx.lineTo(p.x + 5, by + 22);
      ctx.fill();
      ctx.fillStyle = '#1d211b';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.text, bx + 7, by + 11.5);
    }
  }

  draw(ui: UIView) {
    const g = this.game();
    const { ctx } = this;
    const map = g.map;
    const now = performance.now();
    if (this.camTarget) {
      this.cam.x += (this.camTarget.x - this.cam.x) * 0.25;
      this.cam.y += (this.camTarget.y - this.cam.y) * 0.25;
      if (Math.abs(this.camTarget.x - this.cam.x) + Math.abs(this.camTarget.y - this.cam.y) < 1) this.camTarget = null;
    }
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr * this.zoom, 0, 0, dpr * this.zoom, 0, 0);
    ctx.fillStyle = '#0c0f0d';
    ctx.fillRect(0, 0, this.vw + 1, this.vh + 1);

    const sel = g.units[ui.selectedId];
    const selAp = sel && g.canControl(sel) ? sel.ap : -1;

    // ground
    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) {
        const i = map.idx(x, y);
        if (!g.explored[i]) continue;
        const c = this.toScreen(x + 0.5, y + 0.5);
        if (c.x < -TW || c.x > this.vw + TW || c.y < -TH || c.y > this.vh + TH * 3) continue;
        const vis = g.visible[i] === 1;
        const tone = (vis ? 1 : 0.42) * (1 + (((x * 7 + y * 13) % 5) - 2) * 0.025);
        ctx.fillStyle = shade(GROUND[map.ground[i]], tone);
        this.diamond(x, y);
        ctx.fill();
        if (map.rubble[i]) {
          ctx.fillStyle = shade('#3d382f', vis ? 1 : 0.5);
          for (const [dx, dy] of [[-9, 1], [4, -4], [8, 3], [-2, 5], [0, -1]]) ctx.fillRect(c.x + dx, c.y + dy, 4, 2.5);
        }
        if (ui.reach && selAp >= 0 && ui.mode === 'normal' && ui.reach.cost[i] <= selAp && ui.reach.cost[i] > 0) {
          ctx.fillStyle = 'rgba(150,200,255,0.15)';
          this.diamond(x, y, 0.04);
          ctx.fill();
        }
      }
    }

    // ground overlays
    if (ui.mode === 'grenade' && ui.hover) {
      for (let y = ui.hover.y - 2; y <= ui.hover.y + 2; y++)
        for (let x = ui.hover.x - 2; x <= ui.hover.x + 2; x++) {
          if (!map.inBounds(x, y) || Math.hypot(x - ui.hover.x, y - ui.hover.y) > 2.5) continue;
          ctx.fillStyle = ui.grenadeOk ? 'rgba(255,140,60,0.3)' : 'rgba(160,160,160,0.25)';
          this.diamond(x, y, 0.04);
          ctx.fill();
        }
    }
    if (ui.path && sel) {
      let spent = 0;
      let at: Step = { x: sel.x, y: sel.y, level: sel.level };
      for (const p of ui.path.path) {
        spent += stepCost(map, sel.stance, at.x, at.y, p.x, p.y, at.level, p.level);
        at = p;
        if (p.level) continue; // rooftop steps are drawn later, on top of the roof
        const c = this.toScreen(p.x + 0.5, p.y + 0.5);
        ctx.fillStyle = spent <= sel.ap ? 'rgba(244,233,166,0.9)' : 'rgba(224,86,74,0.8)';
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, 5, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (ui.hover && !ui.hover.level && map.inBounds(ui.hover.x, ui.hover.y) && g.explored[map.idx(ui.hover.x, ui.hover.y)]) {
      ctx.strokeStyle = ui.target ? 'rgba(224,86,74,0.9)' : 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 1.5;
      this.diamond(ui.hover.x, ui.hover.y, 0.03);
      ctx.stroke();
    }
    const tiles = map.w * map.h;
    for (const [key, pile] of g.ground) {
      const i = key % tiles;
      if (!pile.length || key >= tiles || !g.explored[i]) continue;
      const c = this.toScreen((i % map.w) + 0.5, Math.floor(i / map.w) + 0.5);
      const f = g.visible[i] ? 1 : 0.5;
      ctx.fillStyle = shade('#6f6243', f);
      ctx.beginPath();
      ctx.roundRect(c.x - 15, c.y - 3, 11, 8, 2);
      ctx.fill();
      ctx.fillStyle = shade('#f4e9a6', f);
      ctx.fillRect(c.x - 12, c.y - 1, 5, 1.5);
    }
    for (const [id, p] of g.ghosts) {
      if (g.seen.player.has(id)) continue;
      const c = this.toScreen(p.x + 0.5, p.y + 0.5);
      ctx.fillStyle = 'rgba(224,86,74,0.3)';
      ctx.beginPath();
      ctx.roundRect(c.x - 6, c.y - 26, 12, 22, 4);
      ctx.fill();
      this.label(ctx, '?', c.x, c.y - 34, 'rgba(240,130,120,0.85)', 13);
    }
    for (const u of g.units) {
      if (u.alive) continue;
      const i = map.idx(u.x, u.y);
      if (g.visible[i]) this.corpses.add(u.id);
      if (!this.corpses.has(u.id) && u.side !== 'player') continue;
      const c = this.toScreen(u.x + 0.5, u.y + 0.5);
      ctx.fillStyle = shade(u.color, g.visible[i] ? 0.5 : 0.28);
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, 13, 5, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = shade('#6b1a14', g.visible[i] ? 1 : 0.5);
      ctx.beginPath();
      ctx.ellipse(c.x + 5, c.y + 2, 7, 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // things that stand up, back to front
    const unitAt = new Map<number, Unit>();
    const near = new Set<number>();
    for (const u of g.units) {
      if (!u.alive || (u.side === 'enemy' && !g.seen.player.has(u.id))) continue;
      unitAt.set(map.idx(u.x, u.y) + u.level * tiles, u);
      if (!u.level) near.add(map.idx(u.x, u.y));
    }
    if (ui.hover && !ui.hover.level && map.inBounds(ui.hover.x, ui.hover.y)) near.add(map.idx(ui.hover.x, ui.hover.y));
    const openRoofs = g.openRoofs();
    const roofStep = new Map<number, boolean>(); // rooftop tiles on the previewed path -> affordable?
    if (ui.path && sel) {
      let spent = 0;
      let at: Step = { x: sel.x, y: sel.y, level: sel.level };
      for (const p of ui.path.path) {
        spent += stepCost(map, sel.stance, at.x, at.y, p.x, p.y, at.level, p.level);
        at = p;
        if (p.level) roofStep.set(map.idx(p.x, p.y), spent <= sel.ap);
      }
    }
    const drawMover = (u: Unit) => {
      let wx = u.x + 0.5;
      let wy = u.y + 0.5;
      let lift = u.level * ROOF_PX;
      const mv = this.moves.get(u.id);
      if (mv) {
        const k = (now - mv.t0) / mv.dur;
        if (k >= 1) this.moves.delete(u.id);
        else {
          wx = mv.from.x + (mv.to.x - mv.from.x) * k + 0.5;
          wy = mv.from.y + (mv.to.y - mv.from.y) * k + 0.5;
          lift = (mv.from.level + (mv.to.level - mv.from.level) * k) * ROOF_PX;
        }
      }
      this.drawUnit(u, wx, wy, lift, u.id === ui.selectedId, u.side === 'player' && g.canControl(u) && !g.busy, now);
    };
    const behind = (x: number, y: number) =>
      (x > 0 && y > 0 && near.has(map.idx(x - 1, y - 1))) || (x > 0 && near.has(map.idx(x - 1, y))) || (y > 0 && near.has(map.idx(x, y - 1)));

    for (let s = 0; s <= map.w + map.h - 2; s++) {
      for (let x = Math.max(0, s - map.h + 1); x <= Math.min(map.w - 1, s); x++) {
        const y = s - x;
        const i = map.idx(x, y);
        const b = map.roof[i];
        const roofed = b > 0 && g.knownRoofs.has(b);
        if (!g.explored[i] && !roofed) continue;
        const o = map.objs[i];
        const u = unitAt.get(i);
        const up = unitAt.get(i + tiles);
        if (!o && !u && !roofed) continue;
        const c = this.toScreen(x + 0.5, y + 0.5);
        if (c.x < -TW || c.x > this.vw + TW || c.y < -TH || c.y > this.vh + TH * 5) continue;
        const f = g.visible[i] ? 1 : g.explored[i] ? 0.45 : 0.6;
        const fade = behind(x, y);
        if (o && o.kind !== 'bush' && g.explored[i]) this.drawObj(o.kind, x, y, f, fade);
        if (u) drawMover(u);
        if (o && o.kind === 'bush') this.drawObj('bush', x, y, f, false);
        if (roofed) {
          const solid = !!o && map.blocksMove(x, y);
          const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => map.roofAt(x + dx, y + dy) !== b);
          if (!solid && edge) {
            // a doorway: open below, lintel above
            if (fade) ctx.globalAlpha = 0.35;
            this.block(x, y, ROOF_PX, '#b7aa90', f, 0, 36);
            ctx.globalAlpha = 1;
          } else if (!solid && (!openRoofs.has(b) || up)) {
            // the roof itself, lifted off any building the squad is inside or has a target in
            ctx.globalAlpha = fade ? 0.35 : openRoofs.has(b) ? 0.45 : 1;
            ctx.fillStyle = shade('#857a68', g.explored[i] ? 1 : 0.9);
            this.diamond(x, y, 0, ROOF_PX);
            ctx.fill();
            ctx.strokeStyle = 'rgba(0,0,0,0.12)';
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
          const pile = g.ground.get(i + tiles);
          if (pile?.length) {
            ctx.fillStyle = '#6f6243';
            ctx.beginPath();
            ctx.roundRect(c.x - 15, c.y - 3 - ROOF_PX, 11, 8, 2);
            ctx.fill();
          }
          const step = roofStep.get(i);
          if (step !== undefined) {
            ctx.fillStyle = step ? 'rgba(244,233,166,0.95)' : 'rgba(224,86,74,0.85)';
            ctx.beginPath();
            ctx.ellipse(c.x, c.y - ROOF_PX, 5, 2.5, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          if (ui.hover?.level && ui.hover.x === x && ui.hover.y === y) {
            ctx.strokeStyle = ui.target ? 'rgba(224,86,74,0.9)' : 'rgba(255,255,255,0.8)';
            ctx.lineWidth = 1.5;
            this.diamond(x, y, 0.03, ROOF_PX);
            ctx.stroke();
          }
          if (up) drawMover(up);
        }
      }
    }

    // aiming line
    if (ui.target && ui.calc && sel) {
      const a = this.toScreen(sel.x + 0.5, sel.y + 0.5);
      const b = this.toScreen(ui.target.x + 0.5, ui.target.y + 0.5);
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = ui.calc.blocked ? 'rgba(160,160,160,0.7)' : ui.calc.chance >= 60 ? 'rgba(126,211,107,0.85)' : ui.calc.chance >= 30 ? 'rgba(230,193,74,0.85)' : 'rgba(224,86,74,0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 18 - sel.level * ROOF_PX);
      ctx.lineTo(b.x, b.y - 14 - ui.target.level * ROOF_PX);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (g.night) {
      // moonlight: everything cooler and dimmer, effects and labels left bright on top
      ctx.fillStyle = 'rgba(14, 22, 58, 0.42)';
      ctx.fillRect(0, 0, this.vw, this.vh);
    }
    this.fx = this.fx.filter((f) => now - f.t0 < f.dur);
    for (const f of this.fx) f.draw(ctx, (now - f.t0) / f.dur);
  }
}
