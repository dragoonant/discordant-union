import { describe, expect, it } from 'vitest';
import { Campaign, CATALOGUE, DELIVERY_HOURS, MAX_SQUAD, orderPrice, START_CASH } from '../src/campaign/campaign';
import { epilogue } from '../src/campaign/ending';
import { assess, ATTR_POOL, ATTRS, blankDraft, buildProfile, draftProblem, identityProblem, nudge, pointsLeft, PROFILE_FEE, ProfileDraft, QUIZ } from '../src/campaign/profile';
import { barkLine, MERCS } from '../src/data/mercs';
import { Game } from '../src/sim/game';
import { ITEMS } from '../src/sim/items';
import { TRAITS } from '../src/sim/traits';
import { game, soldier } from './helpers';

/** A finished form: every question answered the same way, every point placed. */
function filled(over: Partial<ProfileDraft> = {}, answer = 0): ProfileDraft {
  const d = blankDraft();
  d.fullName = 'Alex Morgan';
  d.callsign = 'Boss';
  d.answers = QUIZ.map(() => answer);
  nudge(d, 'marksmanship', 99);
  nudge(d, 'hp', 99);
  nudge(d, 'agility', 99);
  return Object.assign(d, over);
}

describe('the profile form', () => {
  it('hands everyone the same total and keeps each number inside its limits', () => {
    const d = blankDraft();
    expect(pointsLeft(d)).toBeGreaterThan(0);
    nudge(d, 'marksmanship', 500);
    expect(d.attrs.marksmanship).toBe(90);
    nudge(d, 'medical', -500);
    expect(d.attrs.medical).toBe(10);
    for (const a of ATTRS) nudge(d, a.key, 500);
    expect(pointsLeft(d)).toBe(0);
    expect(ATTRS.reduce((n, a) => n + d.attrs[a.key], 0)).toBe(ATTR_POOL);
    for (const a of ATTRS) expect(d.attrs[a.key]).toBeLessThanOrEqual(a.max);
  });

  it('reads one talent and one flaw out of the answers', () => {
    for (let a = 0; a < 4; a++) {
      const r = assess(QUIZ.map(() => a));
      expect(TRAITS[r.talent].bad).toBeFalsy();
      expect(TRAITS[r.flaw].bad).toBe(true);
    }
    expect(assess(QUIZ.map(() => 1))).toEqual({ talent: 'tough', flaw: 'hothead' });
    // every trait the questionnaire mentions is a real one
    for (const q of QUIZ) for (const ans of q.answers) for (const t of ans.toward) expect(TRAITS[t]).toBeTruthy();
  });

  it('will not file a form that is unfinished or borrows a name', () => {
    expect(draftProblem(blankDraft())).toMatch(/name/);
    expect(identityProblem(filled({ callsign: 'vega' }))).toMatch(/already/);
    expect(identityProblem(filled({ callsign: 'X' }))).toMatch(/2 to 10/);
    const d = filled();
    d.answers[3] = -1;
    expect(draftProblem(d)).toMatch(/questionnaire/);
    const e = filled();
    nudge(e, 'hp', -5);
    expect(draftProblem(e)).toMatch(/5 points/);
    expect(draftProblem(filled())).toBeNull();
  });

  it('builds a soldier like any other, with a voice', () => {
    const m = buildProfile(filled({ voice: 'brash', kit: 'breacher' }));
    expect(m.spec.vip).toBe(true);
    expect(m.spec.weapon).toBe('shotgun');
    expect(m.spec.traits).toHaveLength(2);
    expect(m.fee).toBe(0);
    expect(barkLine(m, 'allyDown', 'Vega')?.text).toContain('Vega');
    expect(barkLine(undefined, 'deploy')).toBeNull();
  });
});

