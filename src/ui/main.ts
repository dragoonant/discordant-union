import './style.css';
import { hitChance, MAX_AIM } from '../sim/combat';
import { Game, GRENADE_AP, GRENADE_RANGE, STANCE_AP } from '../sim/game';
import { computeReach, findPath } from '../sim/path';
import { createDepotScenario } from '../sim/scenario';
import { BodyPart, facingTo, GameEvent, Point, Stance, Unit } from '../sim/types';
import { bark, Bark } from './barks';
import { Renderer, UIView } from './render';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
const tip = $('tip');
const logEl = $('log');
const banner = $('banner');

let game: Game;
const view = new Renderer(canvas, () => game);
const ui: UIView & { aim: number; part: BodyPart; burst: boolean } = {
  selectedId: 0,
  hover: null,
  path: null,
  reach: null,
  target: null,
  calc: null,
  mode: 'normal',
  grenadeOk: false,
  aim: 0,
  part: 'torso',
  burst: false,
};
const mouse = { x: 0, y: 0, inside: false };
const keys = new Set<string>();
let hudStamp = '';
let reachKey = '';
let started = false;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const selected = (): Unit | undefined => game.units[ui.selectedId];
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

function log(text: string, cls = '') {
  const d = document.createElement('div');
  d.textContent = text;
  if (cls) d.className = cls;
  logEl.appendChild(d);
  while (logEl.children.length > 6) logEl.firstChild!.remove();
}

function say(u: Unit, kind: Bark, chance = 1) {
  if (u.side !== 'player' || !u.alive || Math.random() > chance) return;
  const line = bark(u.name, kind);
  if (!line) return;
  view.say(u.id, line);
  log(`${u.name}: "${line}"`, 'say');
}

async function showBanner(text: string, color: string, ms: number) {
  banner.textContent = text;
  banner.style.color = color;
  banner.classList.add('show');
  await sleep(ms);
  banner.classList.remove('show');
}

