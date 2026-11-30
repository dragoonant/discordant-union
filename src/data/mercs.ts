import type { UnitSpec } from '../sim/scenario';

export type Bark =
  | 'deploy' | 'spot' | 'kill' | 'hurt' | 'interrupt' | 'miss' | 'empty'
  | 'friendDown' | 'rivalDown' | 'allyDown' | 'friendKill' | 'aid' | 'thanks' | 'loot' | 'shaken';

export type HairStyle = 'short' | 'long' | 'bald' | 'cap' | 'bun' | 'grey';
export interface Look {
  skin: string;
  hair: string;
  style: HairStyle;
  beard?: boolean;
  scar?: boolean;
}

export interface MercDef {
  id: string;
  /** Callsign: what everyone calls them and what shows on the map. */
  name: string;
  fullName: string;
  role: string;
  age: number;
  from: string;
  fee: number;
  /** Daily wage, when it is not the usual share of the fee. */
  wage?: number;
  /** Cannot be hired until someone in the valley sends them your way. */
  locked?: boolean;
  /** What became of them, if they live to see the end. */
  epilogue: string;
  color: string;
  bio: string;
  look: Look;
  spec: UnitSpec;
  /** {n} is replaced with the name of whoever the line is about. */
  lines: Record<Bark, string[]>;
}

const merc = (
  name: string, kind: string, color: string, hp: number,
  s: [agi: number, dex: number, mrk: number, med: number, lvl: number],
  weapon: string, pack: [string, number][],
  rest: Pick<UnitSpec, 'vest' | 'helmet' | 'traits' | 'likes' | 'dislikes'>,
): UnitSpec => ({
  name, kind, side: 'player', color, hp,
  stats: { agility: s[0], dexterity: s[1], marksmanship: s[2], medical: s[3], level: s[4] },
  weapon, pack, ...rest,
});


