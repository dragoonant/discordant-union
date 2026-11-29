import { HairStyle, Look, MercDef, MERCS, VOICES } from '../data/mercs';
import { TRAITS } from '../sim/traits';

/**
 * S.E.L.F., the Standard Evaluation for Licensed Freelancers: the bureau that turns the player
 * into a soldier on the books. A questionnaire decides a talent and a flaw, a pool of points
 * decides the rest, and the result fights alongside the hired mercs for no wage at all.
 */
export const PROFILE_FEE = 2000;
export const YOU = 'you';

export type AttrKey = 'hp' | 'agility' | 'dexterity' | 'marksmanship' | 'medical';
export const ATTRS: { key: AttrKey; label: string; short: string; min: number; max: number; what: string }[] = [
  { key: 'hp', label: 'Health', short: 'HP', min: 50, max: 95, what: 'How much you can take before you stop.' },
  { key: 'agility', label: 'Agility', short: 'AGI', min: 40, max: 90, what: 'Action points each turn, and who moves first.' },
  { key: 'dexterity', label: 'Dexterity', short: 'DEX', min: 40, max: 90, what: 'Quick hands: interrupts, grenades, bandages.' },
  { key: 'marksmanship', label: 'Marksmanship', short: 'MRK', min: 40, max: 90, what: 'Whether the bullet goes where you meant.' },
  { key: 'medical', label: 'Medical', short: 'MED', min: 10, max: 90, what: 'How much good you do with a first aid kit.' },
];
/** Every profile adds up to this. About what a mid-priced professional has. */
export const ATTR_POOL = 320;

export interface Kit {
  id: string;
  name: string;
  desc: string;
  weapon: string;
  pack: [string, number][];
  vest?: string;
  helmet?: string;
}
export const KITS: Kit[] = [
  { id: 'rifleman', name: 'Rifleman', desc: 'Carbine, flak vest, two magazines spare.', weapon: 'carbine', pack: [['a556', 60], ['medkit', 2]], vest: 'flak' },
  { id: 'pointman', name: 'Point man', desc: 'Compact SMG, two grenades, flak vest and helmet.', weapon: 'smg', pack: [['a9mm', 90], ['grenade', 2], ['medkit', 2]], vest: 'flak', helmet: 'helmet' },
  { id: 'breacher', name: 'Breacher', desc: 'Pump shotgun, a grenade, flak vest and helmet.', weapon: 'shotgun', pack: [['a12g', 18], ['grenade', 1], ['medkit', 2]], vest: 'flak', helmet: 'helmet' },
  { id: 'marksman', name: 'Marksman', desc: 'Scoped rifle and twenty rounds. No armour: do not be seen.', weapon: 'rifle', pack: [['a762', 20], ['medkit', 2]] },
  { id: 'medic', name: 'Medic', desc: 'Pistol, a full surgical bag, flak vest and helmet.', weapon: 'pistol', pack: [['a9mm', 36], ['medkit', 10]], vest: 'flak', helmet: 'helmet' },
];