const who = (u: Unit) => (u.side === 'player' ? u.name : `the ${u.kind.toLowerCase()}`);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Plays one game event on screen. The game waits for this before carrying on. */
async function present(ev: GameEvent): Promise<void> {
  const g = game;
  const tileVisible = (p: Point) => g.map.inBounds(p.x, p.y) && g.visible[g.map.idx(p.x, p.y)] === 1;
  switch (ev.type) {
    case 'move': {
      const u = g.unit(ev.unitId);
      if (u.side === 'enemy' && !g.seen.player.has(u.id)) return;
      const dur = u.stance === 'prone' ? 210 : u.stance === 'crouch' ? 150 : 105;
      view.animateMove(u.id, ev.from, ev.to, dur);
      if (u.side === 'enemy') view.focus(u.x, u.y);
      await sleep(dur);
      return;
    }
    case 'shot': {
      const s = g.unit(ev.shooterId);
      const seen = s.side === 'player' || g.seen.player.has(s.id);
      if (!seen && !tileVisible(ev.to)) return;
      if (s.side === 'enemy') view.focus(seen ? s.x : ev.to.x, seen ? s.y : ev.to.y);
      const dur = 70 + Math.hypot(ev.to.x - ev.from.x, ev.to.y - ev.from.y) * 13;
      view.tracer(ev.from, ev.to, dur, ev.hit);
      await sleep(dur + 50);
      if (!ev.hit && s.side === 'player') {
        log(`${s.name} misses.`);
        say(s, 'miss', 0.2);
      }
      return;
    }
    case 'damage': {
      const t = g.unit(ev.unitId);
      const by = g.unit(ev.byId);
      if (t.side === 'enemy' && !tileVisible(t) && !ev.killed) return;
      view.flash(t.id);
      view.float(t.x, t.y, ev.killed ? `-${ev.amount} ✕` : `-${ev.amount}${ev.part !== 'torso' ? ' ' + ev.part : ''}`, t.side === 'player' ? '#ff9d92' : '#ffe9a0');
      const how = ev.stray ? 'is caught by' : 'takes';
      log(`${cap(who(t))} ${how} ${ev.amount}${ev.stray ? '' : ` to the ${ev.part}`} from ${who(by)}${ev.killed ? ' and goes down.' : '.'}`, t.side === 'player' ? 'bad' : ev.killed ? 'good' : '');
      if (ev.killed && by.side === 'player' && t.side === 'enemy') say(by, 'kill', 0.8);
      else if (!ev.killed) say(t, 'hurt', 0.6);
      await sleep(ev.killed ? 380 : 220);
      return;
    }
    case 'objHit':
      if (!tileVisible(ev)) return;
      view.puff(ev.x, ev.y, ev.kind === 'wall' ? '#d8d0bd' : '#c9a66a');
      if (ev.destroyed) log(`The ${ev.kind} is blown apart.`);
      return;
    case 'grenade':
      view.arc(ev.from, ev.to, 420);
      await sleep(420);
      return;
    case 'explosion':
      view.blast(ev.x, ev.y, ev.radius);
      await sleep(260);
      return;
    case 'reload':
      if (g.unit(ev.unitId).side === 'player') log(`${g.unit(ev.unitId).name} reloads.`);
      return;
    case 'spotted': {
      const t = g.unit(ev.unitId);
      const by = g.unit(ev.byId);
      view.float(t.x, t.y, '!', '#ff8a7a', 900);
      // on your own turn the camera only moves if he is actually off screen, so it never slides under the cursor
      view.focus(t.x, t.y, g.active === 'enemy' && !g.awaitingPlayer);
      log(`${cap(who(t))} spotted.`);
      if (by.side === 'player') say(by, 'spot', 0.7);
      await sleep(450);
      return;
    }
    case 'noise':
      view.ripple(ev.x, ev.y);
      log('Gunfire, somewhere out of sight.');
      await sleep(160);
      return;
    case 'interrupt': {
      if (ev.side === 'player') {
        ui.selectedId = ev.unitIds[0];
        const names = ev.unitIds.map((id) => g.unit(id).name).join(', ');
        log(`Interrupt! ${names} can act.`, 'good');
        say(g.unit(ev.unitIds[0]), 'interrupt');
        view.focus(g.unit(ev.againstId).x, g.unit(ev.againstId).y);
        await showBanner('INTERRUPT', '#f4e9a6', 800);
      } else {
        log('The enemy reacts first!', 'bad');
        await showBanner('ENEMY INTERRUPT', '#ff8a7a', 800);
      }
      return;
    }
    case 'interruptEnd':
      return;
    case 'turn':
      if (ev.side === 'player') {
        if (!selected()?.alive) ui.selectedId = g.alive('player')[0]?.id ?? 0;
        log(`— Turn ${ev.turn} —`);
        await showBanner('YOUR TURN', '#e4e8dc', 450);
      } else {
        await showBanner('ENEMY TURN', '#ff8a7a', 450);
      }
      return;
    case 'end':
      await sleep(700);
      $('end-title').textContent = ev.winner === 'player' ? 'Depot secured' : 'Wiped out';
      $('end-text').textContent =
        ev.winner === 'player'
          ? `All eight down in ${g.turn} turns, with ${g.alive('player').length} of 4 mercs still standing.`
          : 'Nobody walked out. Slow down, use cover, and keep some AP back for their turn.';
      $('end').classList.remove('hidden');
      return;
  }
}

// ---------- input ----------

function updateHover() {
  ui.path = null;
  ui.target = null;
  ui.calc = null;
  ui.grenadeOk = false;
  const u = selected();
  const g = game;
  ui.hover = mouse.inside ? view.toTile(mouse.x, mouse.y) : null;
  if (!started || !ui.hover || !u || !g.canControl(u) || g.busy) return;
  const h = ui.hover;
  if (ui.mode === 'grenade') {
    const d = Math.hypot(h.x - u.x, h.y - u.y);
    ui.grenadeOk = g.map.inBounds(h.x, h.y) && d <= GRENADE_RANGE && d >= 1 && u.ap >= GRENADE_AP && u.grenades > 0;
    return;
  }
  if (ui.mode === 'look') return;
  const picked = view.pickUnit(mouse.x, mouse.y);
  if (picked && picked.side === 'enemy') {
    ui.hover = { x: picked.x, y: picked.y };
    ui.target = picked;
    const burst = ui.burst && !!u.weapon.burst;
    const base = burst ? u.weapon.apBurst! : u.weapon.apSingle;
    ui.aim = Math.max(0, Math.min(ui.aim, MAX_AIM, u.ap - base));
    ui.calc = hitChance(g, u, picked, { aim: ui.aim, part: ui.part, burst });
    return;
  }
  if (picked || !g.map.inBounds(h.x, h.y) || !g.explored[g.map.idx(h.x, h.y)]) return;
  ui.path = findPath(g, u, h.x, h.y, true);
}

