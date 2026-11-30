import { BattleReport, Campaign, isNight, MAX_SQUAD, MILITIA_COST, MILITIA_HOURS, RESUPPLY_COST, TRAVEL_HOURS, wageOf } from '../campaign/campaign';
import { CLINIC_COST } from '../campaign/locals';
import { neighbours, sectorDef, WORLD } from '../campaign/world';
import { MERCS } from '../data/mercs';
import type { SectorKind } from '../sim/sectorgen';
import { moraleWord } from '../sim/traits';
import { portrait } from './portrait';

const money = (n: number) => '$' + n.toLocaleString('en-US');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const GLYPH: Record<SectorKind, string> = {
  forest: '<path d="M7 20l5-9 5 9zM14 20l5-11 5 11z M11.500 20v3M18.500 20v3" />',
  camp: '<path d="M4 22l10-15 10 15zM14 7v15M11 22l3-6 3 6" />',
  farm: '<path d="M4 22h20M6 18h16M8 14h12M10 10h8" />',
  town: '<path d="M4 22V12l5-4 5 4v10zM16 22V9l4-3 4 3v13zM7 22v-5h4v5" />',
  mine: '<path d="M4 22l8-12 4 5 3-4 5 11zM10 22l2-4 3 4" />',
  depot: '<path d="M4 22V11l10-5 10 5v11zM9 22v-7h10v7M9 18h10" />',
  checkpoint: '<path d="M3 16h22M6 16v6M22 16v6M6 12l4 4M12 12l4 4M18 12l4 4" />',
  fort: '<path d="M4 22V8h4v3h3V8h6v3h3V8h4v14zM12 22v-6h4v6" />',
};
const KIND: Record<SectorKind, string> = { forest: 'Woodland', camp: 'Camp', farm: 'Farmland', town: 'Town', mine: 'Mine', depot: 'Depot', checkpoint: 'Checkpoint', fort: 'Fortress' };

export interface StratView {
  selected: string;
  report: BattleReport | null;
  /** Name of the merc whose dismissal is waiting for a second click. */
  confirmDismiss: string;
  confirmNew: boolean;
  /** The battle that killed the player's character can be fought again. */
  canRetry: boolean;
}

