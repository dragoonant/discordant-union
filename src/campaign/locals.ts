/** Something a local will do for the squad once their own problem is dealt with. */
export interface Reward {
  cash?: number;
  /** Extra daily income for a sector. */
  income?: { sector: string; amount: number };
  /** Makes a locked merc available to hire. */
  recruit?: string;
  /** Opens the back room of a town's shop. */
  arsenal?: string;
  /** Soldiers who will not be at the fort when you get there. */
  weakenFort?: number;
}

export interface Local {
  id: string;
  name: string;
  role: string;
  /** Where they are found. They speak to you once the squad holds or stands in the sector. */
  sector: string;
  color: string;
  /** What they say when first met, and while the job is open. */
  meet: string;
  /** What they say once it is done (or always, if they want nothing). */
  after: string;
  job?: {
    title: string;
    /** Take and hold this sector... */
    hold?: string;
    /** ...or hand over this much money. */
    pay?: number;
    reward: Reward;
    /** One line for the log and the job list. */
    rewardText: string;
    /** How this job shows up in the ending. */
    epilogue: string;
  };
  /** A service they offer any time. */
  service?: 'clinic';
}

export const CLINIC_COST = 400;

export const LOCALS: Local[] = [
  {
    id: 'brandt', name: 'Ilse Brandt', role: 'Mayor of Sant Aldo', sector: 'A2', color: '#c9a36b',
    meet: "So you are the ones the council sent for. Good. Orsk's road block is strangling this town: nothing gets to market and nobody gets paid. Clear it and Sant Aldo will remember who did.",
    after: 'The wagons are rolling again. You have friends in Sant Aldo for as long as you want them.',
    job: { title: 'Open the market road', hold: 'B3', reward: { cash: 1500, income: { sector: 'A2', amount: 250 } }, rewardText: '$1,500 and Sant Aldo pays $250 a day more', epilogue: 'With the market road open, Sant Aldo was the first town in the valley to mend its roofs.' },
  },
  {
    id: 'amara', name: 'Sister Amara', role: 'Runs the Sant Aldo clinic', sector: 'A2', color: '#e8e2d0',
    meet: 'Bring me your wounded. I have beds, clean water and very little patience for men who say it is only a scratch.',
    after: 'Bring me your wounded. I have beds, clean water and very little patience for men who say it is only a scratch.',
    service: 'clinic',
  },
  {
    id: 'tomas', name: 'Old Tomas', role: 'Ferryman at Low Ferry', sector: 'C4', color: '#7fa3b8',
    meet: "They took my girl Nela to the supply depot, to cook and carry for them. She shoots better than any man in this valley and they have her peeling potatoes. Get her out and she will fight for you, I know she will.",
    after: 'She is home. She is also gone again, with a rifle, looking for you. That is my Nela.',
    job: { title: "The ferryman's daughter", hold: 'C2', reward: { recruit: 'nela' }, rewardText: 'Nela Haas offers to join you', epilogue: "Old Tomas got his daughter back, and the valley got the best shot it ever raised." },
  },
  {
    id: 'jorun', name: 'Jorun', role: 'Tenant farmer', sector: 'C3', color: '#a7b56a',
    meet: "I do not want trouble, so I will say this once. Orsk's columns leave the fort at dawn and they march at night if they can. And his sentries cannot see past their own noses after dark. Do with that what you like.",
    after: 'You did not hear it from me.',
  },
  {
    id: 'ash', name: 'Corvin Ash', role: 'Gunsmith in Marrow', sector: 'D2', color: '#b87a5a',
    meet: "I have a back room full of things I was told to build for the General and a great wish to sell them to somebody else. But my brothers are down the Karst Mine at gunpoint. While they are, the back room stays locked. You understand.",
    after: 'My brothers are home. The back room is open. Mind the top shelf, it bites.',
    job: { title: 'The gunsmith\'s brothers', hold: 'B1', reward: { arsenal: 'D2' }, rewardText: "Marrow's gunsmith opens his back room", epilogue: 'Corvin Ash turned his workshop over to making ploughshares, and kept one rifle on the wall to remember why.' },
  },
  {
    id: 'lund', name: 'Petra Lund', role: 'Foreman at Karst Mine', sector: 'B1', color: '#9aa0a8',
    meet: 'The lower galleries are flooded because Orsk sold the pumps. Two thousand buys new ones, and then this mine pays properly, to whoever holds it. I would rather that was you.',
    after: 'Pumps are running. Listen to that. That is the sound of money.',
    job: { title: 'Pumps for the mine', pay: 2000, reward: { income: { sector: 'B1', amount: 600 } }, rewardText: 'Karst Mine pays $600 a day more', epilogue: 'The Karst Mine drained its lower galleries and has not missed a payday since.' },
  },
  {
    id: 'voss', name: 'Hendry Voss', role: 'Foreman at Ostra Mine', sector: 'E3', color: '#b0a37c',
    meet: "Everything we dig goes over the East Bridge and straight into the General's pocket. Take the bridge and the ore goes where I say. I say some of it goes to you.",
    after: 'First honest shipment in two years. Your cut is in the strongbox.',
    job: { title: 'Hold the East Bridge', hold: 'E2', reward: { cash: 2500 }, rewardText: '$2,500 from the Ostra strongbox', epilogue: "Ostra's ore went over the East Bridge to honest buyers, and Hendry Voss finally slept through a night." },
  },
  {
    id: 'dace', name: 'Sergeant Dace', role: 'Deserter at the East Bridge', sector: 'E2', color: '#b8443c',
    meet: "I have not been paid since spring and I am done dying for him. Fifteen hundred and I tell you which gate is not watched, and when the guard changes. Some of the lads will not be at their posts that night. I will see to it.",
    after: 'It is done. A few of them took the money and the road south. Give me a head start before you tell anyone.',
    job: { title: "The deserter's price", pay: 1500, reward: { weakenFort: 4 }, rewardText: 'Four fewer men at Fort Orsk', epilogue: 'Sergeant Dace was never seen in the valley again, which is how he wanted it.' },
  },
];

export const localsAt = (sector: string) => LOCALS.filter((l) => l.sector === sector);

/** What each town's merchant sells. The arsenal is the gunsmith's back room. */
export const SHOPS: Record<string, { keeper: string; stock: string[]; arsenal?: string[] }> = {
  C4: { keeper: "Low Ferry chandler's", stock: ['pistol', 'revolver', 'sawnoff', 'shotgun', 'a9mm', 'a357', 'a12g', 'medkit', 'helmet'] },
  A2: { keeper: 'Sant Aldo market', stock: ['smg', 'spistol', 'carbine', 'a9mm', 'a556', 'a762', 'a12g', 'grenade', 'medkit', 'flak', 'helmet'] },
  D2: { keeper: "Ash's gunsmith", stock: ['carbine', 'rifle', 'a9mm', 'a357', 'a556', 'a762', 'a12g', 'grenade', 'medkit', 'flak'], arsenal: ['arifle', 'brifle', 'lmg', 'sniper', 'plate', 'nvg'] },
};