describe('playing as yourself', () => {
  it('filing costs the fee once, puts you at the head of the squad, and pays you nothing', () => {
    const c = new Campaign(1);
    expect(c.profileProblem(blankDraft())).toBeTruthy();
    expect(c.enlist(blankDraft())).toBe(false);
    expect(c.enlist(filled())).toBe(true);
    expect(c.cash).toBe(START_CASH - PROFILE_FEE);
    expect(c.enlist(filled({ callsign: 'Other' }))).toBe(false);
    expect(c.hire('vega')).toBe(true);
    expect(c.squad.map((u) => u.name)).toEqual(['Boss', 'Vega']);
    expect(c.leader?.name).toBe('Boss');
    expect(c.def('Boss')?.fullName).toBe('Alex Morgan');
    expect(c.wages()).toBe(c.wages() - 0);
    const justVega = c.wages();
    expect(justVega).toBeGreaterThan(0);
    expect(c.dismiss('Boss')).toBe(false);
    expect(c.dismiss('Vega')).toBe(true);
    expect(c.wages()).toBe(0);
    expect(c.mail.some((m) => m.subject === 'Your evaluation')).toBe(true);
  });

  it('counts you against the squad limit', () => {
    const c = new Campaign(1);
    c.cash = 99999;
    for (const m of MERCS.filter((x) => !x.locked).slice(0, MAX_SQUAD)) expect(c.hire(m.id)).toBe(true);
    expect(c.profileProblem(filled())).toMatch(/full/);
  });

  it('you stay when the money runs out and everyone else walks', () => {
    const c = new Campaign(1);
    c.enlist(filled());
    c.hire('vega');
    c.cash = 0;
    c.wait(16);
    expect(c.squad.map((u) => u.name)).toEqual(['Boss']);
    expect(c.over).toBeNull();
  });

  it('a battle is lost the moment you go down, whoever else is standing', async () => {
    const you = soldier(0, 'player', 1, 1);
    you.vip = true;
    const g = game(['........', '........', '........'], [you, soldier(1, 'player', 1, 2), soldier(2, 'enemy', 6, 1, { facing: 2 })]);
    you.hp = 1;
    you.bleed = 3;
    await g.endTurn();
    expect(you.alive).toBe(false);
    expect(g.alive('player')).toHaveLength(1);
    expect(g.over).toBe(true);
    expect(g.winner).toBe('enemy');
  });

  it('your death ends the contract, and the save survives the trip', () => {
    const c = new Campaign(1);
    c.enlist(filled());
    c.hire('vega');
    c.travel('B4');
    c.travel('C4');
    const again = Campaign.load(c.save());
    expect(again.leader?.vip).toBe(true);
    expect(again.def('Boss')?.look.style).toBe('short');
    const g = new Game(again.startBattle(), 1);
    expect(g.units.find((u) => u.name === 'Boss')!.vip).toBe(true);
    g.units.find((u) => u.name === 'Boss')!.alive = false;
    g.over = true;
    g.winner = 'enemy';
    const rep = again.finishBattle(g);
    expect(rep.outcome).toBe('lost');
    expect(again.over).toBe('lost');
    expect(again.lostWhy).toMatch(/Alex Morgan/);
    expect(again.fallen).toContain('Boss');
    expect(again.profileProblem(filled({ callsign: 'Again' }))).toBeTruthy();
  });

  it('you get a paragraph in the ending if you live to see it', () => {
    const c = new Campaign(1);
    c.enlist(filled());
    expect(epilogue(c).paragraphs.some((p) => p.includes('Alex Morgan'))).toBe(true);
  });
});

describe('the laptop', () => {
  it('starts with mail waiting and counts what is unread', () => {
    const c = new Campaign(1);
    expect(c.mail.map((m) => m.from)).toEqual(['Halden Valley Council', 'Halberd Register', 'Kessler & Daughter', 'S.E.L.F. Bureau']);
    expect(c.unread()).toBe(4);
    c.readMail(c.mail[0].id);
    expect(c.unread()).toBe(3);
    expect(Campaign.load(c.save()).unread()).toBe(3);
  });

  it('mail order costs more, takes a day, and waits in the stores where it was sent', () => {
    const c = new Campaign(1);
    c.hire('pike');
    expect(CATALOGUE).not.toContain('sniper');
    expect(orderPrice('carbine')).toBeGreaterThan(ITEMS.carbine.price);
    expect(c.destinations()).toEqual(['A4']);
    expect(c.order('sniper', 'A4')).toBe(false);
    expect(c.order('carbine', 'A2')).toBe(false); // not ours yet
    const cash = c.cash;
    expect(c.order('carbine', 'A4')).toBe(true);
    expect(c.order('a556', 'A4')).toBe(true);
    expect(c.order('a556', 'A4')).toBe(true);
    expect(c.cash).toBe(cash - orderPrice('carbine') - 2 * orderPrice('a556'));
    expect(c.shipments).toHaveLength(1);
    c.wait(DELIVERY_HOURS - 1);
    expect(c.stashHere()).toHaveLength(0);
    c.wait(1);
    expect(c.shipments).toHaveLength(0);
    expect(c.stashHere()).toEqual([{ id: 'carbine', qty: 30 }, { id: 'a556', qty: 60 }]);
    expect(c.mail.at(-1)!.subject).toMatch(/Delivered/);
    expect(c.take('Pike', 0)).toBe(true);
    expect(c.take('Pike', 0)).toBe(true);
    expect(c.stashHere()).toHaveLength(0);
    const pike = c.squad[0];
    expect(c.equip('Pike', pike.pack.findIndex((p) => p.id === 'carbine'))).toBe(true);
    expect(pike.weapon.id).toBe('carbine');
  });

  it('an order for a town that falls is flown to the Landing instead', () => {
    const c = new Campaign(1);
    c.hire('pike');
    c.sectors.A2.owner = 'player';
    expect(c.destinations()).toEqual(['A2', 'A4']);
    expect(c.order('grenade', 'A2')).toBe(true);
    c.sectors.A2.owner = 'enemy';
    c.wait(DELIVERY_HOURS);
    expect(c.stash.A2).toBeUndefined();
    expect(c.stash.A4).toEqual([{ id: 'grenade', qty: 1 }]);
  });

  it('the stores pass gear from one merc to another, in a sector you hold', () => {
    const c = new Campaign(1);
    c.hire('pike');
    c.hire('mags');
    const [pike, mags] = c.squad;
    const before = mags.pack.find((p) => p.id === 'medkit')!.qty;
    const kits = pike.pack.find((p) => p.id === 'medkit')!.qty;
    expect(c.stow('Pike', pike.pack.findIndex((p) => p.id === 'medkit'))).toBe(true);
    expect(c.take('Mags', 0)).toBe(true);
    expect(mags.pack.find((p) => p.id === 'medkit')!.qty).toBe(before + kits);
    c.travel('A3');
    expect(c.canStore()).toBe(false);
    expect(c.stow('Pike', 0)).toBe(false);
  });
});