export interface Answer {
  text: string;
  /** Traits this answer counts towards. */
  toward: string[];
}
export interface Question {
  ask: string;
  answers: Answer[];
}
export const QUIZ: Question[] = [
  {
    ask: 'A stranger at the bar announces that your outfit are amateurs. You:',
    answers: [
      { text: 'Explain, at length and with examples, exactly how wrong he is.', toward: ['arrogant', 'deadeye'] },
      { text: 'Hit him. Then finish his drink.', toward: ['hothead', 'tough'] },
      { text: 'Buy him another and find out who he works for.', toward: ['alert'] },
      { text: 'Finish your own drink and leave by the back, alone.', toward: ['loner', 'steady'] },
    ],
  },
  {
    ask: 'The shooting starts. Where are you?',
    answers: [
      { text: 'Already on a roof, with a view and nobody talking to me.', toward: ['deadeye', 'loner'] },
      { text: 'Halfway through the front door.', toward: ['tough', 'hothead'] },
      { text: 'Wherever somebody is bleeding.', toward: ['surgeon', 'softhearted'] },
      { text: 'Where I was told to be, with the safety off.', toward: ['steady'] },
    ],
  },
  {
    ask: 'Three in the morning. Your turn on watch.',
    answers: [
      { text: 'Wide awake. I have always liked the dark.', toward: ['nightowl'] },
      { text: 'Awake. I heard something an hour ago and have not blinked since.', toward: ['alert', 'shaky'] },
      { text: 'Awake, composing a complaint about the watch roster.', toward: ['arrogant'] },
      { text: 'Awake. I have done this in worse places.', toward: ['oldhand'] },
    ],
  },
  {
    ask: 'The quartermaster says you may take one more thing. You take:',
    answers: [
      { text: 'The crate marked FRAGILE. It is not fragile.', toward: ['grenadier', 'hothead'] },
      { text: 'More ammunition. All of it, if he is not looking.', toward: ['autoweapons'] },
      { text: 'A proper surgical kit.', toward: ['surgeon'] },
      { text: 'The good scope, and a third coffee.', toward: ['deadeye', 'shaky'] },
    ],
  },
  {
    ask: 'A teammate goes down in the open.',
    answers: [
      { text: 'I am already running. I do not remember deciding to.', toward: ['softhearted', 'tough'] },
      { text: 'Whoever did it goes down next. Then I see to my friend.', toward: ['hothead', 'autoweapons'] },
      { text: 'I keep doing my job. That is what gets them home.', toward: ['steady', 'oldhand'] },
      { text: 'I told them not to stand there. I did tell them.', toward: ['arrogant', 'alert'] },
    ],
  },
  {
    ask: 'A fair description of you, from someone who has worked with you:',
    answers: [
      { text: '“Never rattled. It is a little unnerving.”', toward: ['oldhand', 'steady'] },
      { text: '“Never where you left them.”', toward: ['alert', 'loner'] },
      { text: '“Never knowingly under-armed.”', toward: ['grenadier', 'autoweapons'] },
      { text: '“Sees everything, and bruises like a peach.”', toward: ['nightowl', 'glassjaw'] },
    ],
  },
];

export const SKINS = ['#f0cdb4', '#e3b796', '#d4a583', '#c99672', '#a8714e', '#6b4630'];
export const HAIRS = ['#16110e', '#2a1d16', '#5a3a1e', '#b5722c', '#d9b96a', '#c9cdd0', '#7a2f8a', '#a8322a'];
export const STYLES: { id: HairStyle; name: string }[] = [
  { id: 'short', name: 'Short' },
  { id: 'long', name: 'Long' },
  { id: 'bun', name: 'Tied up' },
  { id: 'bald', name: 'Shaved' },
  { id: 'cap', name: 'Cap' },
  { id: 'grey', name: 'Receding' },
];
export const TAGS = ['#f2f0e6', '#ff8f6b', '#7fd6c2', '#f08fc0', '#9db8ff', '#c6e36b'];

export interface ProfileDraft {
  fullName: string;
  callsign: string;
  from: string;
  age: number;
  look: Look;
  color: string;
  voice: string;
  /** One index per question; -1 while unanswered. */
  answers: number[];
  attrs: Record<AttrKey, number>;
  kit: string;
}

export function blankDraft(): ProfileDraft {
  return {
    fullName: '',
    callsign: '',
    from: '',
    age: 30,
    look: { skin: SKINS[2], hair: HAIRS[1], style: 'short' },
    color: TAGS[0],
    voice: 'dry',
    answers: QUIZ.map(() => -1),
    attrs: { hp: 70, agility: 65, dexterity: 65, marksmanship: 65, medical: 25 },
    kit: 'rifleman',
  };
}

export const pointsLeft = (d: ProfileDraft) => ATTR_POOL - ATTRS.reduce((n, a) => n + d.attrs[a.key], 0);

