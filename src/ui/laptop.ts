import { Campaign, CATALOGUE, DELIVERY_HOURS, MAX_SQUAD, orderPrice, wageOf } from '../campaign/campaign';
import { ATTRS, AttrKey, blankDraft, buildProfile, HAIRS, identityProblem, KITS, nudge, pointsLeft, PROFILE_FEE, ProfileDraft, QUIZ, SKINS, STYLES, TAGS } from '../campaign/profile';
import { sectorDef, WORLD } from '../campaign/world';
import { MercDef, MERCS, VOICES } from '../data/mercs';
import { ITEMS, itemLabel, spareRounds } from '../sim/items';
import { moraleWord, TRAITS } from '../sim/traits';
import { portrait } from './portrait';

const money = (n: number) => '$' + n.toLocaleString('en-US');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export type LapApp = 'mail' | 'self' | 'hire' | 'store' | 'books' | 'staff';

/** What the laptop is showing. None of it is saved: close the lid and an unfiled profile is still there, reload and it is not. */
export interface LapView {
  app: LapApp;
  mailId: number;
  /** Page of the S.E.L.F. form: 0 is the front page, 4 the review. */
  step: number;
  draft: ProfileDraft;
  /** Where the next mail order goes. */
  shipTo: string;
  /** Why the last thing asked for did not happen. */
  error: string;
}

export const newLapView = (): LapView => ({ app: 'mail', mailId: 0, step: 0, draft: blankDraft(), shipTo: 'A4', error: '' });

const APPS: { id: LapApp; name: string; title: string; tag: string }[] = [
  { id: 'mail', name: 'Mail', title: 'Inbox', tag: 'valley.net mail' },
  { id: 'self', name: 'S.E.L.F.', title: 'S.E.L.F. Bureau', tag: 'Standard Evaluation for Licensed Freelancers' },
  { id: 'hire', name: 'Halberd', title: 'Halberd Register', tag: 'Soldiers of good standing and bad reputation' },
  { id: 'store', name: 'Kessler', title: 'Kessler & Daughter', tag: `Mail order. Flown in within ${DELIVERY_HOURS} hours.` },
  { id: 'books', name: 'Accounts', title: 'Accounts', tag: 'What comes in, what goes out' },
  { id: 'staff', name: 'Personnel', title: 'Personnel', tag: 'Everyone on the payroll, and everyone who was' },
];

const ICON: Record<LapApp, string> = {
  mail: '<path d="M3 6h18v12H3zM3 7l9 6 9-6"/>',
  self: '<circle cx="12" cy="8.500" r="3.500"/><path d="M5 20c0-4 3-6.500 7-6.500s7 2.500 7 6.500"/>',
  hire: '<path d="M12 3v18M12 4c4 1 6 3 6 6-3 0-5-1-6-3M12 4C8 5 6 7 6 10c3 0 5-1 6-3"/>',
  store: '<path d="M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9"/>',
  books: '<path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/>',
  staff: '<circle cx="8.500" cy="9" r="2.500"/><circle cx="16" cy="9" r="2.500"/><path d="M3.500 19c0-3 2-5 5-5s5 2 5 5M13 14.500c3.500-1.500 7.500.5 7.500 4.500"/>',
};

const chips = (traits: string[]) => traits.map((t) => `<span class="chip ${TRAITS[t].bad ? 'bad' : ''}" title="${esc(TRAITS[t].desc)}">${TRAITS[t].name}</span>`).join('');

// ---------- mail ----------

function mailApp(c: Campaign, v: LapView): string {
  const open = c.mail.find((m) => m.id === v.mailId);
  const list = [...c.mail]
    .reverse()
    .map((m) => `<button class="lap-mail ${m.read ? '' : 'unread'} ${m.id === v.mailId ? 'on' : ''}" data-l="mail:${m.id}"><b>${esc(m.from)}</b><span>${esc(m.subject)}</span><small>${esc(m.when)}</small></button>`)
    .join('');
  const link = open?.link ? APPS.find((a) => a.id === open.link)! : null;
  const body = open
    ? `<h2>${esc(open.subject)}</h2><p class="note">From ${esc(open.from)} · ${esc(open.when)}</p>${open.body.map((p) => `<p>${esc(p)}</p>`).join('')}${link ? `<button class="go" data-l="app:${link.id}">Open ${esc(link.title)}</button>` : ''}`
    : `<p class="note">${c.unread() ? `${c.unread()} unread.` : 'Nothing new.'} Pick a message to read it.</p>`;
  return `<div class="lap-split"><div class="lap-list">${list}</div><article class="lap-read">${body}</article></div>`;
}

