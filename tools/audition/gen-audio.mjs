// First-pass sound, music and voices through the local Audio Studio (port 7890), one job at a time.
// Idempotent: a take that is already on disk is skipped. Every take is levelled before anyone listens
// (knowledge base, "Audio"): music and voice to -16 LUFS, effects by peak, near-silent takes flagged.
//   node tools/audition/gen-audio.mjs [--only music|sfx|voice|<id>]
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs';

const AUDIO = 'http://127.0.0.1:7890';
const OUT = 'audition/audio';
const only = (() => {
  const i = process.argv.indexOf('--only');
  return i < 0 ? '' : process.argv[i + 1];
})();

const NO = 'Isolated sound effect, close to the microphone, loud and at full volume, no music, no voices.';
const NEG = 'music, melody, voices, speech, quiet, muffled';

export const MUSIC = [
  { id: 'title', label: 'Title theme', duration: 75, bpm: 92, key: 'D minor', prompt: 'main theme for a mercenary adventure, twangy baritone electric guitar melody over fingerpicked nylon guitar, upright bass, brushed drums, low strings swelling in the second half, dry wit and quiet menace, warm analog recording, cinematic, instrumental' },
  { id: 'map', label: 'Map screen (calm)', duration: 90, bpm: 84, key: 'A minor', prompt: 'calm planning music, sparse fingerpicked nylon guitar, soft upright bass, distant accordion, light hand percussion, a mountain valley at dawn, patient and a little wary, warm analog recording, instrumental' },
  { id: 'tense', label: 'Tactical: unseen (tense)', duration: 75, bpm: 96, key: 'E minor', prompt: 'suspense underscore, low pulsing bass, muted guitar ticks like a clock, soft shaker and rim clicks, held string harmonics, restrained and watchful, espionage thriller score, instrumental' },
  { id: 'battle', label: 'Tactical: contact (battle)', duration: 90, bpm: 126, key: 'E minor', prompt: 'combat music for a squad tactics game, driving snare and floor toms, staccato low strings ostinato, gritty electric bass, short brass stabs, urgent but controlled, 1990s action thriller score, instrumental' },
  { id: 'victory', label: 'Sector taken', duration: 30, bpm: 100, key: 'D major', prompt: 'short victory cue, warm brass and strummed acoustic guitar, snare roll into a relieved rising theme, hopeful and earned, cinematic, instrumental' },
  { id: 'defeat', label: 'Squad lost', duration: 30, bpm: 60, key: 'D minor', prompt: 'short defeat cue, solo cello over sparse muted piano, slow and mournful, a long last note, cinematic, instrumental' },
];

export const SFX = [
  { id: 'shot-pistol', label: 'Pistol', seconds: 2, shot: true, prompt: 'A single 9mm pistol gunshot outdoors, sharp crack with a short slapback echo.' },
  { id: 'shot-smg', label: 'SMG', seconds: 1, shot: true, prompt: 'A single shot from a 9mm submachine gun outdoors, one short dry snapping crack with bolt clatter.' },
  { id: 'shot-carbine', label: 'Carbine', seconds: 2, shot: true, prompt: 'A single 5.56mm assault rifle gunshot outdoors, hard supersonic crack with a short valley echo.' },
  { id: 'shot-rifle', label: 'Rifle', seconds: 3, shot: true, prompt: 'A single heavy bolt-action hunting rifle gunshot in a mountain valley, deep boom and a long rolling echo.' },
  { id: 'shot-shotgun', label: 'Shotgun', seconds: 3, shot: true, prompt: 'A single 12-gauge pump shotgun blast outdoors, a huge booming thump, then the pump action racking.' },
  { id: 'shot-lmg', label: 'Machine gun', seconds: 2, shot: true, prompt: 'A single shot from a belt-fed light machine gun outdoors, one heavy pounding crack with belt and bolt clatter.' },
  { id: 'explosion', label: 'Grenade', seconds: 4, shot: true, prompt: 'A hand grenade exploding outdoors on dirt, a violent bang with a deep thump, then soil and gravel raining down.' },
  { id: 'distant', label: 'Distant gunfire', seconds: 4, prompt: 'Rifle shots heard from far away across a valley, dull pops with long echoes.' },
  { id: 'reload', label: 'Reload', seconds: 2, prompt: 'A rifle magazine being ejected and a fresh one slapped in, then the bolt released, metallic clicks and a clack.' },
  { id: 'hit', label: 'Bullet hits body', seconds: 1, prompt: 'A bullet striking a body through thick clothing, a wet dull thud and a short grunt of air.' },
  { id: 'ricochet', label: 'Bullet hits stone', seconds: 2, prompt: 'A bullet striking a stone wall and ricocheting away with a whine, chips of stone falling.' },
  { id: 'wood', label: 'Cover destroyed', seconds: 2, prompt: 'A wooden crate smashed apart by gunfire, planks splintering and clattering to the ground.' },
  { id: 'steps', label: 'Footsteps', seconds: 3, prompt: 'Heavy boots running four steps on dry dirt and gravel, with the rustle of equipment webbing.' },
  { id: 'climb', label: 'Climb to roof', seconds: 3, prompt: 'A person in boots climbing a wooden ladder quickly and hauling themselves onto a gravel roof, effort and scrape.' },
  { id: 'bandage', label: 'First aid', seconds: 3, prompt: 'A field dressing being torn open and a cloth bandage wrapped and pulled tight, paper tearing and fabric rustling.' },
  { id: 'loot', label: 'Pick up gear', seconds: 2, prompt: 'Rummaging through a canvas rucksack and lifting out a metal object, buckles and cloth.' },
  { id: 'interrupt', label: 'Interrupt', seconds: 2, prompt: 'A sudden sharp intake of breath and a rifle being snapped up to the shoulder, sling and metal rattle.' },
  { id: 'ambience-day', label: 'Valley, day', seconds: 20, bed: true, prompt: 'Quiet mountain valley ambience at midday, light wind in pine trees, a few distant birds, far-off cowbell.' },
  { id: 'ambience-night', label: 'Valley, night', seconds: 20, bed: true, prompt: 'Quiet mountain valley ambience at night, crickets, a soft breeze, one distant owl.' },
];

