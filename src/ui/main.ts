import './style.css';
import { hitChance, MAX_AIM } from '../sim/combat';
import { BattleReport, Campaign } from '../campaign/campaign';
import { BRIEFING, epilogue } from '../campaign/ending';
import { Bark, barkLine } from '../data/mercs';
import { sectorDef } from '../campaign/world';
import { aidCost, DROP_AP, Game, GRENADE_AP, grenadeRange, PICKUP_AP, STANCE_AP, SWAP_AP, WEAR_AP } from '../sim/game';
import { def, grenades, ITEMS, itemLabel, PACK_SLOTS, sellValue, spareRounds } from '../sim/items';
import { computeReach, findPath } from '../sim/path';
import { GameMap } from '../sim/map';
import { moraleWord, TRAITS } from '../sim/traits';
import { BodyPart, facingTo, GameEvent, Point, Stance, Step, Unit } from '../sim/types';
import { ambience, initAudio, music, sfx, speak, toggleMute } from './audio';
import { LapApp, lapAction, lapInput, newLapView, renderLaptop } from './laptop';
import { portrait } from './portrait';
import { Renderer, UIView } from './render';
import { renderStrategic, StratView } from './strategic';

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
let helpSeen = false;
let invOpen = false;
let campaign: Campaign;
let retreatArmed = false;
const strat: StratView = { selected: 'A4', report: null, confirmDismiss: '', confirmNew: false, canRetry: false };
const SAVE_KEY = 'discordant-union-campaign';
/** The campaign as it stood when the last battle began, in case that battle kills the player's character. */
const BATTLE_KEY = SAVE_KEY + '-battle';
let lap = newLapView();
let shopMerc = '';

/** True on phones and tablets, where there is no hover and no right button. */
const coarse = matchMedia('(pointer: coarse)').matches;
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