// ---------- S.E.L.F.: the player's own profile ----------

const STEPS = ['Identity', 'Questionnaire', 'Aptitudes', 'Review'];

function fileCard(m: MercDef, status: string): string {
  const s = m.spec.stats;
  return `<div class="lap-file" style="--c:${m.color}">
    <div class="who">${portrait(m)}<div><div class="nm">${esc(m.name)}</div><div class="sub">${esc(m.fullName)} · ${m.age}<br>${esc(m.role)}, ${esc(m.from)}</div></div><div class="fee"><span>${esc(status)}</span></div></div>
    <div class="statline"><span><b>${m.spec.hp}</b>HP</span><span><b>${s.agility}</b>AGI</span><span><b>${s.dexterity}</b>DEX</span><span><b>${s.marksmanship}</b>MRK</span><span><b>${s.medical}</b>MED</span><span><b>${s.level}</b>LVL</span></div>
    ${(m.spec.traits ?? []).map((t) => `<div class="note"><span class="chip ${TRAITS[t].bad ? 'bad' : ''}">${TRAITS[t].name}</span> ${esc(TRAITS[t].desc)}</div>`).join('')}
  </div>`;
}

function selfApp(c: Campaign, v: LapView): string {
  if (c.you) {
    const dead = c.fallen.includes(c.you.name);
    return `<div class="lap-page">
      <p>${dead ? 'This file is closed. The Bureau extends its condolences to whoever is reading it.' : 'Your evaluation is on file. The Bureau does not accept appeals, amendments or second opinions.'}</p>
      ${fileCard(c.you, dead ? 'DECEASED' : 'ON FILE')}
      <p class="note">${dead ? 'The contract was in this name.' : 'You draw no wage and cannot be paid off. If you are killed, the contract ends with you: keep your head down and somebody between you and the shooting.'}</p>
    </div>`;
  }
  const d = v.draft;
  if (v.step === 0) {
    return `<div class="lap-page">
      <p>Every commander in the field is somebody. The Bureau's job is to find out who.</p>
      <p>Fill in four short pages: who you are, how you think, what you are good at, and what you would like to carry. We assess the rest. You then join your own squad as a soldier like any other, with three differences:</p>
      <ul><li>You draw <b>no daily wage</b>.</li><li>Nobody can pay you off, and you never walk out.</li><li><b>If you die, the contract dies with you.</b> Everyone else is replaceable. You are not.</li></ul>
      <p>The fee is <b>${money(PROFILE_FEE)}</b>, payable when you file. One evaluation per contract.</p>
      <div class="lap-nav"><button class="go" data-l="step:1">Begin evaluation</button></div>
    </div>`;
  }
  const stepper = `<ol class="lap-steps">${STEPS.map((s, i) => `<li class="${i + 1 === v.step ? 'on' : i + 1 < v.step ? 'done' : ''}"><button data-l="step:${i + 1}">${i + 1}. ${s}</button></li>`).join('')}</ol>`;
  const nav = (next: string) => `<div class="lap-nav"><button data-l="step:${v.step - 1}">Back</button><span class="warn">${esc(v.error)}</span>${next}</div>`;
  const swatches = (verb: string, list: string[], now: string) => list.map((col) => `<button class="sw ${col === now ? 'on' : ''}" style="--sw:${col}" data-l="${verb}:${col}" aria-label="${col}"></button>`).join('');
  let page = '';
  if (v.step === 1) {
    page = `<div class="lap-id">
      <div class="lap-prev" style="--c:${d.color}">${portrait({ look: d.look, color: d.color, fullName: d.fullName || 'You' })}<b id="lap-call">${esc(d.callsign || 'Callsign')}</b></div>
      <div class="lap-form">
        <label>Full name<input data-f="fullName" maxlength="32" value="${esc(d.fullName)}" placeholder="As it appears on the contract" autocomplete="off"></label>
        <label>Callsign<input data-f="callsign" maxlength="10" value="${esc(d.callsign)}" placeholder="What the squad calls you" autocomplete="off"></label>
        <div class="two"><label>From<input data-f="from" maxlength="24" value="${esc(d.from)}" placeholder="Home town" autocomplete="off"></label>
        <label>Age<input data-f="age" type="number" min="18" max="70" value="${d.age}"></label></div>
        <div class="row"><span>Skin</span><div class="sws">${swatches('skin', SKINS, d.look.skin)}</div></div>
        <div class="row"><span>Hair</span><div class="sws">${swatches('hair', HAIRS, d.look.hair)}</div></div>
        <div class="row"><span>Style</span><div class="opts">${STYLES.map((s) => `<button class="${d.look.style === s.id ? 'on' : ''}" data-l="style:${s.id}">${s.name}</button>`).join('')}<button class="${d.look.beard ? 'on' : ''}" data-l="beard">Beard</button><button class="${d.look.scar ? 'on' : ''}" data-l="scar">Scar</button></div></div>
        <div class="row"><span>Colours</span><div class="sws">${swatches('tag', TAGS, d.color)}</div></div>
        <div class="row"><span>Manner</span><div class="opts">${Object.entries(VOICES).map(([id, vo]) => `<button class="${d.voice === id ? 'on' : ''}" data-l="voice:${id}" title="${esc(vo.desc)}">${vo.name}</button>`).join('')}</div></div>
        <p class="note">${esc(VOICES[d.voice].desc)} “${esc(VOICES[d.voice].lines.deploy[0])}”</p>
      </div>
    </div>${nav('<button class="go" data-l="step:2">Next</button>')}`;
  } else if (v.step === 2) {
    page = `<p class="note">Answer honestly. The Bureau will draw its own conclusions either way: one talent, one flaw.</p>${QUIZ.map(
      (q, i) => `<fieldset class="lap-q"><legend>${i + 1}. ${esc(q.ask)}</legend>${q.answers.map((a, j) => `<button class="${d.answers[i] === j ? 'on' : ''}" data-l="ans:${i}:${j}">${esc(a.text)}</button>`).join('')}</fieldset>`,
    ).join('')}${nav('<button class="go" data-l="step:3">Next</button>')}`;
  } else if (v.step === 3) {
    const left = pointsLeft(d);
    page = `<p class="note">Everyone gets the same total. Where it goes is up to you.</p>
      <div class="lap-pts ${left ? '' : 'ok'}"><b>${left}</b> point${left === 1 ? '' : 's'} left to place</div>
      ${ATTRS.map((a) => {
        const val = d.attrs[a.key];
        const b = (by: number) => `<button data-l="attr:${a.key}:${by}" ${by > 0 ? (val >= a.max || left <= 0 ? 'disabled' : '') : val <= a.min ? 'disabled' : ''}>${by > 0 ? '+' : '−'}${Math.abs(by)}</button>`;
        return `<div class="lap-attr"><div><b>${a.label}</b><small>${esc(a.what)}</small></div><div class="ctl">${b(-5)}${b(-1)}<span class="val">${val}</span>${b(1)}${b(5)}</div><div class="bar"><i style="width:${((val - a.min) / (a.max - a.min)) * 100}%"></i></div></div>`;
      }).join('')}
      <h4>Field kit</h4>
      <div class="lap-kits">${KITS.map((k) => `<button class="${d.kit === k.id ? 'on' : ''}" data-l="kit:${k.id}"><b>${k.name}</b><small>${esc(k.desc)}</small></button>`).join('')}</div>
      ${nav('<button class="go" data-l="step:4">Next</button>')}`;
  } else {
    const why = c.profileProblem(d);
    const ready = !identityProblem(d) && d.answers.every((a) => a >= 0);
    const kit = KITS.find((k) => k.id === d.kit)!;
    page = `${ready ? `<p>The Bureau has reached its conclusions.</p>${fileCard(buildProfile(d), 'DRAFT')}<p class="note">Field kit: ${esc(kit.name)}. ${esc(kit.desc)}</p><p class="note">Not what you expected? <button class="link" data-l="step:2">Change your answers</button> before you file. Afterwards it is permanent.</p>` : '<p>The form is not complete.</p>'}
      <div class="lap-nav"><button data-l="step:3">Back</button><span class="warn">${esc(why ?? '')}</span><button class="go" data-l="enlist" ${why ? 'disabled' : ''}>File and pay ${money(PROFILE_FEE)}</button></div>`;
  }
  return `<div class="lap-page">${stepper}${page}</div>`;
}

