// Every merc's battle lines, spoken in the voice the owner picked, through the local Audio Studio.
// Each merc's chosen audition clip (picks.json) is cloned, so one merc sounds the same throughout.
// Friend and rival lines are recorded once for each name that can fill them; lines about anyone at all
// are recorded without the name. Idempotent; check-lines.py then listens to every take.
//   node tools/audition/gen-lines.mjs [--only vega] [--redo audition/lines/redo.json]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { MERCS } from '../../src/data/mercs.ts';
import { VOICES } from './gen-audio.mjs';
import { api, publish, run } from './gen-audio.mjs';

const OUT = 'audition/lines';
const picks = JSON.parse(readFileSync('tools/audition/picks.json', 'utf8'));
const arg = (n) => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : '');

/** How a line about nobody in particular is spoken; the written line still carries the name. */
const NAMELESS = {
  'vega-allyDown-0': 'Man down. Keep your spacing.',
  'brick-allyDown-0': 'One of us is down! Tighten up!',
  'okafor-allyDown-0': 'They are gone. I could not reach them.',
  'okafor-aid-1': 'This will sting.',
  'wren-allyDown-0': "We've lost one! We need to move!",
  'sable-allyDown-0': 'Man down. Do not waste it.',
  'rook-allyDown-0': "One of us is dead! This is all going wrong!",
  'mags-allyDown-0': 'One down. Keep working.',
  'pike-allyDown-0': 'One of ours is gone. Seen it before. Keep on.',
  'nela-allyDown-0': 'One of us has fallen. I will remember the name.',
};
const spoken = (t) => t.replace(/\b[A-Z]{3,}\b/g, (w) => w.toLowerCase()).replace('BOOM', 'Boom');

/** Every line to record: its key is what the game asks for. */
export function script() {
  const out = [];
  for (const m of MERCS) {
    if (!picks.voices[m.id]) continue;
    const friends = m.spec.likes ?? [];
    const rivals = m.spec.dislikes ?? [];
    for (const [kind, lines] of Object.entries(m.lines)) {
      lines.forEach((text, i) => {
        const key = `${m.id}-${kind}-${i}`;
        if (!text.includes('{n}')) return out.push({ key, merc: m.id, text: spoken(text) });
        if (NAMELESS[key]) return out.push({ key, merc: m.id, text: NAMELESS[key] });
        for (const n of kind === 'rivalDown' ? rivals : friends) out.push({ key: `${key}-${n.toLowerCase()}`, merc: m.id, text: spoken(text.replaceAll('{n}', n)) });
      });
    }
  }
  return out;
}

if (process.argv[1].endsWith('gen-lines.mjs')) {
  mkdirSync(OUT, { recursive: true });
  const all = script();
  writeFileSync(`${OUT}/script.json`, JSON.stringify(all, null, 1));
  console.log(`${all.length} lines`);
  if (process.argv.includes('--list')) process.exit(0);
  const status = await api('/api/status');
  if (status.running || status.queued) throw new Error('Audio Studio is busy with another job; not queueing behind it.');
  const redo = arg('redo') ? JSON.parse(readFileSync(arg('redo'), 'utf8')) : null;
  const round = Number(arg('round') || 0);
  let n = 0;
  for (const [i, l] of all.entries()) {
    if (arg('only') && l.merc !== arg('only')) continue;
    if (redo && !redo.includes(l.key)) continue;
    const out = `${OUT}/${l.key}.mp3`;
    if (!redo && existsSync(out)) continue;
    const v = picks.voices[l.merc];
    const clip = `audition/audio/${v.file ?? `voice-${l.merc}-${v.take}`}.mp3`;
    const job = await run({
      mode: 'voice', model: 'qwen-clone', language: 'English', text: l.text, seed: 7000 + i + round * 1000,
      refText: VOICES.find((x) => x.id === l.merc).text.replace(/ \.\.\. /g, ' '),
      ref: `data:audio/mpeg;base64,${readFileSync(clip).toString('base64')}`,
    });
    if (job.status !== 'done') {
      console.log(`FAILED ${l.key}: ${job.error ?? job.status}`);
      continue;
    }
    const raw = `${out}.raw.wav`;
    const cut = `${out}.cut.wav`;
    writeFileSync(raw, Buffer.from(await (await fetch(`http://127.0.0.1:7890/files/${job.id}/${job.audios[0]}`)).arrayBuffer()));
    // trim the silence at both ends before levelling
    const trim = 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,apad=pad_dur=0.08';
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-af', trim, cut]);
    const r = publish(cut, out, 'voice');
    unlinkSync(raw);
    unlinkSync(cut);
    if (!r.ok) console.log(`${l.key}: ${r.note}`);
    if (++n % 25 === 0) console.log(`${n} recorded, at ${l.key}`);
  }
  console.log(`done: ${n} recorded`);
}