function renderTip() {
  const u = selected();
  let html = '';
  if (u && ui.target && ui.calc) {
    const c = ui.calc;
    const t = ui.target;
    const frac = t.hp / t.maxHp;
    const state = frac > 0.75 ? 'healthy' : frac > 0.4 ? 'wounded' : 'badly hurt';
    const col = c.chance >= 60 ? 'var(--good)' : c.chance >= 30 ? 'var(--warn)' : 'var(--bad)';
    const rows = c.mods.map((m) => `<tr><td>${esc(m.label)}</td><td class="${m.value > 0 ? 'pos' : 'neg'}">${m.value > 0 ? '+' : ''}${m.value}</td></tr>`).join('');
    let warn = '';
    if (c.blocked) warn = 'No line of fire';
    else if (u.ammo <= 0) warn = 'Empty — reload (R)';
    else if (u.ap < c.ap) warn = `Needs ${c.ap} AP`;
    html = `<div class="head"><span>${esc(t.kind)}</span><span class="sub">${t.stance === 'stand' ? 'standing' : t.stance === 'crouch' ? 'crouched' : 'prone'} · ${state}</span></div>
      <div class="chance" style="color:${c.blocked ? 'var(--dim)' : col}">${c.blocked ? '—' : c.chance + '%'} <span class="sub">${ui.part}${ui.burst && u.weapon.burst ? ' · burst' : ''}</span></div>
      ${c.blocked ? '' : `<table>${rows}</table>`}
      ${warn ? `<div class="warn">${warn}</div>` : `<div class="sub">${c.ap} AP of ${u.ap} · right-click to aim · T body part</div>`}`;
  } else if (u && ui.mode === 'grenade' && ui.hover) {
    html = ui.grenadeOk ? `<div class="head"><span>Throw grenade</span><span>${GRENADE_AP} AP</span></div>` : `<div class="warn">${u.grenades <= 0 ? 'No grenades' : u.ap < GRENADE_AP ? `Needs ${GRENADE_AP} AP` : 'Out of range'}</div>`;
  } else if (u && ui.mode === 'look' && ui.hover) {
    html = '<div class="head"><span>Turn to face</span><span>1 AP</span></div>';
  } else if (u && ui.path) {
    const ok = ui.path.cost <= u.ap;
    html = `<div class="head"><span>Move</span><span class="${ok ? '' : 'warn'}">${ui.path.cost} AP</span></div>${ok ? '' : `<div class="sub">${u.name} has ${u.ap} — will stop short</div>`}`;
  }
  if (!html || !mouse.inside || game.busy) {
    tip.style.display = 'none';
    return;
  }
  tip.innerHTML = html;
  tip.style.display = 'block';
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.min(window.innerWidth - r.width - 8, mouse.x + 18) + 'px';
  tip.style.top = Math.max(8, Math.min(window.innerHeight - r.height - 8, mouse.y - r.height / 2)) + 'px';
}