export function renderStrategic(root: HTMLElement, c: Campaign, v: StratView) {
  const here = c.squadAt;
  const near = c.squad.length ? neighbours(here) : [];
  const groups = c.groupsVisible();
  const locked = !!c.pending || !!c.over;

  const tiles = WORLD.map((d) => {
    const s = c.sectors[d.id];
    const col = groups.filter((g) => g.at === d.id);
    const status =
      s.owner === 'player' ? (d.income ? `${money(d.income + (c.bonus[d.id] ?? 0))}/day` : 'Held') + (s.militia ? ` · ${s.militia} militia` : '')
      : s.owner === 'enemy' ? (c.known(d.id) ? `${s.garrison} hostiles` : '? hostiles') + (d.income ? ` · ${money(d.income)}/day` : '')
      : 'Unclaimed';
    return `<button class="sec ${s.owner} ${d.id === v.selected ? 'sel' : ''} ${near.includes(d.id) ? 'near' : ''}" data-sector="${d.id}" style="grid-column:${d.x + 1};grid-row:${d.y + 1}">
      <span class="sid">${d.id}</span>
      <svg viewBox="0 0 28 28" class="glyph" aria-hidden="true">${GLYPH[d.kind]}</svg>
      <span class="sname">${esc(d.name)}</span>
      <span class="sstat">${status}</span>
      ${c.localsIn(d.id).some((l) => c.locals[l.id] === 'met') ? '<span class="job" title="Someone here has a job for you">!</span>' : ''}
      <span class="marks">${d.id === here && c.squad.length ? c.squad.map((u) => `<i class="dot" style="background:${u.color}" title="${esc(u.name)}"></i>`).join('') : ''}${col.map((g) => `<i class="col" title="Enemy column, ${g.size} strong">▲${g.size}</i>`).join('')}</span>
    </button>`;
  }).join('');

  const d = sectorDef(v.selected);
  const s = c.sectors[v.selected];
  const owner = s.owner === 'player' ? 'Held by you' : s.owner === 'enemy' ? "Held by Orsk's men" : 'Nobody holds it';
  const col = groups.filter((g) => g.at === v.selected);
  const train = c.canTrain();
  const supply = c.canResupply();
  const act = (a: string, label: string, why: string | null = null, cls = '') => `<button data-s="${a}" class="${cls}" ${locked || why ? 'disabled' : ''} title="${esc(why ?? '')}">${label}</button>`;

  let alert = '';
  if (c.over) {
    alert = `<div class="alert ${c.over}"><b>${c.over === 'won' ? 'Fort Orsk has fallen. The valley is free.' : 'The contract is over.'}</b><p>${c.over === 'won' ? `It took ${c.day} days and cost ${c.fallen.length} of your people.` : esc(c.lostWhy || 'No mercs left, and no money to hire more.')}</p>${c.over === 'won' ? '<button data-s="ending" class="go">Read how it ended</button>' : v.canRetry ? '<button data-s="retry" class="go">Fight that battle again</button>' : ''}</div>`;
  } else if (c.pending) {
    const p = c.pending;
    alert = `<div class="alert fight"><b>${p.defend ? 'Under attack' : 'Contact'} at ${esc(sectorDef(p.sector).name)}</b><p>${p.enemies} hostiles. ${p.defend ? 'They are coming to you.' : 'They have not seen you yet.'}${p.night ? ' It is dark: nobody will see far.' : ''}</p><button data-s="fight" class="go">To battle</button></div>`;
  } else if (v.report) {
    alert = `<div class="alert ${v.report.outcome}"><b>After action</b>${v.report.lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>`;
  }

  const squad = c.squad.length
    ? c.squad.map((u) => {
        const m = c.def(u.name);
        const f = u.hp / u.maxHp;
        return `<div class="sq ${u.vip ? 'you' : ''}"><span class="pic">${m ? portrait(m) : ''}</span><div class="who"><b>${esc(u.name)}</b> <span>${esc(u.kind)} · L${u.stats.level} · ${moraleWord(u.morale)}</span>
          <div class="bar"><i style="width:${f * 100}%;background:${f > 0.6 ? 'var(--good)' : f > 0.3 ? 'var(--warn)' : 'var(--bad)'}"></i></div>
          <span>${u.hp}/${u.maxHp} HP · ${u.vip ? 'no wage' : money(wageOf(u.name)) + '/day'} · ${u.kills} kills</span></div>
          ${u.vip ? '<span class="chip" title="This is you. If you are killed, the contract is over.">You</span>' : `<button data-s="dismiss:${esc(u.name)}" ${locked ? 'disabled' : ''}>${v.confirmDismiss === u.name ? 'Sure?' : 'Pay off'}</button>`}</div>`;
      }).join('')
    : '<p class="note">Nobody on the payroll. Open the laptop to hire a team, and to put yourself on it.</p>';

  const people = c.localsIn(v.selected).map((l) => {
    const open = c.locals[l.id] === 'met';
    const why = l.job?.pay ? c.canPay(l.id) : null;
    const clinic = l.service === 'clinic' ? c.canClinic() : null;
    return `<section class="local"><h3><i class="dot" style="background:${l.color}"></i>${esc(l.name)} <span>${esc(l.role)}</span></h3>
      <p class="say">“${esc(open || !l.job ? l.meet : l.after)}”</p>
      ${l.job ? `<p class="note">${open ? `Job: ${esc(l.job.title)}. Reward: ${esc(l.job.rewardText)}.` : `Done: ${esc(l.job.rewardText)}.`}</p>` : ''}
      <div class="acts">${open && l.job?.pay ? act(`pay:${l.id}`, `Pay <kbd>${money(l.job.pay)}</kbd>`, why, 'go') : ''}${l.service === 'clinic' ? act('clinic', `Treat everyone <kbd>${money(CLINIC_COST)} · 12h</kbd>`, clinic) : ''}</div>
    </section>`;
  }).join('');
  const open = c.openJobs();
  const jobs = open.length
    ? `<section><h3>Jobs</h3>${open.map((l) => `<p class="note"><b>${esc(l.job!.title)}</b> for ${esc(l.name)}: ${l.job!.hold ? `take ${esc(sectorDef(l.job!.hold).name)} (${l.job!.hold})` : `bring ${money(l.job!.pay!)} to ${esc(sectorDef(l.sector).name)}`}.</p>`).join('')}</section>`
    : '';

  const net = c.income() - c.wages();
  root.innerHTML = `
    <header class="s-top">
      <div class="brand">DISCORDANT UNION <span>The Halden Valley</span></div>
      <div class="figs">
        <span><b>${c.clock}</b> ${isNight(c.hour) ? '<i class="night">night</i>' : ''}</span>
        <span>Cash <b>${money(c.cash)}</b></span>
        <span>Income <b>${money(c.income())}</b></span>
        <span>Wages <b>${money(c.wages())}</b></span>
        <span class="${net < 0 ? 'neg' : 'pos'}">Net <b>${net < 0 ? '-' : '+'}${money(Math.abs(net))}</b>/day</span>
      </div>
      <div class="s-btns"><button data-s="laptop" class="go lap-open">Laptop${c.unread() ? `<i class="badge">${c.unread()}</i>` : ''}</button><button data-s="new">${v.confirmNew ? 'Really start over?' : 'New campaign'}</button></div>
    </header>
    <div class="s-body">
      <div class="s-mapbox"><div class="s-map" style="background-image:url(${import.meta.env.BASE_URL}assets/map/valley.jpg)">${tiles}</div></div>
      <aside class="s-side">
        ${alert}
        <section>
          <h3>${esc(d.name)} <span>${d.id} · ${KIND[d.kind]}</span></h3>
          <p class="note">${owner}${d.income ? ` · worth ${money(d.income)} a day` : ''}${s.owner === 'enemy' ? ` · ${c.known(d.id) ? s.garrison + ' hostiles' : 'strength unknown'}` : ''}${s.militia ? ` · ${s.militia} militia` : ''}${col.length ? ` · enemy column of ${col.map((g) => g.size).join(' and ')}` : ''}</p>
          <div class="acts">
            ${v.selected === here ? '' : act('travel', `March here <kbd>${TRAVEL_HOURS}h</kbd>`, c.canTravel(v.selected) ? null : c.squad.length ? 'Only a neighbouring sector can be reached in one march' : 'No squad', 'go')}
          </div>
        </section>
        <section>
          <h3>Orders <span>at ${esc(sectorDef(here).name)}</span></h3>
          <div class="acts">
            ${act('rest:6', 'Rest <kbd>6h</kbd>', c.squad.length ? null : 'No squad')}
            ${act('until:6', 'Until dawn', c.squad.length ? null : 'No squad')}
            ${act('until:20', 'Until dark', c.squad.length ? null : 'No squad')}
            ${act('shop', c.shop() ? 'Shop' : `Stores${c.stashHere().length ? ` <kbd>${c.stashHere().length}</kbd>` : ''}`, c.shop() || c.canStore() ? null : 'Gear can be stored, and mail orders collected, in a sector you hold')}
            ${act('train', `Train militia <kbd>${money(MILITIA_COST)} · ${MILITIA_HOURS}h</kbd>`, train)}
            ${act('resupply', `Resupply <kbd>${money(RESUPPLY_COST)}</kbd>`, supply)}
            ${act('hire', `Hire <kbd>${c.squad.length}/${MAX_SQUAD}</kbd>`, c.squad.length >= MAX_SQUAD ? 'The squad is full' : MERCS.every((m) => c.hireProblem(m.id)) ? 'Nobody you can hire right now' : null)}
            ${c.you || c.over ? '' : '<button data-s="profile" class="go" title="Put yourself on the team">Your profile</button>'}
          </div>
        </section>
        ${people}
        ${jobs}
        <section><h3>Squad</h3>${squad}</section>
        <section class="s-log"><h3>Dispatches</h3>${c.log.slice(-9).reverse().map((l) => `<p>${esc(l)}</p>`).join('')}</section>
      </aside>
    </div>`;
}