// ---------- Halberd: mercs for hire ----------

function hireApp(c: Campaign): string {
  const cards = MERCS.filter((m) => !m.locked || c.unlocked.includes(m.id)).map((m) => {
    const s = m.spec.stats;
    const mine = c.squad.some((u) => u.name === m.name);
    const why = c.hireProblem(m.id);
    const gear = [ITEMS[m.spec.weapon].name, m.spec.vest && ITEMS[m.spec.vest].name, m.spec.helmet && 'helmet', ...(m.spec.pack ?? []).filter(([id]) => id === 'grenade' || (id === 'medkit' && m.spec.traits?.includes('surgeon'))).map(([id, n]) => (id === 'grenade' ? `${n} grenade${n > 1 ? 's' : ''}` : 'surgical kit'))].filter(Boolean).join(', ');
    const feels = [m.spec.likes?.length ? `Likes <b>${m.spec.likes.join(', ')}</b>` : '', m.spec.dislikes?.length ? `Can't stand <b>${m.spec.dislikes.join(', ')}</b>` : ''].filter(Boolean).join(' · ');
    const tag = mine ? 'HIRED' : c.fallen.includes(m.name) ? 'KILLED' : '';
    return `<button class="hirecard ${mine ? 'in' : ''}" style="--c:${m.color}" data-hire="${m.id}" ${why ? 'disabled' : ''} title="${esc(why ?? `Hire ${m.name}`)}">
      <div class="who">${portrait(m)}<div><div class="nm">${esc(m.name)}</div><div class="sub">${esc(m.fullName)} · ${m.age}<br>${esc(m.role)}, ${esc(m.from)}</div></div><div class="fee"><span>${tag}</span>${money(m.fee)}<div class="sub">+${money(wageOf(m.name))}/day</div></div></div>
      <div class="statline"><span><b>${m.spec.hp}</b>HP</span><span><b>${s.agility}</b>AGI</span><span><b>${s.dexterity}</b>DEX</span><span><b>${s.marksmanship}</b>MRK</span><span><b>${s.medical}</b>MED</span><span><b>${s.level}</b>LVL</span></div>
      <div class="chips">${chips(m.spec.traits ?? [])}</div>
      <div class="bio">${esc(m.bio)}</div>
      <div class="meta"><b>${esc(gear)}</b>${feels ? '<br>' + feels : ''}${why && !mine ? `<br>${esc(why)}` : ''}</div>
    </button>`;
  });
  return `<div class="lap-page wide"><p class="note">The signing fee is paid up front, then a wage every midnight for as long as they stay. Squad <b>${c.squad.length}</b> of ${MAX_SQUAD}${c.you ? ', counting you' : ''}. The dead do not come back.</p><div class="lap-grid">${cards.join('')}</div></div>`;
}