function renderHud() {
  const g = game;
  const u = selected();
  const stamp = [g.version, ui.selectedId, ui.mode, ui.burst, ui.part, g.busy, g.awaitingPlayer].join('|');
  if (stamp === hudStamp) return;
  hudStamp = stamp;

  const status = $('status');
  const yours = g.active === 'player' && !g.interrupt;
  status.className = g.awaitingPlayer ? 'interrupt' : yours ? '' : 'enemy';
  status.textContent = g.awaitingPlayer ? 'Interrupt — act, then resume' : yours ? `Turn ${g.turn} · your move` : g.interrupt ? 'Enemy interrupt' : 'Enemy turn';
  const end = $<HTMLButtonElement>('endturn');
  end.textContent = g.awaitingPlayer ? 'Resume' : 'End turn';
  end.disabled = g.over || g.busy || (!g.awaitingPlayer && g.active !== 'player');

  $('mercs').innerHTML = g.units
    .filter((m) => m.side === 'player')
    .map((m, i) => {
      const f = m.hp / m.maxHp;
      const cls = ['merc', m.id === ui.selectedId ? 'sel' : '', m.alive ? '' : 'dead', m.alive && !g.canControl(m) ? 'locked' : ''].join(' ');
      const hpCol = f > 0.6 ? 'var(--good)' : f > 0.3 ? 'var(--warn)' : 'var(--bad)';
      return `<div class="${cls}" style="--c:${m.color}" data-merc="${m.id}">
        <div class="n">${i + 1} ${esc(m.name)} <span>${esc(m.kind)}</span></div>
        <div class="bar"><i style="width:${f * 100}%;background:${hpCol}"></i></div>
        ${
          m.alive
            ? `<div class="row"><span>HP <b>${m.hp}</b>/${m.maxHp}</span><span class="ap">AP <b>${m.ap}</b></span></div>
        <div class="row"><span>${esc(m.weapon.name)}</span></div>
        <div class="row"><span><b>${m.ammo}</b>/${m.weapon.magSize} +${m.mags}${m.grenades ? ' · ' + '◆'.repeat(m.grenades) : ''}</span><span>${m.stance}</span></div>`
            : '<div class="row"><span>Killed in action</span></div>'
        }
      </div>`;
    })
    .join('');

  const can = !!u && g.canControl(u) && !g.busy;
  const btn = (act: string, label: string, key: string, enabled: boolean, on = false) =>
    `<button data-act="${act}" class="${on ? 'on' : ''}" ${enabled ? '' : 'disabled'}>${label}<kbd>${key}</kbd></button>`;
  $('actions').innerHTML = u
    ? [
        btn('stand', 'Stand', 'S', can && u.stance !== 'stand', u.stance === 'stand'),
        btn('crouch', 'Crouch', 'C', can && u.stance !== 'crouch', u.stance === 'crouch'),
        btn('prone', 'Prone', 'P', can && u.stance !== 'prone', u.stance === 'prone'),
        btn('part', cap(ui.part), 'T', can),
        btn('burst', 'Burst', 'B', can && !!u.weapon.burst, ui.burst && !!u.weapon.burst),
        btn('grenade', `Grenade ×${u.grenades}`, 'G', can && u.grenades > 0, ui.mode === 'grenade'),
        btn('reload', 'Reload', 'R', can && u.mags > 0 && u.ammo < u.weapon.magSize && u.ap >= u.weapon.apReload),
        btn('look', 'Look', 'L', can && u.ap >= 1, ui.mode === 'look'),
      ].join('')
    : '';
}

async function command(fn: () => Promise<unknown>) {
  tip.style.display = 'none';
  await fn();
  updateHover();
}

function select(id: number) {
  const u = game.units[id];
  if (!u || u.side !== 'player' || !u.alive) return;
  ui.selectedId = id;
  ui.mode = 'normal';
  ui.aim = 0;
  view.focus(u.x, u.y);
  updateHover();
}

function doAction(act: string) {
  const u = selected();
  const g = game;
  if (act === 'endturn') return void command(() => g.endTurn());
  if (!u || !g.canControl(u) || g.busy) return;
  switch (act) {
    case 'stand':
    case 'crouch':
    case 'prone':
      if (u.ap < STANCE_AP) log(`${u.name} is out of AP.`);
      return void command(() => g.cmdStance(u, act as Stance));
    case 'reload':
      return void command(() => g.cmdReload(u));
    case 'burst':
      ui.burst = !ui.burst;
      break;
    case 'part':
      ui.part = ui.part === 'torso' ? 'head' : ui.part === 'head' ? 'legs' : 'torso';
      break;
    case 'grenade':
      ui.mode = ui.mode === 'grenade' ? 'normal' : 'grenade';
      break;
    case 'look':
      ui.mode = ui.mode === 'look' ? 'normal' : 'look';
      break;
  }
  updateHover();
}

async function onClick() {
  const g = game;
  if (!started || g.busy || g.over) return;
  const picked = view.pickUnit(mouse.x, mouse.y);
  if (picked && picked.side === 'player' && ui.mode === 'normal') return select(picked.id);
  const u = selected();
  const h = view.toTile(mouse.x, mouse.y);
  if (!u || !g.canControl(u)) return;
  if (ui.mode === 'grenade') {
    if (!ui.grenadeOk) return;
    ui.mode = 'normal';
    return command(() => g.cmdGrenade(u, h.x, h.y));
  }
  if (ui.mode === 'look') {
    ui.mode = 'normal';
    return command(() => g.cmdFace(u, facingTo(h.x - u.x, h.y - u.y)));
  }
  if (ui.target && ui.calc) {
    const c = ui.calc;
    if (c.blocked) return log(`${u.name} has no line of fire.`);
    if (u.ammo <= 0) return (log(`${u.name} is empty.`), say(u, 'empty'));
    if (u.ap < c.ap) return log(`${u.name} needs ${c.ap} AP for that shot.`);
    const t = ui.target;
    const opts = { aim: ui.aim, part: ui.part, burst: ui.burst && !!u.weapon.burst };
    return command(async () => {
      await g.cmdShoot(u, t, opts);
      if (u.alive && u.ammo === 0) say(u, 'empty', 0.7);
    });
  }
  if (ui.path) {
    const path = ui.path.path;
    return command(async () => {
      const r = await g.cmdMove(u, path);
      if (r === 'noap') log(`${u.name} is out of AP.`);
    });
  }
}