function say(u: Unit, kind: Bark, chance = 1, about?: string) {
  if (u.side !== 'player' || !u.alive || Math.random() > chance) return;
  const line = barkLine(campaign.def(u.name), kind, about);
  if (!line) return;
  view.say(u.id, line.text);
  log(`${u.name}: "${line.text}"`, 'say');
  speak(u.name, line.clips);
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
      const dur = ev.from.level !== ev.to.level ? 420 : u.stance === 'prone' ? 210 : u.stance === 'crouch' ? 150 : 105;
      view.animateMove(u.id, ev.from, ev.to, dur);
      if (ev.from.level !== ev.to.level) sfx.climb();
      else sfx.step();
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
      sfx.shot(s.weapon.id);
      music('battle');
      await sleep(dur + 50);
      if (!ev.hit && s.side === 'player') {
        log(ev.stoppedBy ? `${s.name}'s shot hits the ${ev.stoppedBy}.` : `${s.name} misses.`);
        say(s, 'miss', 0.2);
      }
      return;
    }
    case 'damage': {
      const t = g.unit(ev.unitId);
      const by = g.unit(ev.byId);
      if (t.side === 'enemy' && !tileVisible(t) && !ev.killed) return;
      view.flash(t.id);
      sfx.hit();
      if (ev.armorBroke) log(`${cap(who(t))}'s ${ev.armorBroke.toLowerCase()} is wrecked.`, t.side === 'player' ? 'bad' : '');
      view.float(t, ev.killed ? `-${ev.amount} ✕` : `-${ev.amount}${ev.part !== 'torso' ? ' ' + ev.part : ''}`, t.side === 'player' ? '#ff9d92' : '#ffe9a0');
      const how = ev.stray ? 'is caught by' : 'takes';
      log(`${cap(who(t))} ${how} ${ev.amount}${ev.stray ? '' : ` to the ${ev.part}`} from ${who(by)}${ev.killed ? ' and goes down.' : '.'}`, t.side === 'player' ? 'bad' : ev.killed ? 'good' : '');
      if (ev.killed && by.side === 'player' && t.side === 'enemy') say(by, 'kill', 0.8);
      else if (!ev.killed) say(t, 'hurt', 0.6);
      await sleep(ev.killed ? 380 : 220);
      return;
    }
    case 'objHit':
      if (!tileVisible(ev)) return;
      sfx.thud(ev.kind);
      view.puff(ev.x, ev.y, ev.kind === 'wall' ? '#d8d0bd' : '#c9a66a');
      if (ev.destroyed) log(`The ${ev.kind} is blown apart.`);
      return;
    case 'grenade':
      sfx.zip();
      view.arc(ev.from, ev.to, 420);
      await sleep(420);
      return;
    case 'explosion':
      view.blast(ev.x, ev.y, ev.radius, ev.level);
      sfx.explosion();
      await sleep(260);
      return;
    case 'reload':
      if (g.unit(ev.unitId).side === 'player') {
        sfx.reload();
        log(`${g.unit(ev.unitId).name} reloads.`);
      }
      return;
    case 'bleed': {
      const u = g.unit(ev.unitId);
      if (u.side === 'enemy' && !tileVisible(u)) return;
      view.float(u, `-${ev.amount} bleeding`, '#ff7b6e');
      if (u.side === 'player' || ev.killed) log(ev.killed ? `${cap(who(u))} bleeds out.` : `${u.name} is bleeding (-${ev.amount}).`, u.side === 'player' ? 'bad' : 'good');
      await sleep(ev.killed ? 380 : 160);
      return;
    }
    case 'gear': {
      const u = g.unit(ev.unitId);
      if (u.side !== 'player') return;
      if (ev.action === 'bandage') sfx.aid();
      else if (ev.action === 'pickup') sfx.loot();
      else sfx.click();
      if (ev.action === 'bandage') {
        const t = g.unit(ev.targetId!);
        view.float(t, ev.heal ? `+${ev.heal}` : 'bandaged', '#8fe07c');
        log(`${u.name} patches up ${t === u ? 'their own wounds' : t.name}${ev.heal ? ` (+${ev.heal})` : ''}.`, 'good');
        say(u, 'aid', 0.8, t.name);
        if (t !== u) setTimeout(() => say(t, 'thanks', 0.5), 1200);
        await sleep(250);
      } else if (ev.action === 'pickup') {
        log(`${u.name} takes ${ev.item}.`);
        say(u, 'loot', 0.35);
      } else log(`${u.name} ${ev.action === 'drop' ? 'drops' : 'switches to'} ${ev.item}.`);
      return;
    }
    case 'react': {
      const u = g.unit(ev.unitId);
      const about = g.unit(ev.aboutId);
      // friends and rivals always have something to say; everyone else only sometimes
      say(u, ev.kind, ev.kind === 'allyDown' ? 0.35 : 0.9, about.name);
      if (ev.kind !== 'allyDown') await sleep(500);
      return;
    }
    case 'spotted': {
      const t = g.unit(ev.unitId);
      const by = g.unit(ev.byId);
      view.float(t, '!', '#ff8a7a', 900);
      music('battle');
      // on your own turn the camera only moves if he is actually off screen, so it never slides under the cursor
      view.focus(t.x, t.y, g.active === 'enemy' && !g.awaitingPlayer);
      log(`${cap(who(t))} spotted.`);
      if (by.side === 'player') say(by, 'spot', 0.7);
      await sleep(450);
      return;
    }
    case 'noise':
      view.ripple(ev.x, ev.y);
      sfx.distant();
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
        sfx.interrupt();
        await showBanner('INTERRUPT', '#f4e9a6', 800);
      } else {
        sfx.bad();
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
        const rattled = g.alive('player').filter((m) => m.morale < 35);
        if (rattled.length) say(rattled[Math.floor(Math.random() * rattled.length)], 'shaken', 0.6);
      } else {
        await showBanner('ENEMY TURN', '#ff8a7a', 450);
      }
      return;
    case 'end': {
      music(ev.winner === 'player' ? 'victory' : 'defeat');
      await sleep(700);
      const mine = g.units.filter((u) => u.side === 'player');
      const up = mine.filter((u) => u.alive).length;
      const you = mine.find((u) => u.vip);
      const youDown = !!you && !you.alive;
      $('end-title').textContent = ev.winner === 'player' ? 'The field is yours' : youDown ? `${you.name} is down` : 'Wiped out';
      $('end-text').textContent =
        ev.winner === 'player'
          ? `Every hostile is down after ${g.turn} turns. ${up} of ${mine.length} of your people walk away.`
          : youDown
            ? 'That was you. The contract was in your name, and nobody fights on for a dead paymaster. Keep yourself behind cover and behind your people.'
            : 'Nobody walked out. Slow down, use cover, and keep some AP back for their turn.';
      $('end').classList.remove('hidden');
      return;
    }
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
  ui.hover = mouse.inside ? view.pick(mouse.x, mouse.y) : null;
  if (!started || !ui.hover || !u || !g.canControl(u) || g.busy) return;
  const h = ui.hover;
  if (ui.mode === 'grenade') {
    const d = Math.hypot(h.x - u.x, h.y - u.y);
    ui.grenadeOk = g.map.inBounds(h.x, h.y) && d <= grenadeRange(u) && d >= 1 && u.ap >= GRENADE_AP && grenades(u) > 0;
    return;
  }
  if (ui.mode === 'look') return;
  const picked = view.pickUnit(mouse.x, mouse.y);
  if (picked && picked.side === 'enemy') {
    ui.hover = { x: picked.x, y: picked.y, level: picked.level };
    ui.target = picked;
    const burst = ui.burst && !!u.weapon.burst;
    const base = burst ? u.weapon.apBurst! : u.weapon.apSingle;
    ui.aim = Math.max(0, Math.min(ui.aim, MAX_AIM, u.ap - base));
    ui.calc = hitChance(g, u, picked, { aim: ui.aim, part: ui.part, burst });
    return;
  }
  if (picked || !g.map.inBounds(h.x, h.y) || (!h.level && !g.explored[g.map.idx(h.x, h.y)])) return;
  ui.path = findPath(g, u, h.x, h.y, true, h.level);
}