export const MERCS: MercDef[] = [
  {
    id: 'vega', name: 'Vega', fullName: 'Marisol Vega', role: 'Marksman', age: 34, from: 'Valparaíso', fee: 3200, color: '#4f8fe6',
    epilogue: "Vega took her pay in full and a rifle from the fort's armoury. She was seen once more, at a shooting range in Valparaíso, alone at the far end of the line.",
    bio: 'Former competition shooter who found out that targets which shoot back pay better. Precise, unhurried, and happiest when the rest of the squad is somewhere else.',
    look: { skin: '#c99672', hair: '#2a1d16', style: 'bun' },
    spec: merc('Vega', 'Marksman', '#4f8fe6', 70, [78, 80, 90, 20, 4], 'rifle', [['a762', 20], ['medkit', 2]], { vest: 'flak', traits: ['deadeye', 'loner'], likes: ['Okafor'], dislikes: ['Rook'] }),
    lines: {
      deploy: ['Find me a quiet spot with a view.'],
      spot: ['Movement. I have him.', "Contact. Don't rush me."],
      kill: ['One less.', 'He should have stayed inside.'],
      hurt: ["I'm hit. Still shooting.", 'That was careless of me.'],
      interrupt: ['Too slow.', 'I saw that.'],
      miss: ['Wind. Obviously.'],
      empty: ['Dry. Reloading.'],
      friendDown: ['{n}? No. No, get up.', 'Not {n}. Somebody pays for that.'],
      rivalDown: ['{n} always did stand too close to things.'],
      allyDown: ['{n} is down. Keep your spacing.'],
      friendKill: ['Clean, {n}. Very clean.'],
      aid: ['Hold still. I am not gentle.'],
      thanks: ['Fine. Thank you.'],
      loot: ['Might be useful.'],
      shaken: ['I cannot hold the sights steady.'],
    },
  },
  {
    id: 'brick', name: 'Brick', fullName: 'Tobias Hallan', role: 'Breacher', age: 41, from: 'Tromsø', fee: 2400, color: '#e0913f',
    epilogue: "Brick stayed in Sant Aldo for the party and then for three more weeks. The town still has the door he took off the fort's main gate. It is a table now.",
    bio: 'Ex-dockworker, ex-bouncer, ex-husband. Goes through doors first and considers that a personality. Surprisingly good company.',
    look: { skin: '#e3b796', hair: '#b5722c', style: 'short', beard: true },
    spec: merc('Brick', 'Breacher', '#e0913f', 95, [60, 60, 70, 10, 3], 'shotgun', [['a12g', 18], ['grenade', 2], ['medkit', 2]], { vest: 'plate', helmet: 'helmet', traits: ['tough'], likes: ['Wren', 'Rook'], dislikes: ['Sable'] }),
    lines: {
      deploy: ['Point me at a door.'],
      spot: ["There's one. Can I break him?", 'Company.'],
      kill: ["Door's open.", 'Stay down, friend.'],
      hurt: ['Ow. Rude.', 'That all you got?'],
      interrupt: ['Surprise.', 'Me first.'],
      miss: ['I loosened him up.'],
      empty: ['Click. Hate that sound.'],
      friendDown: ['{n}! Which one of you did that?!', 'Aw, no. Not the little one.'],
      rivalDown: ['Never liked {n}. Still. Hell.'],
      allyDown: ["{n}'s down! Tighten up!"],
      friendKill: ['Ha! Did you see {n}?'],
      aid: ['Big hands, sorry. Hold on.'],
      thanks: ['Good as new. Ish.'],
      loot: ['Finders keepers.'],
      shaken: ["This is going bad. I don't like it."],
    },
  },
  {
    id: 'okafor', name: 'Okafor', fullName: 'Dr. Chidi Okafor', role: 'Medic', age: 38, from: 'Enugu', fee: 2600, color: '#46b98f',
    epilogue: "Dr. Okafor reopened the clinic in Marrow and ran it for a year before a hospital somewhere finally forgave him. He writes to the valley every Christmas.",
    bio: 'Trauma surgeon who left a hospital post for reasons he describes as administrative. Shoots well enough, patches better, and feels every casualty personally.',
    look: { skin: '#6b4630', hair: '#16110e', style: 'short' },
    spec: merc('Okafor', 'Medic', '#46b98f', 75, [70, 85, 68, 88, 3], 'carbine', [['a556', 60], ['medkit', 10], ['grenade', 1]], { vest: 'flak', traits: ['surgeon', 'softhearted'], likes: ['Vega', 'Mags'], dislikes: ['Rook'] }),
    lines: {
      deploy: ['Try to come back in the number of pieces you left in.'],
      spot: ['Contact. Try not to need me.', 'I see one. Heads down.'],
      kill: ['Beyond my help now.', 'I did warn him. Mentally.'],
      hurt: ['Physician, heal thyself.', "I'm bleeding on my own kit."],
      interrupt: ['Hold still, please.', 'Steady hands.'],
      miss: ['A warning shot. Deliberate.'],
      empty: ['Empty. One moment.'],
      friendDown: ['{n}! I can still... no. No, I cannot.', 'I should have been closer to {n}.'],
      rivalDown: ['I did not like {n}. I would still have saved him.'],
      allyDown: ['{n} is gone. I could not reach them.'],
      friendKill: ['Well done, {n}. Now keep your head down.'],
      aid: ['Pressure here. Breathe. You will live.', 'This will sting, {n}.'],
      thanks: ['Doctors make poor patients. Thank you.'],
      loot: ['He will not be needing it.'],
      shaken: ['Too many. We are losing too many.'],
    },
  },
  {
    id: 'wren', name: 'Wren', fullName: 'Tamsin Ashby', role: 'Scout', age: 26, from: 'Cardiff', fee: 2200, color: '#c078e0',
    epilogue: "Wren left before the speeches. A postcard arrived from somewhere with palm trees: no message, just a drawing of a small bird.",
    bio: 'Courier, climber, occasional burglar. Sees trouble before anyone else and is usually already leaving. Does not take a punch well.',
    look: { skin: '#f0cdb4', hair: '#7a2f8a', style: 'long' },
    spec: merc('Wren', 'Scout', '#c078e0', 65, [92, 78, 74, 30, 3], 'smg', [['a9mm', 90], ['grenade', 1], ['medkit', 2]], { vest: 'flak', traits: ['alert', 'glassjaw'], likes: ['Brick', 'Mags'], dislikes: [] }),
    lines: {
      deploy: ["I'll go have a look, shall I?"],
      spot: ['Got eyes on one!', 'Psst. Over there.'],
      kill: ["Tag. You're out.", "Didn't even hear me."],
      hurt: ["Ah! Okay. Okay, I'm fine.", 'Fast, not bulletproof.'],
      interrupt: ['Ha! Saw you first.', 'Nope.'],
      miss: ['He ducked. He definitely ducked.'],
      empty: ['Out! Out out out.'],
      friendDown: ['{n}! Get up, you great lump, get UP!', 'No no no. Not {n}.'],
      rivalDown: ['{n} is down. Um. Sorry?'],
      allyDown: ["{n}'s gone! We need to move!"],
      friendKill: ['Yes, {n}! That is how you do it!'],
      aid: ['I watched a video on this once.'],
      thanks: ['Ta. Owe you one.'],
      loot: ["Ooh, what's this?"],
      shaken: ["I want to go home. Can we go home?"],
    },
  },
  {
    id: 'sable', name: 'Sable', fullName: 'Ilya Sabelnikov', role: 'Officer', age: 45, from: 'Riga', fee: 3600, color: '#d94f6a',
    epilogue: "Sable submitted an itemised report on everything the campaign did wrong, then accepted a command with the valley's new defence force. Nobody argues with him twice.",
    bio: 'Twenty years as somebody\'s officer, in three armies, none of which will confirm it. The best all-round soldier on the books and the first to tell you so.',
    look: { skin: '#e6c3a6', hair: '#3b3f47', style: 'cap', scar: true },
    spec: merc('Sable', 'Officer', '#d94f6a', 80, [74, 76, 82, 25, 5], 'carbine', [['a556', 60], ['grenade', 1], ['medkit', 2]], { vest: 'plate', helmet: 'helmet', traits: ['autoweapons', 'arrogant'], likes: [], dislikes: ['Brick', 'Pike'] }),
    lines: {
      deploy: ['Do as I do and most of you will survive.'],
      spot: ['Target. Amateurs, by the look.', 'There. Sloppy sentry.'],
      kill: ['As expected.', 'Textbook.'],
      hurt: ['A scratch. Note the angle it came from.', 'Unacceptable.'],
      interrupt: ['Predictable.', 'I was waiting for that.'],
      miss: ['The weapon pulls left.'],
      empty: ['Magazine.'],
      friendDown: ['{n} is lost.'],
      rivalDown: ['{n} was a liability. Now he is a statistic.'],
      allyDown: ['{n} is down. Do not waste it.'],
      friendKill: ['Adequate, {n}.'],
      aid: ['Stop moving. That is an order.'],
      thanks: ['Acceptable work.'],
      loot: ['Requisitioned.'],
      shaken: ['This operation was badly planned. Not by me.'],
    },
  },
  {
    id: 'rook', name: 'Rook', fullName: 'Desmond Achterberg', role: 'Grenadier', age: 29, from: 'Durban', fee: 2000, color: '#e6c14a',
    epilogue: "Rook asked for the contract to demolish what was left of the fort, and got it. He says it is the best job he ever had.",
    bio: 'Quarry blaster who discovered there is a market for people who enjoy that sort of thing. Either the life of the party or the reason it ended.',
    look: { skin: '#a8714e', hair: '#1a1410', style: 'bald', beard: true },
    spec: merc('Rook', 'Grenadier', '#e6c14a', 80, [66, 72, 66, 15, 2], 'smg', [['a9mm', 60], ['grenade', 4], ['medkit', 2]], { vest: 'flak', traits: ['grenadier', 'hothead'], likes: ['Brick'], dislikes: ['Okafor', 'Vega'] }),
    lines: {
      deploy: ['Tell me I can blow something up.'],
      spot: ['Ooh, a volunteer!', 'I see one! I see one!'],
      kill: ['BOOM. Well. Bang. Same thing.', 'Next!'],
      hurt: ['You did NOT just do that!', 'Right. Now I am angry.'],
      interrupt: ['Mine!', 'Too slow, china.'],
      miss: ['That was a ranging shot!'],
      empty: ['Empty?! Already?'],
      friendDown: ["{n}!! I'll bury the lot of you!", 'They got {n}. They got {n}!'],
      rivalDown: ['{n} finally ran out of opinions.'],
      allyDown: ["{n}'s dead! This is all going wrong!"],
      friendKill: ['YES {n}! Do it again!'],
      aid: ['Spit and tape. You are fine.'],
      thanks: ['Cheers, bru.'],
      loot: ['Mine now.'],
      shaken: ["We're finished! We're all finished!"],
    },
  },
  {
    id: 'mags', name: 'Mags', fullName: 'Magdalena Ferreira', role: 'Rifleman', age: 36, from: 'Porto', fee: 1900, color: '#6fc7d9',
    epilogue: "Mags bought a fishing boat with her pay and keeps it at Low Ferry. She says it is quieter work, and almost means it.",
    bio: 'Ten years a coast guard gunner, two as a fishing boat mechanic, and nothing has surprised her since. Not fast, not flashy, never rattled.',
    look: { skin: '#d4a583', hair: '#4a3324', style: 'short' },
    spec: merc('Mags', 'Rifleman', '#6fc7d9', 85, [64, 66, 72, 35, 3], 'carbine', [['a556', 90], ['medkit', 3]], { vest: 'flak', helmet: 'helmet', traits: ['steady'], likes: ['Wren', 'Okafor', 'Pike'], dislikes: [] }),
    lines: {
      deploy: ['Same as any other shift.'],
      spot: ['One there. No hurry.', 'Seen.'],
      kill: ["That's him done.", 'Next.'],
      hurt: ["I've had worse off a winch.", 'Hit. Carrying on.'],
      interrupt: ['Saw you coming.', 'There you are.'],
      miss: ['Missed. Happens.'],
      empty: ['Changing mag.'],
      friendDown: ['{n}... Right. Right. Later for that.', 'Ah, {n}. Damn it.'],
      rivalDown: ['{n} is down.'],
      allyDown: ['{n} is down. Keep working.'],
      friendKill: ['Nice shooting, {n}.'],
      aid: ["Hold this. Don't look at it."],
      thanks: ['Much obliged.'],
      loot: ["Waste not."],
      shaken: ["Even I don't like these odds."],
    },
  },
  {
    id: 'pike', name: 'Pike', fullName: 'Eamon Pike', role: 'Old Soldier', age: 61, from: 'Cork', fee: 900, color: '#a9b0a0',
    epilogue: "Pike collected the pension at last. He drinks to absent friends in a bar in Cork, and for once the list did not get longer.",
    bio: 'Has fought in more places than he can spell and outlived everyone who taught him. The hands shake now and the knees are worse. The nerve is exactly where he left it.',
    look: { skin: '#e8c2a8', hair: '#c9cdd0', style: 'grey', beard: true },
    spec: merc('Pike', 'Old Soldier', '#a9b0a0', 60, [50, 62, 76, 40, 5], 'pistol', [['a9mm', 48], ['medkit', 3]], { traits: ['oldhand', 'shaky'], likes: ['Mags'], dislikes: ['Sable'] }),
    lines: {
      deploy: ['One more, then. For the pension.'],
      spot: ['There he is, the poor eejit.', 'I see him. Give me a minute.'],
      kill: ['Sorry, son.', 'Still got it. Some of it.'],
      hurt: ["Ah, that's the good shoulder!", "I've been shot by better."],
      interrupt: ['Old, lad. Not blind.', 'Seen that trick in \'82.'],
      miss: ['The hands. It is the hands.'],
      empty: ['Empty. Bear with me.'],
      friendDown: ["{n}, girl, no. That should've been me.", 'Ah, {n}. Ah, no.'],
      rivalDown: ['Never speak ill of the dead. So I will say nothing about {n}.'],
      allyDown: ["{n}'s gone. Seen it before. Keep on."],
      friendKill: ['Lovely shot, {n}. Lovely.'],
      aid: ['Done this in worse places. Bite down.'],
      thanks: ["You're a saint."],
      loot: ['A soldier never passes up kit.'],
      shaken: ["It's a bad one, this. Still here, though."],
    },
  },
  {
    id: 'nela', name: 'Nela', fullName: 'Nela Haas', role: 'Hunter', age: 23, from: 'Low Ferry', fee: 0, wage: 150, locked: true, color: '#8fbf4d',
    epilogue: "Nela Haas went home to Low Ferry and the river. When the council formed a militia of its own, she was the first name on the list and the last one anybody wanted to cross.",
    bio: "The ferryman's daughter. Grew up shooting duck on the river at dusk, and spent a month in Orsk's depot learning to hate him. Asks for little and misses less.",
    look: { skin: '#e0b592', hair: '#5a3a1e', style: 'long' },
    spec: merc('Nela', 'Hunter', '#8fbf4d', 70, [80, 70, 80, 30, 2], 'rifle', [['a762', 25], ['medkit', 2]], { traits: ['nightowl'], likes: ['Pike', 'Okafor'], dislikes: ['Sable'] }),
    lines: {
      deploy: ['This is my valley. Follow me.'],
      spot: ['There. By the light.', "One of Orsk's. I see him."],
      kill: ['For the depot.', 'That one I knew.'],
      hurt: ['Hit! It is not deep.', 'I have had worse from brambles.'],
      interrupt: ['I heard you breathing.', 'Too loud.'],
      miss: ['He moved. They do that.'],
      empty: ['Empty. Wait.'],
      friendDown: ['{n}... no. Not for my valley. Not {n}.'],
      rivalDown: ['{n} is dead. He was still one of ours.'],
      allyDown: ['{n} has fallen. I will remember the name.'],
      friendKill: ['Good, {n}. My father would buy you a drink.'],
      aid: ['My mother taught me this. Hold still.'],
      thanks: ['Thank you. Truly.'],
      loot: ['We can use this.'],
      shaken: ['We are losing. I will not leave. But we are losing.'],
    },
  },
];