// ---------- Kessler: mail order ----------

function storeApp(c: Campaign, v: LapView): string {
  const dests = c.destinations();
  if (!dests.includes(v.shipTo)) v.shipTo = dests[0];
  const stock = CATALOGUE.map((id) => {
    const d = ITEMS[id];
    const w = d.weapon;
    const detail = w ? `${w.caliber} · damage ${w.damage} · range ${w.range} · ${w.apSingle} AP${w.burst ? ` · burst of ${w.burst}` : ''} · holds ${w.magSize}` : d.protection ? `stops ${Math.round(d.protection * 100)}% when new` : '';
    const cost = orderPrice(id);
    return `<div class="srow"><div class="nm">${esc(d.name)}${d.lot > 1 ? ` ×${d.lot}` : ''}<small>${esc([detail, d.note].filter(Boolean).join('. '))}</small></div><span class="pr">${money(cost)}</span><button data-l="order:${id}" ${c.cash < cost || c.pending || c.over ? 'disabled' : ''}>Order</button></div>`;
  }).join('');
  const list = (items: { id: string; qty: number }[]) => items.map((it) => esc(itemLabel(it))).join(', ');
  const transit = c.shipments.map((sh) => `<div class="srow"><div class="nm">To ${esc(sectorDef(sh.to).name)}<small>${list(sh.items)}</small></div><span class="pr">${sh.due - c.hour}h</span></div>`).join('');
  const waiting = WORLD.filter((s) => c.stash[s.id]?.length).map((s) => `<div class="srow"><div class="nm">${esc(s.name)} <span class="note">${s.id}</span><small>${list(c.stash[s.id])}</small></div>${s.id === c.squadAt && c.canStore() ? '<span class="pr">here</span>' : ''}</div>`).join('');
  return `<div class="lap-page wide"><div class="lap-cols">
    <div><h4>Catalogue</h4>${stock}</div>
    <div>
      <h4>Deliver to</h4><div class="tabs">${dests.map((id) => `<button data-l="to:${id}" class="${id === v.shipTo ? 'on' : ''}">${esc(sectorDef(id).name)}</button>`).join('')}</div>
      <p class="note">Orders land ${DELIVERY_HOURS} hours after payment and wait in that sector's stores. Take the squad there and choose Stores to hand them out. If the sector falls, so does whatever was left in it.</p>
      <h4>On its way</h4>${transit || '<p class="note">Nothing in the air.</p>'}
      <h4>Waiting in stores</h4>${waiting || '<p class="note">Nothing waiting.</p>'}
    </div>
  </div></div>`;
}