/** Moves an attribute by up to the given amount, within its limits and the points left. */
export function nudge(d: ProfileDraft, key: AttrKey, by: number) {
  const a = ATTRS.find((x) => x.key === key)!;
  const room = by > 0 ? Math.min(by, a.max - d.attrs[key], pointsLeft(d)) : Math.max(by, a.min - d.attrs[key]);
  d.attrs[key] += room;
}

/** What the questionnaire makes of you: the talent and the flaw the answers lean towards most. */
export function assess(answers: number[]): { talent: string; flaw: string } {
  const score: Record<string, number> = {};
  QUIZ.forEach((q, i) => q.answers[answers[i]]?.toward.forEach((t) => (score[t] = (score[t] ?? 0) + 1)));
  const top = (bad: boolean, fallback: string) =>
    // a tie goes to whichever the answers pointed at first
    Object.keys(score).reduce((best, t) => (!!TRAITS[t].bad === bad && score[t] > (score[best] ?? 0) ? t : best), '') || fallback;
  return { talent: top(false, 'steady'), flaw: top(true, 'softhearted') };
}

export function identityProblem(d: ProfileDraft): string | null {
  const call = d.callsign.trim();
  if (d.fullName.trim().length < 2) return 'The form needs your name';
  if (call.length < 2 || call.length > 10) return 'A callsign is 2 to 10 letters';
  if (!/^[\p{L}\p{N}][\p{L}\p{N} '-]*$/u.test(call)) return 'Letters and numbers only in a callsign';
  if (MERCS.some((m) => m.name.toLowerCase() === call.toLowerCase())) return `There is already a ${call} on the books`;
  return null;
}

export function draftProblem(d: ProfileDraft): string | null {
  const id = identityProblem(d);
  if (id) return id;
  if (d.answers.some((a, i) => !QUIZ[i].answers[a])) return 'The questionnaire is not finished';
  if (ATTRS.some((a) => d.attrs[a.key] < a.min || d.attrs[a.key] > a.max) || pointsLeft(d) < 0) return 'Those numbers do not add up';
  if (pointsLeft(d) > 0) return `${pointsLeft(d)} points still to place`;
  if (!KITS.some((k) => k.id === d.kit) || !VOICES[d.voice]) return 'Pick a kit';
  return null;
}

/** The finished file: the same shape as any merc on the books, so the rest of the game needs no special cases. */
export function buildProfile(d: ProfileDraft): MercDef {
  const { talent, flaw } = assess(d.answers);
  const kit = KITS.find((k) => k.id === d.kit)!;
  const name = d.callsign.trim();
  const fullName = d.fullName.trim();
  const from = d.from.trim() || 'parts unknown';
  return {
    id: YOU,
    name,
    fullName,
    role: 'Commander',
    age: Math.max(18, Math.min(70, Math.round(d.age) || 30)),
    from,
    fee: 0,
    wage: 0,
    color: d.color,
    epilogue: `${fullName} signed the last page of the contract in the council chamber at Sant Aldo and handed back the cheque book. The valley offered a house, a pension and a street name. Which of them were accepted depends on who is telling it.`,
    bio: `Holder of the Halden contract. ${TRAITS[talent].name} by assessment, ${TRAITS[flaw].name.toLowerCase()} by the same assessment. Draws no wage, and the contract ends if they do.`,
    look: { ...d.look },
    spec: {
      name,
      kind: 'Commander',
      side: 'player',
      color: d.color,
      hp: d.attrs.hp,
      stats: { agility: d.attrs.agility, dexterity: d.attrs.dexterity, marksmanship: d.attrs.marksmanship, medical: d.attrs.medical, level: 2 },
      weapon: kit.weapon,
      pack: kit.pack.map(([id, n]): [string, number] => [id, n]),
      vest: kit.vest,
      helmet: kit.helmet,
      traits: [talent, flaw],
      likes: [],
      dislikes: [],
      vip: true,
    },
    lines: VOICES[d.voice].lines,
  };
}
