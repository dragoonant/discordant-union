// Lays the game's own 5 by 4 grid and sector names over a rendered map take, to prove the fit.
//   node tools/audition/map-proof.mjs audition/map/map-7600-1.jpg [out.jpg]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const src = process.argv[2];
const out = process.argv[3] ?? 'audition/map/map-with-game-grid.jpg';
const S = 320; // a 1600 by 1280 take is 320 px a sector
const world = readFileSync('src/campaign/world.ts', 'utf8');
const cells = [...world.matchAll(/\['(forest|mine|checkpoint|fort|town|farm|depot|camp)', '([^']+)'/g)].map((m, i) => ({ name: m[2], x: i % 5, y: Math.floor(i / 5) }));

const font = "fontfile='C\\:/Windows/Fonts/consolab.ttf'";
const filters = [`drawgrid=w=${S}:h=${S}:t=2:c=0xf4e9a6@0.6`];
for (const c of cells) {
  const label = `${'ABCDE'[c.x]}${c.y + 1} ${c.name}`;
  filters.push(`drawtext=${font}:text='${label}':x=${c.x * S + 12}:y=${c.y * S + 12}:fontsize=17:fontcolor=0xf4e9a6:box=1:boxcolor=0x0c0f0d@0.75:boxborderw=6`);
}
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-vf', filters.join(','), '-q:v', '3', out]);
console.log(`${out} written from ${src}`);