// ---------- accounts and personnel ----------

function booksApp(c: Campaign): string {
  const held = WORLD.filter((s) => c.sectors[s.id].owner === 'player' && s.income + (c.bonus[s.id] ?? 0) > 0);
  const row = (a: string, b: string, cls = '') => `<div class="srow ${cls}"><div class="nm">${a}</div><span class="pr">${b}</span></div>`;
  const net = c.income() - c.wages();
  return `<div class="lap-page wide"><div class="lap-cols">
    <div>
      <h4>Coming in, per day</h4>${held.map((s) => row(`${esc(s.name)} <span class="note">${s.id}</span>`, money(s.income + (c.bonus[s.id] ?? 0)))).join('') || '<p class="note">Nothing yet. Towns and mines pay once you hold them.</p>'}
      <h4>Going out, per day</h4>${c.squad.map((u) => row(esc(u.name) + (u.vip ? ' <span class="note">you</span>' : ''), u.vip ? 'no wage' : money(wageOf(u.name)))).join('') || '<p class="note">Nobody on the payroll.</p>'}
      <h4>Balance</h4>${row('Cash in hand', money(c.cash))}${row('Each midnight', `${net < 0 ? '−' : '+'}${money(Math.abs(net))}`, net < 0 ? 'neg' : 'pos')}
    </div>
    <div class="s-log"><h4>Dispatches</h4>${c.log.slice().reverse().map((l) => `<p>${esc(l)}</p>`).join('')}</div>
  </div></div>`;
}

function staffApp(c: Campaign): string {
  const cards = c.squad.map((u) => {
    const m = c.def(u.name);
    const worn = [u.vest && itemLabel(u.vest), u.helmet && itemLabel(u.helmet)].filter(Boolean).join(', ') || 'no armour';
    return `<div class="lap-file" style="--c:${u.color}">
      <div class="who">${m ? portrait(m) : ''}<div><div class="nm">${esc(u.name)}</div><div class="sub">${esc(m?.fullName ?? u.name)}${m ? ` · ${m.age}` : ''}<br>${esc(u.kind)}${m ? `, ${esc(m.from)}` : ''}</div></div><div class="fee"><span>${u.vip ? 'YOU' : ''}</span>${u.vip ? 'no wage' : money(wageOf(u.name)) + '/day'}<div class="sub">${u.kills} kill${u.kills === 1 ? '' : 's'} · ${moraleWord(u.morale)}</div></div></div>
      <div class="statline"><span><b>${u.hp}</b>/${u.maxHp} HP</span><span><b>${u.stats.agility}</b>AGI</span><span><b>${u.stats.dexterity}</b>DEX</span><span><b>${u.stats.marksmanship}</b>MRK</span><span><b>${u.stats.medical}</b>MED</span><span><b>${u.stats.level}</b>LVL</span></div>
      <div class="chips">${chips(u.traits)}</div>
      ${m ? `<div class="bio">${esc(m.bio)}</div>` : ''}
      <div class="meta"><b>${esc(u.weapon.name)}</b> [${u.ammo}/${u.weapon.magSize}] · ${spareRounds(u)} spare · ${esc(worn)}${u.pack.length ? '<br>' + u.pack.map((it) => esc(itemLabel(it))).join(', ') : ''}</div>
    </div>`;
  });
  const stone = c.fallen.length ? `<h4>Killed in action</h4><p class="note">${c.fallen.map(esc).join(', ')}</p>` : '';
  return `<div class="lap-page wide">${cards.length ? `<div class="lap-grid">${cards.join('')}</div>` : '<p class="note">Nobody on the payroll. Halberd has people; S.E.L.F. has a form with your name on it.</p>'}${stone}</div>`;
}

// ---------- the machine itself ----------

