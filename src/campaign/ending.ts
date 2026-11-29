import { MERCS } from '../data/mercs';
import type { Campaign } from './campaign';
import { LOCALS } from './locals';
import { WORLD } from './world';

export const BRIEFING = [
  'The Halden Valley used to feed itself and sell the rest. Then General Orsk came down from the border with two hundred men, took the mines, took the depot, and built a fort on the Gate Road to keep it all.',
  'The valley council has scraped together fifteen thousand dollars and one sentence of instructions: get him out.',
  'You have a landing ground in the south-west corner, a list of people who fight for money, and no friends yet. The towns will pay their way once they are free. The mines pay better. Orsk will want all of it back.',
];

/** The closing pages: what the valley and everyone in it came to, given how the campaign actually went. */
export function epilogue(c: Campaign): { title: string; paragraphs: string[] } {
  const held = WORLD.filter((s) => c.sectors[s.id].owner === 'player' && s.income > 0).length;
  const total = WORLD.filter((s) => s.income > 0).length;
  const out: string[] = [];
  out.push(`Fort Orsk fell on day ${c.day}, after ${c.battles} battles. The General did not leave it. His men, the ones still breathing, went back over the border on foot, and nobody followed them.`);
  out.push(
    held === total
      ? 'Every town and mine in the valley was free before the fort came down, and the council sat in Sant Aldo the next morning with a full table.'
      : `${held} of the valley's ${total} towns and mines were free when the fort came down. The rest opened their gates within the week, once word arrived that there was nobody left to be afraid of.`,
  );
  for (const l of LOCALS) if (l.job && c.locals[l.id] === 'done') out.push(l.job.epilogue);
  for (const u of c.squad) {
    const m = MERCS.find((x) => x.name === u.name);
    if (m) out.push(m.epilogue);
  }
  if (c.fallen.length) out.push(`The council put a stone at the Landing. It has ${c.fallen.length === 1 ? 'one name' : c.fallen.length + ' names'} on it: ${c.fallen.join(', ')}.`);
  else out.push('Nobody who took the contract was buried in the valley. The council still cannot quite believe it.');
  return { title: 'The valley is free', paragraphs: out };
}