export const VOICES = [
  { id: 'vega', label: 'Vega, marksman', instruct: 'A woman in her mid-thirties with a low, cool, unhurried voice and a light Chilean Spanish accent. Dry and precise, almost bored, speaking quietly over a radio headset.', text: 'Find me a quiet spot with a view. ... Movement. I have him. ... One less.' },
  { id: 'brick', label: 'Brick, breacher', instruct: 'A very large Norwegian man in his forties with a deep, gravelly, cheerful voice and a Norwegian accent. Loud, warm and good-humoured, enjoying himself.', text: "Point me at a door. ... There's one. Can I break him? ... Door's open." },
  { id: 'okafor', label: 'Okafor, medic', instruct: 'A Nigerian surgeon in his late thirties with a warm educated baritone and a Nigerian English accent. Calm bedside manner, gently wry.', text: 'Try to come back in the number of pieces you left in. ... Contact. Try not to need me. ... Beyond my help now.' },
  { id: 'wren', label: 'Wren, scout', instruct: 'A Welsh woman in her mid-twenties with a quick, bright, slightly breathless voice and a Welsh accent. Cheeky and restless, half whispering.', text: "I'll go have a look, shall I? ... Got eyes on one! ... Tag. You're out." },
  { id: 'sable', label: 'Sable, officer', instruct: 'A Latvian career officer of forty-five with a cold, clipped, exact voice and a Russian accent. Disdainful and completely certain of himself.', text: 'Do as I do and most of you will survive. ... Target. Amateurs, by the look. ... Textbook.' },
  { id: 'rook', label: 'Rook, grenadier', instruct: 'A South African man of twenty-nine with an energetic tenor voice and a South African accent. Gleeful and a little manic, grinning as he talks.', text: 'Tell me I can blow something up. ... Ooh, a volunteer! ... Boom. Well. Bang. Same thing.' },
  { id: 'mags', label: 'Mags, rifleman', instruct: 'A Portuguese woman of thirty-six with a flat, steady alto voice and a Portuguese accent. Unimpressed and matter-of-fact, never in a hurry.', text: "Same as any other shift. ... One there. No hurry. ... That's him done." },
  { id: 'pike', label: 'Pike, old soldier', instruct: 'An Irish man of sixty-one with a worn, raspy, quiet voice and a Cork accent. Tired, kind and perfectly steady.', text: 'One more, then. For the pension. ... There he is, the poor eejit. ... Sorry, son.' },
  { id: 'nela', label: 'Nela, hunter', instruct: 'A young woman of twenty-three with a soft, clear, serious voice and a faint Central European accent. Quiet and intent, a hunter who does not waste words.', text: "This is my valley. Follow me. ... There. By the light. ... For the depot." },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const api = async (path, body) => {
  const r = await fetch(AUDIO + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
  return r.json();
};

/** Peak of a file in dBFS, at its own channel count. */
export function peakDb(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /max_volume: (-?[\d.]+) dB/.exec(r.stderr);
  return m ? Number(m[1]) : -99;
}

/** Levels one raw take into an mp3 and returns a note about it. */
export function publish(raw, out, kind) {
  const peak = peakDb(raw);
  if (peak < (kind === 'bed' ? -50 : -25)) return { ok: false, note: `near silent (peak ${peak} dBFS): re-roll` };
  let af;
  if (kind === 'shot') af = `silenceremove=start_periods=1:start_threshold=-40dB,volume=${(-1.5 - peak).toFixed(1)}dB`;
  else if (kind === 'sfx') af = `silenceremove=start_periods=1:start_threshold=-45dB,volume=${(-4 - peak).toFixed(1)}dB`;
  else if (kind === 'far') af = `silenceremove=start_periods=1:start_threshold=-45dB,volume=${(-16 - peak).toFixed(1)}dB`;
  else if (kind === 'bed') af = 'loudnorm=I=-24:TP=-2:LRA=11';
  else af = 'loudnorm=I=-16:TP=-1.5:LRA=11';
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-af', af, '-ar', '44100', '-q:a', '3', out]);
  return { ok: true, note: `raw peak ${peak} dBFS` };
}

export async function run(body) {
  const { id } = await api('/api/jobs', body);
  for (;;) {
    await sleep(1500);
    const job = await api(`/api/jobs/${id}`);
    if (['done', 'failed', 'cancelled'].includes(job.status)) return job;
  }
}

export async function take(id, takes, kind, body) {
  const names = Array.from({ length: takes }, (_, k) => `${OUT}/${id}-${k + 1}.mp3`);
  if (names.every(existsSync)) return;
  const t0 = Date.now();
  const job = await run(body);
  if (job.status !== 'done') return console.log(`FAILED ${id}: ${job.error ?? job.status}`);
  const notes = [];
  for (const [k, file] of job.audios.entries()) {
    const raw = `${OUT}/${id}-${k + 1}.raw.${file.split('.').pop()}`;
    writeFileSync(raw, Buffer.from(await (await fetch(`${AUDIO}/files/${job.id}/${file}`)).arrayBuffer()));
    notes.push(publish(raw, names[k], kind).note);
    unlinkSync(raw);
  }
  console.log(`${id}: ${job.audios.length} takes in ${((Date.now() - t0) / 1000).toFixed(0)} s (${notes.join('; ')})`);
}

if (process.argv[1].endsWith('gen-audio.mjs')) {
  mkdirSync(OUT, { recursive: true });
  const status = await api('/api/status');
  if (status.running || status.queued) throw new Error('Audio Studio is busy with another job; not queueing behind it.');
  const want = (group, id) => !only || only === group || only === id;

  for (const [i, s] of SFX.entries()) {
    if (!want('sfx', s.id)) continue;
    await take(s.id, 2, s.shot ? 'shot' : s.bed ? 'bed' : 'sfx', { mode: 'sfx', prompt: `${s.prompt} ${s.bed ? 'Field recording, no music, no voices.' : NO}`, negative: NEG, seconds: s.seconds, steps: 50, guidance: 5, batch: 2, seed: 4100 + i });
  }
  for (const [i, m] of MUSIC.entries()) {
    if (!want('music', m.id)) continue;
    await take(m.id, 1, 'music', { mode: 'music', prompt: m.prompt, lyrics: '[Instrumental]', duration: m.duration, bpm: m.bpm, key: m.key, timesig: '4', batch: 1, seed: 5200 + i });
  }
  for (const [i, v] of VOICES.entries()) {
    if (!want('voice', v.id)) continue;
    for (const k of [1, 2]) {
      const out = `${OUT}/voice-${v.id}-${k}.mp3`;
      if (existsSync(out)) continue;
      const t0 = Date.now();
      const job = await run({ mode: 'voice', model: 'qwen-design', text: v.text, language: 'English', instruct: v.instruct, seed: 6300 + i * 10 + k });
      if (job.status !== 'done') {
        console.log(`FAILED voice ${v.id} ${k}: ${job.error ?? job.status}`);
        continue;
      }
      const raw = `${OUT}/voice-${v.id}-${k}.raw.wav`;
      writeFileSync(raw, Buffer.from(await (await fetch(`${AUDIO}/files/${job.id}/${job.audios[0]}`)).arrayBuffer()));
      const { note } = publish(raw, out, 'voice');
      unlinkSync(raw);
      console.log(`voice ${v.id} ${k}: ${((Date.now() - t0) / 1000).toFixed(0)} s (${note})`);
    }
  }
  console.log('done');
}