export function renderLaptop(root: HTMLElement, c: Campaign, v: LapView) {
  const key = `${v.app}:${v.step}`;
  const old = root.querySelector<HTMLElement>('.lap-content');
  const scroll = old && old.dataset.key === key ? old.scrollTop : 0;
  const app = APPS.find((a) => a.id === v.app)!;
  const body = v.app === 'mail' ? mailApp(c, v) : v.app === 'self' ? selfApp(c, v) : v.app === 'hire' ? hireApp(c) : v.app === 'store' ? storeApp(c, v) : v.app === 'books' ? booksApp(c) : staffApp(c);
  const badge = (id: LapApp) => (id === 'mail' && c.unread() ? `<i class="badge">${c.unread()}</i>` : id === 'self' && !c.you ? '<i class="badge">!</i>' : '');
  root.innerHTML = `<div class="lap-case"><div class="lap-screen">
    <header class="lap-bar"><span class="lap-brand">FIELD TERMINAL</span><span class="figs"><span><b>${c.clock}</b></span><span>Cash <b>${money(c.cash)}</b></span></span><button data-l="close">Close laptop</button></header>
    <div class="lap-main">
      <nav class="lap-dock">${APPS.map((a) => `<button data-l="app:${a.id}" class="${a.id === v.app ? 'on' : ''}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[a.id]}</svg><span>${a.name}</span>${badge(a.id)}</button>`).join('')}</nav>
      <section class="lap-win" data-app="${v.app}">
        <div class="lap-title"><b>${esc(app.title)}</b><span>${esc(app.tag)}</span></div>
        <div class="lap-content" data-key="${key}">${body}</div>
      </section>
    </div>
  </div><div class="lap-hinge"></div></div>`;
  root.querySelector<HTMLElement>('.lap-content')!.scrollTop = scroll;
}

/** A typed-in field on the profile form. The page is not redrawn, so the cursor stays where it is. */
export function lapInput(root: HTMLElement, v: LapView, field: string, value: string) {
  const d = v.draft;
  if (field === 'age') d.age = +value || d.age;
  else if (field === 'fullName' || field === 'callsign' || field === 'from') d[field] = value;
  const call = root.querySelector('#lap-call');
  if (call) call.textContent = d.callsign || 'Callsign';
}

/** Handles a click inside the laptop. Returns 'close' when the lid should shut. */
export function lapAction(c: Campaign, v: LapView, action: string): 'close' | void {
  const [verb, a, b] = action.split(':');
  const d = v.draft;
  v.error = '';
  switch (verb) {
    case 'close':
      return 'close';
    case 'app':
      v.app = a as LapApp;
      break;
    case 'mail':
      v.mailId = +a;
      c.readMail(+a);
      break;
    case 'step': {
      const to = Math.max(0, Math.min(4, +a));
      // going forward, each page has to be finished before the next one opens
      const stuck = to <= v.step ? null : v.step === 1 ? identityProblem(d) : v.step === 2 && d.answers.some((x) => x < 0) ? 'Every question needs an answer' : v.step === 3 && pointsLeft(d) ? `${pointsLeft(d)} points still to place` : to > v.step + 1 ? 'One page at a time' : null;
      if (stuck) v.error = stuck;
      else v.step = to;
      break;
    }
    case 'skin':
      if (SKINS.includes(a)) d.look.skin = a;
      break;
    case 'hair':
      if (HAIRS.includes(a)) d.look.hair = a;
      break;
    case 'tag':
      if (TAGS.includes(a)) d.color = a;
      break;
    case 'style':
      if (STYLES.some((s) => s.id === a)) d.look.style = a as ProfileDraft['look']['style'];
      break;
    case 'beard':
      d.look.beard = !d.look.beard;
      break;
    case 'scar':
      d.look.scar = !d.look.scar;
      break;
    case 'voice':
      if (VOICES[a]) d.voice = a;
      break;
    case 'ans':
      if (QUIZ[+a]?.answers[+b]) d.answers[+a] = +b;
      break;
    case 'attr':
      if (ATTRS.some((x) => x.key === a)) nudge(d, a as AttrKey, +b);
      break;
    case 'kit':
      if (KITS.some((k) => k.id === a)) d.kit = a;
      break;
    case 'enlist':
      if (c.enlist(d)) {
        v.draft = blankDraft();
        v.step = 0;
      } else v.error = c.profileProblem(d) ?? 'Not now';
      break;
    case 'to':
      v.shipTo = a;
      break;
    case 'order':
      c.order(a, v.shipTo);
      break;
  }
}