function renderTip() {
  const u = selected();
  let html = '';
  if (u && ui.target && ui.calc) {
    const c = ui.calc;
    const t = ui.target;
    const frac = t.hp / t.maxHp;
    const state = frac > 0.75 ? 'healthy' : frac > 0.4 ? 'wounded' : 'badly hurt';
    const col = c.net >= 60 ? 'var(--good)' : c.net >= 30 ? 'var(--warn)' : 'var(--bad)';
    const rows = c.mods.map((m) => `<tr><td>${esc(m.label)}</td><td class="${m.value > 0 ? 'pos' : 'neg'}">${m.value > 0 ? '+' : ''}${m.value}</td></tr>`).join('');
    let warn = '';
    if (c.blocked) warn = 'No line of fire';
    else if (u.ammo <= 0) warn = 'Empty — reload (R)';
    else if (u.ap < c.ap) warn = `Needs ${c.ap} AP`;
    html = `<div class="head"><span>${esc(t.kind)}</span><span class="sub">${t.stance === 'stand' ? 'standing' : t.stance === 'crouch' ? 'crouched' : 'prone'} · ${state}</span></div>
      <div class="chance" style="color:${c.blocked ? 'var(--dim)' : col}">${c.blocked ? '—' : c.net + '%'} <span class="sub">${ui.part}${ui.burst && u.weapon.burst ? ' · burst' : ''}</span></div>
      ${c.blocked ? '' : `<table>${rows}</table>`}
      ${!c.blocked && c.coverStop ? `<div class="sub">On target ${c.chance}% · ${esc(c.coverLabel)} stop ${c.coverStop}% of those</div>` : ''}
      ${warn ? `<div class="warn">${warn}</div>` : `<div class="sub">${c.ap} AP of ${u.ap} · ${coarse ? 'tap again to fire' : 'right-click to aim · T body part'}</div>`}`;
  } else if (u && ui.mode === 'grenade' && ui.hover) {
    html = ui.grenadeOk ? `<div class="head"><span>Throw grenade</span><span>${GRENADE_AP} AP</span></div>` : `<div class="warn">${grenades(u) <= 0 ? 'No grenades' : u.ap < GRENADE_AP ? `Needs ${GRENADE_AP} AP` : 'Out of range'}</div>`;
  } else if (u && ui.mode === 'look' && ui.hover) {
    html = '<div class="head"><span>Turn to face</span><span>1 AP</span></div>';
  } else if (u && ui.path) {
    const ok = ui.path.cost <= u.ap;
    const end = ui.path.path[ui.path.path.length - 1].level;
    const verb = end > u.level ? 'Climb up' : end < u.level ? 'Climb down' : 'Move';
    html = `<div class="head"><span>${verb}</span><span class="${ok ? '' : 'warn'}">${ui.path.cost} AP</span></div>${ok ? '' : `<div class="sub">${u.name} has ${u.ap} — will stop short</div>`}${coarse ? '<div class="sub">tap again to go</div>' : ''}`;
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
  const stamp = [g.version, ui.selectedId, ui.mode, ui.burst, ui.part, g.busy, g.awaitingPlayer, invOpen, retreatArmed, ui.aim].join('|');
  if (stamp === hudStamp) return;
  hudStamp = stamp;

  const status = $('status');
  const yours = g.active === 'player' && !g.interrupt;
  status.className = g.awaitingPlayer ? 'interrupt' : yours ? '' : 'enemy';
  status.textContent = g.awaitingPlayer ? 'Interrupt — act, then resume' : yours ? `Turn ${g.turn} · your move` : g.interrupt ? 'Enemy interrupt' : 'Enemy turn';
  const end = $<HTMLButtonElement>('endturn');
  end.textContent = g.awaitingPlayer ? 'Resume' : 'End turn';
  end.disabled = g.over || g.busy || (!g.awaitingPlayer && g.active !== 'player');
  const ret = $<HTMLButtonElement>('retreat-btn');
  if (!g.canRetreat()) retreatArmed = false;
  ret.disabled = !g.canRetreat();
  ret.textContent = retreatArmed ? 'Confirm retreat' : 'Retreat';
  ret.classList.toggle('on', retreatArmed);

  $('mercs').classList.toggle('many', g.units.filter((m) => m.side === 'player').length > 4);
  $('mercs').innerHTML = g.units
    .filter((m) => m.side === 'player')
    .map((m, i) => {
      const f = m.hp / m.maxHp;
      const cls = ['merc', m.id === ui.selectedId ? 'sel' : '', m.alive ? '' : 'dead', m.alive && !g.canControl(m) ? 'locked' : ''].join(' ');
      const hpCol = f > 0.6 ? 'var(--good)' : f > 0.3 ? 'var(--warn)' : 'var(--bad)';
      return `<div class="${cls}" style="--c:${m.color}" data-merc="${m.id}">
        <div class="n">${i + 1} ${m.vip ? '<i class="star" title="This is you. If you die, the contract is over.">★</i> ' : ''}${esc(m.name)} <span>${esc(m.kind)}</span></div>
        <div class="bar"><i style="width:${f * 100}%;background:${hpCol}"></i></div>
        ${
          m.alive
            ? `<div class="row"><span>HP <b>${m.hp}</b>/${m.maxHp}${m.bleed ? ` <span class="bleed" title="Bleeding: loses this much HP each turn until bandaged">▾${m.bleed}</span>` : ''}</span><span class="ap">AP <b>${m.ap}</b></span></div>
        <div class="row"><span>${esc(m.weapon.name)}</span><span>${m.stance}</span></div>
        <div class="row"><span><b>${m.ammo}</b>/${m.weapon.magSize} +${spareRounds(m)}${grenades(m) ? ' · ' + '◆'.repeat(grenades(m)) : ''}</span><span>${moraleWord(m.morale)}</span></div>`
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
        btn('aim', `Aim ×${ui.aim}`, 'A', can, ui.aim > 0),
        btn('burst', 'Burst', 'B', can && !!u.weapon.burst, ui.burst && !!u.weapon.burst),
        btn('grenade', `Grenade ×${grenades(u)}`, 'G', can && grenades(u) > 0, ui.mode === 'grenade'),
        btn('reload', 'Reload', 'R', can && spareRounds(u) > 0 && u.ammo < u.weapon.magSize && u.ap >= u.weapon.apReload),
        btn('aid', 'First aid', 'F', can && g.aidTargets(u).length > 0 && u.ap >= aidCost(u) && u.pack.some((p) => p.id === 'medkit')),
        btn('look', 'Look', 'L', can && u.ap >= 1, ui.mode === 'look'),
        btn('inv', 'Gear', 'I', true, invOpen),
      ].join('')
    : '';
  renderInv(u, can);
}

function renderInv(u: Unit | undefined, can: boolean) {
  const el = $('inv');
  el.hidden = !invOpen || !u || !started;
  if (el.hidden || !u) return;
  const m = campaign.def(u.name);
  const b = (action: string, label: string, ap: number, ok = true) => `<button data-inv="${action}" ${can && ok && u.ap >= ap ? '' : 'disabled'}>${label} <kbd>${ap}</kbd></button>`;
  const full = u.pack.length >= PACK_SLOTS;
  const pack = u.pack
    .map((it, i) => {
      const k = def(it).kind;
      const use = k === 'weapon' ? b(`equip:${i}`, 'Use', SWAP_AP) : k === 'vest' || k === 'helmet' ? b(`equip:${i}`, 'Wear', WEAR_AP) : '';
      return `<div class="it"><span>${esc(itemLabel(it))}</span>${use}${b(`drop:${i}`, 'Drop', DROP_AP)}</div>`;
    })
    .join('');
  const loot = u.alive
    ? game
        .nearbyLoot(u)
        .map((l) => `<div class="it"><span>${esc(itemLabel(l.item))}</span>${b(`take:${l.x}:${l.y}:${l.index}`, 'Take', PICKUP_AP, !full || ['ammo', 'grenade', 'medkit'].includes(def(l.item).kind))}</div>`)
        .join('')
    : '';
  const worn = (it: typeof u.vest, none: string) => (it ? esc(itemLabel(it)) : `<i>${none}</i>`);
  el.innerHTML = `<div class="inv-head">${m ? portrait(m) : ''}<div><b>${esc(m?.fullName ?? u.name)}</b><div class="note">${esc(u.kind)} · level ${u.stats.level} · ${moraleWord(u.morale)}</div></div><button data-act="inv" title="Close">×</button></div>
    <div class="statline"><span><b>${u.hp}</b>HP</span><span><b>${u.stats.agility}</b>AGI</span><span><b>${u.stats.dexterity}</b>DEX</span><span><b>${u.stats.marksmanship}</b>MRK</span><span><b>${u.stats.medical}</b>MED</span><span><b>${u.ap}</b>AP</span></div>
    ${u.traits.map((t) => `<div class="note"><span class="chip ${TRAITS[t].bad ? 'bad' : ''}">${TRAITS[t].name}</span> ${TRAITS[t].desc}</div>`).join('')}
    <h4>In use</h4>
    <div class="it"><span>${esc(u.weapon.name)} [${u.ammo}/${u.weapon.magSize}] · ${spareRounds(u)} spare</span></div>
    <div class="it"><span>${worn(u.vest, 'No vest')}</span></div>
    <div class="it"><span>${worn(u.helmet, 'No helmet')}</span></div>
    <h4>Pack ${u.pack.length}/${PACK_SLOTS}</h4>${pack || '<div class="note">Empty.</div>'}
    <h4>Within reach on the ground</h4>${loot || '<div class="note">Nothing. Stand on or next to a body to search it.</div>'}
    <div class="note">Numbers on buttons are the AP cost.</div>`;
}

function doInv(action: string) {
  const u = selected();
  const g = game;
  if (!u || !g.canControl(u) || g.busy) return;
  const [verb, ...n] = action.split(':');
  const a = n.map(Number);
  if (verb === 'equip') void command(() => g.cmdEquip(u, a[0]));
  else if (verb === 'drop') void command(() => g.cmdDrop(u, a[0]));
  else if (verb === 'take') void command(() => g.cmdPickup(u, a[0], a[1], a[2]));
}

async function command(fn: () => Promise<unknown>) {
  tip.style.display = 'none';
  await fn();
  updateHover();
}

function select(id: number) {
  armed = '';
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
  if (act === 'inv') {
    invOpen = !invOpen;
    hudStamp = '';
    return;
  }
  if (!u || !g.canControl(u) || g.busy) return;
  armed = '';
  switch (act) {
    case 'aid': {
      const t = g.aidTargets(u)[0];
      if (!t) return log('Nobody within reach is bleeding.');
      return void command(() => g.cmdBandage(u, t));
    }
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
    case 'aim':
      ui.aim = (ui.aim + 1) % (MAX_AIM + 1);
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
  if (!started || g.busy || g.over || !$('help').classList.contains('hidden')) return;
  const picked = view.pickUnit(mouse.x, mouse.y);
  if (picked && picked.side === 'player' && ui.mode === 'normal') return select(picked.id);
  const u = selected();
  const h: Step = view.pick(mouse.x, mouse.y);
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

// One set of handlers for mouse and touch. With a mouse: hover previews, left click acts,
// right-drag pans, right click or the wheel adds aim. With fingers there is no hover, so the
// first tap previews and a second tap on the same thing confirms; drag pans, pinch zooms.
let drag: { x: number; y: number; moved: boolean } | null = null;
const fingers = new Map<number, { x: number; y: number; sx: number; sy: number }>();
let fingersMoved = false;
let pinch = { d: 0, mx: 0, my: 0 };
let armed = '';

const spread = () => {
  const [a, b] = [...fingers.values()];
  return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
};

function onTap(x: number, y: number) {
  mouse.x = x;
  mouse.y = y;
  mouse.inside = true;
  updateHover();
  if (!started || game.busy) return;
  const picked = view.pickUnit(x, y);
  if (picked && picked.side === 'player' && ui.mode === 'normal') {
    armed = '';
    return select(picked.id);
  }
  const h = ui.hover;
  const key = ui.target ? `unit${ui.target.id}` : h ? `${ui.mode}:${h.x},${h.y},${h.level}` : '';
  if (key && key === armed) {
    armed = '';
    void onClick();
  } else armed = key;
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') {
    if (e.button !== 0) drag = { x: e.clientX, y: e.clientY, moved: false };
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
  if (fingers.size === 1) fingersMoved = false;
  else {
    fingersMoved = true;
    if (fingers.size === 2) pinch = spread();
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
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
    return updateHover();
  }
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const dx = e.clientX - f.x;
  const dy = e.clientY - f.y;
  f.x = e.clientX;
  f.y = e.clientY;
  if (fingers.size === 1) {
    if (fingersMoved || Math.hypot(f.x - f.sx, f.y - f.sy) > 10) {
      fingersMoved = true;
      mouse.inside = false; // the preview would only get in the way while dragging
      view.pan(dx, dy);
      updateHover();
    }
  } else if (fingers.size === 2) {
    const now = spread();
    if (pinch.d > 0) view.zoomAt(now.d / pinch.d, now.mx, now.my);
    view.pan(now.mx - pinch.mx, now.my - pinch.my);
    pinch = now;
  }
});
const liftFinger = (e: PointerEvent) => {
  if (e.pointerType === 'mouse') {
    if (e.type !== 'pointerup') return;
    if (e.button === 0) void onClick();
    else if (drag && !drag.moved && e.button === 2) {
      if (ui.mode !== 'normal') ui.mode = 'normal';
      else bumpAim(1);
      updateHover();
    }
    drag = null;
    return;
  }
  if (!fingers.has(e.pointerId)) return;
  const tap = fingers.size === 1 && !fingersMoved && e.type === 'pointerup';
  fingers.delete(e.pointerId);
  if (fingers.size === 2) pinch = spread();
  if (tap) onTap(e.clientX, e.clientY);
};
canvas.addEventListener('pointerup', liftFinger);
canvas.addEventListener('pointercancel', liftFinger);
canvas.addEventListener('pointerleave', (e) => {
  if (e.pointerType !== 'mouse') return;
  mouse.inside = false;
  drag = null;
  updateHover();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (ui.target) bumpAim(e.deltaY < 0 ? 1 : -1);
    else view.zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY);
  },
  { passive: false },
);
// stop the browser zooming the whole page out from under the game (Safari pinch and double-tap)
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

document.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act],[data-merc],[data-inv],[data-hire]');
  if (!el) return;
  if (el.dataset.merc) select(+el.dataset.merc);
  else if (el.dataset.act) doAction(el.dataset.act);
  else if (el.dataset.inv) doInv(el.dataset.inv);
  else if (el.dataset.hire) toggleHire(el.dataset.hire);
});
$('laptop').addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-l]');
  if (!el) return;
  initAudio();
  sfx.click();
  if (lapAction(campaign, lap, el.dataset.l!) === 'close') return showStrat();
  saveCampaign();
  renderLaptop($('laptop'), campaign, lap);
});
$('laptop').addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset.f) lapInput($('laptop'), lap, el.dataset.f, el.value);
});
$('shop').addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-shop]');
  if (el) shopAction(el.dataset.shop!);
});
$('shop-done').addEventListener('click', () => {
  $('shop').classList.add('hidden');
  renderStrategic($('strat'), campaign, strat);
});
$('story-done').addEventListener('click', () => $('story').classList.add('hidden'));
$('strat').addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-sector],[data-s]');
  if (!el) return;
  if (el.dataset.s) return stratAction(el.dataset.s);
  // a second click on a reachable sector marches there
  const id = el.dataset.sector!;
  if (strat.selected === id && campaign.canTravel(id)) return stratAction('travel');
  strat.selected = id;
  renderStrategic($('strat'), campaign, strat);
});
$('endturn').addEventListener('click', () => doAction('endturn'));
$('help-btn').addEventListener('click', () => $('help').classList.toggle('hidden'));
$('mute-btn').addEventListener('click', () => $('mute-btn').classList.toggle('on', !toggleMute()));
$('begin').addEventListener('click', () => $('help').classList.add('hidden'));
$('restart').addEventListener('click', () => endBattle());
$('retreat-btn').addEventListener('click', () => {
  if (!game.canRetreat()) return;
  if (!retreatArmed) {
    retreatArmed = true;
    return;
  }
  if (game.retreat()) endBattle();
});

// ---------- campaign ----------

const money = (n: number) => '$' + n.toLocaleString('en-US');

function saveCampaign(key = SAVE_KEY) {
  try {
    localStorage.setItem(key, campaign.save());
  } catch {
    // storage is unavailable here: the campaign simply lasts as long as the page does
  }
}
function loadCampaign(key = SAVE_KEY): Campaign | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? Campaign.load(raw) : null;
  } catch {
    return null;
  }
}

/** Only the battle that killed the player's own character can be taken back. */
const retryable = () => campaign.over === 'lost' && !!campaign.you && campaign.fallen.includes(campaign.you.name) && !!loadCampaign(BATTLE_KEY)?.pending;

function toggleHire(id: string) {
  if (!campaign.hire(id)) return;
  initAudio();
  sfx.click();
  saveCampaign();
  renderLaptop($('laptop'), campaign, lap);
}

function showLaptop(app: LapApp = lap.app) {
  lap.app = app;
  lap.error = '';
  $('strat').classList.add('hidden');
  $('laptop').classList.remove('hidden');
  renderLaptop($('laptop'), campaign, lap);
}

function showStrat(report: BattleReport | null = strat.report) {
  started = false;
  invOpen = false;
  strat.report = report;
  strat.selected = campaign.squadAt;
  $('laptop').classList.add('hidden');
  $('end').classList.add('hidden');
  $('help').classList.add('hidden');
  $('strat').classList.remove('hidden');
  renderStrategic($('strat'), campaign, strat);
  music('map');
  ambience(null);
}

function stratAction(a: string) {
  const c = campaign;
  const [verb, arg] = a.split(':');
  initAudio();
  sfx.click();
  if (verb !== 'dismiss') strat.confirmDismiss = '';
  if (verb !== 'new') strat.confirmNew = false;
  if (!['fight', 'hire', 'new', 'dismiss', 'shop', 'ending', 'laptop', 'profile', 'retry'].includes(verb)) strat.report = null;
  switch (verb) {
    case 'travel':
      c.travel(strat.selected);
      strat.selected = c.squadAt;
      break;
    case 'rest':
      c.wait(+arg);
      break;
    case 'until':
      c.waitUntil(+arg);
      break;
    case 'pay':
      c.payLocal(arg);
      break;
    case 'clinic':
      c.clinic();
      break;
    case 'shop':
      return showShop();
    case 'ending':
      return showStory(epilogue(c).title, epilogue(c).paragraphs);
    case 'train':
      c.trainMilitia();
      break;
    case 'resupply':
      c.resupply();
      break;
    case 'hire':
      return showLaptop('hire');
    case 'laptop':
      return showLaptop();
    case 'profile':
      return showLaptop('self');
    case 'retry': {
      const again = loadCampaign(BATTLE_KEY);
      if (!again?.pending) return;
      campaign = again;
      Object.assign(window, { campaign });
      strat.canRetry = false;
      saveCampaign();
      return showStrat(null);
    }
    case 'fight':
      return startBattle();
    case 'dismiss':
      if (strat.confirmDismiss === arg) {
        c.dismiss(arg);
        strat.confirmDismiss = '';
      } else strat.confirmDismiss = arg;
      break;
    case 'new':
      if (!strat.confirmNew) strat.confirmNew = true;
      else {
        strat.confirmNew = false;
        campaign = new Campaign((Math.random() * 2 ** 31) | 0);
        lap = newLapView();
        Object.assign(window, { campaign });
        strat.canRetry = false;
        saveCampaign();
        showStrat(null);
        showLaptop('mail');
        return showStory('The Halden contract', BRIEFING);
      }
      break;
  }
  saveCampaign();
  renderStrategic($('strat'), campaign, strat);
}

function startBattle() {
  if (!campaign.pending) return;
  const p = campaign.pending;
  saveCampaign(BATTLE_KEY);
  game = new Game(campaign.startBattle(), (Math.random() * 2 ** 31) | 0);
  game.onEvent = present;
  Object.assign(window, { game, __view: view, campaign }); // handy in the console and for automated play
  ui.mode = 'normal';
  ui.aim = 0;
  hudStamp = '';
  retreatArmed = false;
  logEl.innerHTML = '';
  $('strat').classList.add('hidden');
  $('place').textContent = game.name;
  const mercs = game.alive('player');
  ui.selectedId = mercs[0].id;
  $('laptop').classList.add('hidden');
  view.resize();
  view.centerOn(mercs[0].x + 0.5, mercs[0].y + 0.5);
  started = true;
  music(p.defend ? 'battle' : 'tense');
  ambience(game.night ? 'night' : 'day');
  log(p.defend ? `${p.enemies} of them, coming in fast. Hold ${game.name}.` : `${game.name}. ${p.enemies} hostiles, and they have not seen you.`);
  if (game.night) log('It is dark. Nobody sees far tonight.');
  if (!helpSeen) {
    helpSeen = true;
    $('help').classList.remove('hidden');
  }
  say(mercs[Math.floor(Math.random() * mercs.length)], 'deploy');
}

function endBattle() {
  if (!campaign.pending) return;
  started = false;
  const report = campaign.finishBattle(game);
  saveCampaign();
  strat.canRetry = retryable();
  showStrat(report);
  if (campaign.over === 'won') showStory(epilogue(campaign).title, epilogue(campaign).paragraphs);
}

function showStory(title: string, paragraphs: string[]) {
  $('story-title').textContent = title;
  $('story-text').innerHTML = paragraphs.map((p) => `<p>${esc(p)}</p>`).join('');
  $('story').classList.remove('hidden');
  $('story').querySelector('.card')!.scrollTop = 0;
}

function showShop() {
  const shop = campaign.shop();
  if (!shop && !campaign.canStore()) return;
  if (!campaign.squad.some((u) => u.name === shopMerc)) shopMerc = campaign.squad[0].name;
  const u = campaign.squad.find((x) => x.name === shopMerc)!;
  $('shop-name').textContent = shop ? shop.keeper : `${sectorDef(campaign.squadAt).name} stores`;
  $('shop-note').textContent = `${shop ? 'Bought goods go into the pack of whoever is selected. Merchants pay 40% for anything you bring them. ' : ''}Mail orders land in the stores, and anything a merc puts down there can be picked up by another.`;
  $('shop-cash').innerHTML = `Cash <b>${money(campaign.cash)}</b>`;
  const stack = (id: string) => ['ammo', 'grenade', 'medkit'].includes(ITEMS[id].kind) && u.pack.some((p) => p.id === id);
  const stores = campaign.stashHere().map((it, i) => `<div class="srow"><div class="nm">${esc(itemLabel(it))}</div><button data-shop="take:${i}" ${u.pack.length >= PACK_SLOTS && !stack(it.id) ? 'disabled title="Pack is full"' : ''}>Take</button></div>`).join('');
  const stock = (shop?.stock ?? []).map((id) => {
    const d = ITEMS[id];
    const cost = d.price * d.lot;
    const w = d.weapon;
    const detail = w ? `${w.caliber} · damage ${w.damage} · range ${w.range} · ${w.apSingle} AP${w.burst ? ` · burst of ${w.burst}` : ''} · holds ${w.magSize}` : d.protection ? `stops ${Math.round(d.protection * 100)}% when new` : '';
    const full = u.pack.length >= PACK_SLOTS && !u.pack.some((p) => p.id === id && ['ammo', 'grenade', 'medkit'].includes(d.kind));
    return `<div class="srow"><div class="nm">${esc(d.name)}${d.lot > 1 ? ` ×${d.lot}` : ''}<small>${esc([detail, d.note].filter(Boolean).join('. '))}</small></div><span class="pr">${money(cost)}</span><button data-shop="buy:${id}" ${campaign.cash < cost || full ? 'disabled' : ''} title="${full ? 'Pack is full' : ''}">Buy</button></div>`;
  }).join('');
  const pack = u.pack.map((it, i) => {
    const k = def(it).kind;
    const use = k === 'weapon' ? `<button data-shop="equip:${i}">Use</button>` : k === 'vest' || k === 'helmet' ? `<button data-shop="equip:${i}">Wear</button>` : '';
    return `<div class="srow"><div class="nm">${esc(itemLabel(it))}</div>${use}<button data-shop="stow:${i}">Store</button>${shop ? `<span class="pr">${money(sellValue(it))}</span><button data-shop="sell:${i}">Sell</button>` : ''}</div>`;
  }).join('');
  $('shop-body').innerHTML = `<div>${shop ? `<h4>For sale</h4>${stock}` : ''}<h4 ${shop ? 'style="margin-top:10px"' : ''}>In the stores here</h4>${stores || '<p class="note">Nothing. Orders from the laptop arrive here if you send them here.</p>'}</div>
    <div><div class="tabs">${campaign.squad.map((m) => `<button data-shop="who:${esc(m.name)}" class="${m.name === shopMerc ? 'on' : ''}">${esc(m.name)}</button>`).join('')}</div>
    <h4>${esc(u.name)} is using</h4><div class="srow"><div class="nm">${esc(u.weapon.name)} [${u.ammo}/${u.weapon.magSize}]<small>${u.weapon.caliber} · ${spareRounds(u)} spare rounds · ${u.vest ? esc(itemLabel(u.vest)) : 'no vest'} · ${u.helmet ? esc(itemLabel(u.helmet)) : 'no helmet'}</small></div></div>
    <h4 style="margin-top:10px">Pack ${u.pack.length}/${PACK_SLOTS}</h4>${pack || '<p class="note">Empty.</p>'}
    </div>`;
  $('shop').classList.remove('hidden');
}

function shopAction(a: string) {
  const [verb, arg] = a.split(':');
  sfx.click();
  if (verb === 'who') shopMerc = arg;
  else if (verb === 'buy') campaign.buy(shopMerc, arg);
  else if (verb === 'sell') campaign.sell(shopMerc, +arg);
  else if (verb === 'equip') campaign.equip(shopMerc, +arg);
  else if (verb === 'take') campaign.take(shopMerc, +arg);
  else if (verb === 'stow') campaign.stow(shopMerc, +arg);
  saveCampaign();
  showShop();
}

const KEYS: Record<string, string> = { s: 'stand', c: 'crouch', p: 'prone', r: 'reload', b: 'burst', g: 'grenade', l: 'look', t: 'part', a: 'aim', f: 'aid', i: 'inv', enter: 'endturn' };
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k.startsWith('arrow')) {
    keys.add(k);
    e.preventDefault();
    return;
  }
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!started) return;
  if (!$('help').classList.contains('hidden')) {
    if (k === 'enter' || k === ' ' || k === 'escape' || k === 'h') $('help').classList.add('hidden');
    return;
  }
  if (k === 'h') return $('help').classList.remove('hidden');
  if (k === 'm') return $('mute-btn').click();
  if (k === 'escape') {
    ui.mode = 'normal';
    invOpen = false;
    hudStamp = '';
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

$('mute-btn').classList.add('on');
game = new Game({ name: '', map: new GameMap(4, 4), units: [] }, 1); // an empty field until the first battle
campaign = loadCampaign() ?? new Campaign((Math.random() * 2 ** 31) | 0);
Object.assign(window, { game, __view: view, campaign });
strat.canRetry = retryable();
showStrat(null);
if (!campaign.squad.length && !campaign.over && campaign.day === 1) {
  showLaptop('mail');
  showStory('The Halden contract', BRIEFING);
}
requestAnimationFrame(frame);