function bumpAim(d: number) {
  if (!ui.target) return;
  ui.aim = (ui.aim + d + MAX_AIM + 1) % (MAX_AIM + 1);
  const before = ui.aim;
  updateHover();
  if (ui.aim < before) ui.aim = d > 0 ? 0 : ui.aim; // could not afford more: wrap back to a snap shot
  updateHover();
}

let drag: { x: number; y: number; moved: boolean } | null = null;
canvas.addEventListener('mousemove', (e) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  mouse.inside = true;
  if (drag) {
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (drag.moved || Math.abs(dx) + Math.abs(dy) > 5) {
      drag.moved = true;
      view.pan(dx, dy);
      drag.x = e.clientX;
      drag.y = e.clientY;
    }
  }
  updateHover();
});
canvas.addEventListener('mouseleave', () => {
  mouse.inside = false;
  drag = null;
  updateHover();
});
canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0) drag = { x: e.clientX, y: e.clientY, moved: false };
});
canvas.addEventListener('mouseup', (e) => {
  if (e.button === 0) void onClick();
  else if (drag && !drag.moved && e.button === 2) {
    if (ui.mode !== 'normal') ui.mode = 'normal';
    else bumpAim(1);
    updateHover();
  }
  drag = null;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (ui.target) bumpAim(e.deltaY < 0 ? 1 : -1);
  },
  { passive: false },
);

document.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act],[data-merc]');
  if (!el) return;
  if (el.dataset.merc) select(+el.dataset.merc);
  else if (el.dataset.act) doAction(el.dataset.act);
});
$('endturn').addEventListener('click', () => doAction('endturn'));
$('help-btn').addEventListener('click', () => $('intro').classList.toggle('hidden'));
$('begin').addEventListener('click', () => {
  $('intro').classList.add('hidden');
  started = true;
});
$('restart').addEventListener('click', () => newGame());

const KEYS: Record<string, string> = { s: 'stand', c: 'crouch', p: 'prone', r: 'reload', b: 'burst', g: 'grenade', l: 'look', t: 'part', enter: 'endturn' };
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k.startsWith('arrow')) {
    keys.add(k);
    e.preventDefault();
    return;
  }
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!started) {
    if (k === 'enter' || k === ' ') $('begin').click();
    return;
  }
  if (k === 'h') return $('intro').classList.toggle('hidden');
  if (k === 'escape') {
    ui.mode = 'normal';
    $('intro').classList.add('hidden');
    return updateHover();
  }
  const mercs = game.units.filter((u) => u.side === 'player');
  if (k >= '1' && k <= '9' && mercs[+k - 1]) return select(mercs[+k - 1].id);
  if (k === 'tab') {
    e.preventDefault();
    const live = game.alive('player').filter((u) => game.canControl(u));
    if (live.length) select(live[(live.findIndex((u) => u.id === ui.selectedId) + 1) % live.length].id);
    return;
  }
  if (KEYS[k]) {
    e.preventDefault();
    doAction(KEYS[k]);
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
window.addEventListener('resize', () => view.resize());

function newGame() {
  game = new Game(createDepotScenario(), (Math.random() * 2 ** 31) | 0);
  game.onEvent = present;
  ui.selectedId = 0;
  ui.mode = 'normal';
  ui.aim = 0;
  hudStamp = '';
  logEl.innerHTML = '';
  $('end').classList.add('hidden');
  view.resize();
  view.centerOn(9, 19);
  log('Four in. Eight to find.');
  Object.assign(window, { game, __view: view }); // handy in the console and for automated play
}

function frame() {
  const step = 14;
  if (keys.has('arrowleft')) view.pan(step, 0);
  if (keys.has('arrowright')) view.pan(-step, 0);
  if (keys.has('arrowup')) view.pan(0, step);
  if (keys.has('arrowdown')) view.pan(0, -step);

  const u = selected();
  if (u && game.canControl(u) && !game.busy) {
    const key = [u.id, u.x, u.y, u.ap, u.stance, game.version].join(',');
    if (key !== reachKey) {
      reachKey = key;
      ui.reach = computeReach(game, u, u.ap, true);
      updateHover();
    }
  } else {
    ui.reach = null;
    reachKey = '';
  }
  view.draw(ui);
  renderHud();
  renderTip();
  requestAnimationFrame(frame);
}

newGame();
requestAnimationFrame(frame);
