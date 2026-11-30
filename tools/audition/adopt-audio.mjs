// Copies the owner's picked takes (tools/audition/picks.json) into public/assets/audio, where the game
// loads them, and removes any rejected take so the game falls back to its stand-in until a redo is picked.
//   node tools/audition/adopt-audio.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const picks = JSON.parse(readFileSync('tools/audition/picks.json', 'utf8'));
const SRC = 'audition/audio';
const DST = 'public/assets/audio';
mkdirSync(DST, { recursive: true });

const put = (from, to, take) => {
  if (!take) {
    rmSync(`${DST}/${to}.mp3`, { force: true });
    return console.log(`- ${to}: rejected, stand-in plays`);
  }
  // a pick made on a later round names its file outright
  const file = typeof take === 'string' ? `${SRC}/${take}.mp3` : `${SRC}/${from}-${take}.mp3`;
  if (!existsSync(file)) throw new Error(`missing take ${file}`);
  // the generator writes its whole job into the file's tags; the game has no use for them
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-map_metadata', '-1', '-c', 'copy', `${DST}/${to}.mp3`]);
  console.log(`+ ${to} <- ${file}`);
};
for (const [id, take] of Object.entries(picks.music)) put(id, `music-${id}`, take);
for (const [id, take] of Object.entries(picks.sfx)) put(id, id, take);

// the mercs' recorded lines, with the list the game reads to know which exist
const LINES = 'audition/lines';
if (existsSync(`${LINES}/script.json`)) {
  const VOICE = 'public/assets/voice';
  mkdirSync(VOICE, { recursive: true });
  const have = JSON.parse(readFileSync(`${LINES}/script.json`, 'utf8')).map((l) => l.key).filter((k) => existsSync(`${LINES}/${k}.mp3`));
  for (const k of have) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${LINES}/${k}.mp3`, '-map_metadata', '-1', '-ac', '1', '-q:a', '5', `${VOICE}/${k}.mp3`]);
  writeFileSync(`${VOICE}/lines.json`, JSON.stringify(have));
  console.log(`${have.length} spoken lines`);
}
