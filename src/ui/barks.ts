export type Bark = 'spot' | 'kill' | 'hurt' | 'interrupt' | 'miss' | 'empty';

/** A first taste of the mercs having opinions. Step 2 gives them a lot more to say. */
const LINES: Record<string, Record<Bark, string[]>> = {
  Vega: {
    spot: ['Movement. I have him.', "Contact. Don't rush me."],
    kill: ['One less.', 'He should have stayed inside.'],
    hurt: ["I'm hit. Still shooting.", 'That was careless of me.'],
    interrupt: ['Too slow.', 'I saw that.'],
    miss: ['Wind. Obviously.'],
    empty: ['Dry. Reloading.'],
  },
  Brick: {
    spot: ["There's one. Can I break him?", 'Company.'],
    kill: ["Door's open.", 'Stay down, friend.'],
    hurt: ['Ow. Rude.', 'That all you got?'],
    interrupt: ['Surprise.', 'Me first.'],
    miss: ['I loosened him up.'],
    empty: ['Click. Hate that sound.'],
  },
  Okafor: {
    spot: ['Contact. Try not to need me.', 'I see one. Heads down.'],
    kill: ['Beyond my help now.', 'I did warn him. Mentally.'],
    hurt: ['Physician, heal thyself.', "I'm bleeding on my own kit."],
    interrupt: ['Hold still, please.', 'Steady hands.'],
    miss: ['A warning shot. Deliberate.'],
    empty: ['Empty. One moment.'],
  },
  Wren: {
    spot: ['Got eyes on one!', 'Psst. Over there.'],
    kill: ["Tag. You're out.", "Didn't even hear me."],
    hurt: ["Ah! Okay. Okay, I'm fine.", 'Fast, not bulletproof.'],
    interrupt: ['Ha! Saw you first.', 'Nope.'],
    miss: ['He ducked. He definitely ducked.'],
    empty: ['Out! Out out out.'],
  },
};

export function bark(name: string, kind: Bark): string | null {
  const list = LINES[name]?.[kind];
  return list ? list[Math.floor(Math.random() * list.length)] : null;
}
