// Round two: new takes for what the owner rejected on 2026-11-29 (tools/audition/picks.json).
// Files are named r2-<id>-<take>.mp3 beside the first round. Idempotent.
//   node tools/audition/gen-audio-r2.mjs
import { existsSync, writeFileSync, unlinkSync } from 'node:fs';
import { api, publish, run, take } from './gen-audio.mjs';

const OUT = 'audition/audio';
const NO = 'Isolated sound effect, close to the microphone, loud and at full volume, no music, no voices.';
const NEG = 'music, melody, voices, speech, quiet, muffled';

// "Let it build on top of the unseen music ... too bright ... more grim ... mercs fighting against an
// overwhelming force." Same key and tempo as the tense cue (E minor, 96 bpm) and the same core
// instruments, so one can follow the other, with the weight added on top.
const BATTLE =
  'grim combat underscore that grows out of a suspense cue: the same low pulsing bass and muted guitar ticks like a clock, now joined by heavy slow war drums, ' +
  'dark low brass swells, bowed double basses grinding, distant metallic hits, minor key, bleak and desperate, a few fighters holding out against an overwhelming force, ' +
  'no bright melody, no heroics, dark cinematic war score, instrumental';

export const R2 = {
  music: [
    { id: 'battle', label: 'Tactical: contact (battle), round 2', duration: 90, bpm: 96, key: 'E minor', prompt: BATTLE, seeds: [5310, 5311] },
  ],
  voices: [
    { id: 'okafor', label: 'Okafor, medic, round 2', text: 'Try to come back in the number of pieces you left in. ... Contact. Try not to need me. ... Beyond my help now.',
      takes: [
        'A Nigerian man of thirty-eight with a deep, slow, resonant bass-baritone voice and a clear Igbo Nigerian accent. A senior surgeon: measured, grave, quietly authoritative, never theatrical.',
        'A Nigerian man in his late thirties with a soft-spoken, slightly husky mid-range voice and a Nigerian English accent. Tired, dry and understated, a doctor at the end of a long shift who still cares.',
      ], seeds: [6421, 6422] },
  ],
  sfx: [
    { id: 'shot-pistol', label: 'Pistol, round 2', seconds: 1, kind: 'shot', prompt: 'One 9mm handgun shot recorded close at an outdoor firing range: a hard sharp pop with a snappy attack and a very short dry tail.' },
    { id: 'shot-smg', label: 'SMG, round 2', seconds: 1, kind: 'shot', prompt: 'One shot from a small 9mm machine pistol recorded close outdoors: a tight high-pitched crack, snappy attack, light mechanical clack, almost no tail.' },
    { id: 'explosion', label: 'Grenade, round 2', seconds: 4, kind: 'shot', prompt: 'A fragmentation grenade detonating twenty metres away on open ground: one sharp cracking blast with a heavy chest-thumping low boom, then dirt and small stones pattering down.' },
    { id: 'distant', label: 'Distant gunfire, round 2 (quieter)', seconds: 4, kind: 'far', prompt: 'Two rifle shots heard from two kilometres away across a valley: soft dull thumps, heavily muffled by distance, with a long faint echo.' },
    { id: 'climb', label: 'Climb to roof, round 2', seconds: 2, kind: 'sfx', prompt: 'Boots going quickly up three rungs of a wooden ladder, creaking wood and scuffing soles, then both boots landing on a flat roof.' },
    { id: 'interrupt', label: 'Interrupt, round 2: weapon snap', seconds: 1, kind: 'sfx', prompt: 'A rifle safety catch flicked off and the weapon shouldered fast: two crisp metallic clicks and a short rattle of a sling.' },
    { id: 'interrupt-sting', label: 'Interrupt, round 2: drum sting', seconds: 2, kind: 'sfx', negative: 'voices, speech, quiet, muffled', prompt: 'A short tense percussion sting: one deep low drum hit together with a sharp rimshot crack, then silence. Dry, punchy, half a second long. No voices.' },
  ],
};

if (process.argv[1].endsWith('gen-audio-r2.mjs')) {
  const status = await api('/api/status');
  if (status.running || status.queued) throw new Error('Audio Studio is busy with another job; not queueing behind it.');

  for (const [i, s] of R2.sfx.entries()) {
    await take(`r2-${s.id}`, 2, s.kind, { mode: 'sfx', prompt: s.negative ? s.prompt : `${s.prompt} ${NO}`, negative: s.negative ?? NEG, seconds: s.seconds, steps: 60, guidance: 6, batch: 2, seed: 4500 + i });
  }
  for (const m of R2.music) {
    for (const [k, seed] of m.seeds.entries()) {
      const out = `${OUT}/r2-${m.id}-${k + 1}.mp3`;
      if (existsSync(out)) continue;
      const job = await run({ mode: 'music', prompt: m.prompt, lyrics: '[Instrumental]', duration: m.duration, bpm: m.bpm, key: m.key, timesig: '4', batch: 1, seed });
      if (job.status !== 'done') { console.log(`FAILED ${m.id} ${k + 1}`); continue; }
      const raw = `${out}.raw.flac`;
      writeFileSync(raw, Buffer.from(await (await fetch(`http://127.0.0.1:7890/files/${job.id}/${job.audios[0]}`)).arrayBuffer()));
      console.log(`r2-${m.id}-${k + 1}: ${publish(raw, out, 'music').note}`);
      unlinkSync(raw);
    }
  }
  for (const v of R2.voices) {
    for (const [k, instruct] of v.takes.entries()) {
      const out = `${OUT}/r2-voice-${v.id}-${k + 1}.mp3`;
      if (existsSync(out)) continue;
      const job = await run({ mode: 'voice', model: 'qwen-design', text: v.text, language: 'English', instruct, seed: v.seeds[k] });
      if (job.status !== 'done') { console.log(`FAILED voice ${v.id} ${k + 1}`); continue; }
      const raw = `${out}.raw.wav`;
      writeFileSync(raw, Buffer.from(await (await fetch(`http://127.0.0.1:7890/files/${job.id}/${job.audios[0]}`)).arrayBuffer()));
      console.log(`r2-voice-${v.id}-${k + 1}: ${publish(raw, out, 'voice').note}`);
      unlinkSync(raw);
    }
  }
  await api('/api/backend/free', {}).catch(() => {});
  console.log('done');
}