export const DEFAULT_SQUAD = ['vega', 'brick', 'okafor', 'wren'];
export const mercByName = (name: string) => MERCS.find((m) => m.name === name);

/** How the player's own character talks. Picked when the profile is filled in. */
export const VOICES: Record<string, { name: string; desc: string; lines: Record<Bark, string[]> }> = {
  dry: {
    name: 'Dry',
    desc: 'Says little, means most of it.',
    lines: {
      deploy: ['My name is on the contract. Let us earn it.'],
      spot: ['Contact.', 'There. One of his.'],
      kill: ['Down.', 'That is one the council owes me for.'],
      hurt: ['Hit. I am still on my feet.', 'That was meant for me, then.'],
      interrupt: ['I think not.', 'Mine.'],
      miss: ['Missed. Noted.'],
      empty: ['Empty. Cover me.'],
      friendDown: ['{n} is down. That one is on me.'],
      rivalDown: ['{n} is down.'],
      allyDown: ['{n} is down. I hired them. Remember that.', 'We have lost {n}. Keep moving.'],
      friendKill: ['Good work, {n}.'],
      aid: ['Hold still, {n}. I am paying for those bandages.'],
      thanks: ['Thank you. Back to work.'],
      loot: ['The company will take that.'],
      shaken: ['This is not what I signed for.'],
    },
  },
  brash: {
    name: 'Brash',
    desc: 'Loud, cheerful, first through the gate.',
    lines: {
      deploy: ['Right! Who wants to free a valley?'],
      spot: ['Got one! Over there!', 'Hello, sunshine.'],
      kill: ['Ha! Put that on the invoice!', 'Next!'],
      hurt: ['Ow! I am the BOSS, you know!', 'Somebody shoot that one for me!'],
      interrupt: ['Not on my payroll!', 'Too slow!'],
      miss: ['He moved! You all saw him move!'],
      empty: ['Empty! Somebody keep them busy!'],
      friendDown: ['{n}! No! Who did that?!'],
      rivalDown: ['{n} is down!'],
      allyDown: ['{n} is down! They will pay for that!', 'Not {n}! Come on!'],
      friendKill: ['Beautiful, {n}! Bonus for you!'],
      aid: ['You are fine, {n}. You are fine. Probably.'],
      thanks: ['Cheers. Drinks are on me.'],
      loot: ['Ooh. Company property.'],
      shaken: ['This was a much better idea on paper!'],
    },
  },
  quiet: {
    name: 'Quiet',
    desc: 'Careful, a little worried, gets it done anyway.',
    lines: {
      deploy: ['Slowly, please. I would like everyone back.'],
      spot: ['I see one. Careful.', 'Someone is there.'],
      kill: ['It is done.', 'I did not enjoy that.'],
      hurt: ['I am hit. I can go on.', 'That hurt more than I expected.'],
      interrupt: ['I saw you.', 'Wait. Now.'],
      miss: ['Sorry. Again.'],
      empty: ['I am out. One moment.'],
      friendDown: ['{n}... I am so sorry.'],
      rivalDown: ['{n} has fallen.'],
      allyDown: ['{n} has fallen. I brought them here.', 'We lost {n}. I will write to the family.'],
      friendKill: ['Well done, {n}. Thank you.'],
      aid: ['Easy, {n}. I have you.'],
      thanks: ['Thank you. Truly.'],
      loot: ['We may need this.'],
      shaken: ['I do not know if we can do this.'],
    },
  },
};

export function barkLine(m: MercDef | undefined, kind: Bark, about?: string): { text: string; clips: string[] } | null {
  const list = m?.lines[kind];
  if (!m || !list?.length) return null;
  const i = Math.floor(Math.random() * list.length);
  const key = `${m.id}-${kind}-${i}`;
  // a line that names someone has a recording for that name, or failing that one without any name
  const named = list[i].includes('{n}') && about ? [`${key}-${about.toLowerCase()}`] : [];
  return { text: list[i].replaceAll('{n}', about ?? 'them'), clips: [...named, key] };
}
