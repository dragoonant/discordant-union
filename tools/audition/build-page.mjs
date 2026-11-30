// Writes audition/index.html from what is on disk: ten art directions and the first-pass audio.
//   node tools/audition/build-page.mjs
import { existsSync, writeFileSync } from 'node:fs';
import { STYLES, SUBJECTS } from './styles.mjs';
import { MUSIC, SFX, VOICES } from './gen-audio.mjs';

const has = (p) => existsSync(`audition/${p}`);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const shot = (style, subject, k) => {
  const src = `img/${style.id}-${subject.id}-${k}.jpg`;
  if (!has(src)) return '';
  const cap = `${style.name}: ${subject.label}, take ${k}`;
  return `<button class="shot ${subject.kind}" data-src="${src}" data-cap="${esc(cap)}"><img loading="lazy" src="${src}" alt="${esc(cap)}"></button>`;
};

const styleBlock = (style, i) => `
<section class="style" id="${style.id}">
  <header><span class="num">${String(i + 1).padStart(2, '0')}</span><div><h2>${esc(style.name)}</h2><p>${esc(style.pitch)}</p></div></header>
  <div class="row portraits">${SUBJECTS.filter((s) => s.kind === 'portrait').map((s) => [1, 2].map((k) => shot(style, s, k)).join('')).join('')}</div>
  ${SUBJECTS.filter((s) => s.kind !== 'portrait').map((s) => `<h3>${esc(s.label)}</h3><div class="row wide">${[1, 2].map((k) => shot(style, s, k)).join('')}</div>`).join('\n  ')}
</section>`;

const player = (file, label) => (has(file) ? `<div class="clip"><span>${esc(label)}</span><audio controls preload="none" src="${file}"></audio></div>` : '');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Discordant Union: look and sound audition</title>
<style>
  :root { --bg: #14160f; --panel: #1d2117; --line: #3a4230; --ink: #e9e6d6; --dim: #a3a68f; --accent: #e2b34a; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.5 Georgia, 'Times New Roman', serif; }
  main { max-width: 1280px; margin: 0 auto; padding: 24px 16px 80px; }
  h1 { font-size: 30px; margin: 0 0 4px; letter-spacing: 0.02em; }
  .lede { color: var(--dim); max-width: 70ch; margin: 0 0 16px; }
  nav { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 28px; position: sticky; top: 0; background: var(--bg); padding: 10px 0; z-index: 2; border-bottom: 1px solid var(--line); }
  nav a { color: var(--ink); text-decoration: none; border: 1px solid var(--line); border-radius: 3px; padding: 3px 9px; font: 13px/1.5 ui-monospace, Consolas, monospace; }
  nav a:hover { border-color: var(--accent); color: var(--accent); }
  .style { border-top: 1px solid var(--line); padding: 26px 0 10px; scroll-margin-top: 60px; }
  .style header { display: flex; gap: 14px; align-items: baseline; margin-bottom: 12px; }
  .num { font: 700 34px/1 ui-monospace, Consolas, monospace; color: var(--accent); }
  h2 { margin: 0; font-size: 24px; }
  h2 + p { margin: 2px 0 0; color: var(--dim); }
  h3 { font: 12px/1 ui-monospace, Consolas, monospace; text-transform: uppercase; letter-spacing: 0.12em; color: var(--dim); margin: 16px 0 8px; }
  .row { display: grid; gap: 8px; }
  .portraits { grid-template-columns: repeat(4, 1fr); }
  .wide { grid-template-columns: repeat(2, 1fr); }
  .shot { padding: 0; border: 1px solid var(--line); background: #000; cursor: zoom-in; display: block; }
  .shot:hover { border-color: var(--accent); }
  .shot img { display: block; width: 100%; height: auto; }
  .sound { border-top: 1px solid var(--line); padding-top: 26px; scroll-margin-top: 60px; }
  .clips { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 10px; }
  .clip { background: var(--panel); border: 1px solid var(--line); padding: 8px 10px; }
  .clip span { display: block; font: 13px/1.4 ui-monospace, Consolas, monospace; margin-bottom: 6px; }
  .clip audio { width: 100%; height: 34px; }
  .note { color: var(--dim); font-size: 14px; max-width: 75ch; }
  #box { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.92); display: none; flex-direction: column; align-items: center; justify-content: center; z-index: 10; cursor: zoom-out; padding: 12px; }
  #box.on { display: flex; }
  #box img { max-width: 100%; max-height: calc(100% - 40px); }
  #box p { margin: 8px 0 0; font: 13px/1.4 ui-monospace, Consolas, monospace; color: var(--dim); }
  @media (max-width: 720px) { .portraits { grid-template-columns: repeat(2, 1fr); } .wide { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<main>
  <h1>Discordant Union: look and sound audition</h1>
  <p class="lede">Ten art directions, each shown as two mercs (Vega and Brick, two takes each), the tactical screen and the map screen. All rendered on this PC with FLUX.2 klein. Click any picture to enlarge it; arrow keys step through. Pick a number, or mix: one direction for characters and another for the boards is fine.</p>
  <nav>${STYLES.map((s, i) => `<a href="#${s.id}">${String(i + 1).padStart(2, '0')} ${esc(s.name)}</a>`).join('')}<a href="#sound">Sound</a></nav>
  ${STYLES.map(styleBlock).join('\n')}
  <section class="sound" id="sound">
    <header class="style"><h2>Sound, music and voices: first pass</h2></header>
    <p class="note">Made with the local Audio Studio and levelled, but not yet judged by ear by anyone. Effects have two takes each; each merc has two candidate voices reading three of their own lines.</p>
    <h3>Music (ACE-Step)</h3>
    <div class="clips">${MUSIC.map((m) => player(`audio/${m.id}-1.mp3`, m.label)).join('')}</div>
    <h3>Voices (Qwen voice design)</h3>
    <div class="clips">${VOICES.map((v) => [1, 2].map((k) => player(`audio/voice-${v.id}-${k}.mp3`, `${v.label}: voice ${k === 1 ? 'A' : 'B'}`)).join('')).join('')}</div>
    <h3>Effects (Stable Audio Open)</h3>
    <div class="clips">${SFX.map((s) => [1, 2].map((k) => player(`audio/${s.id}-${k}.mp3`, `${s.label}: take ${k}`)).join('')).join('')}</div>
  </section>
</main>
<div id="box"><img alt=""><p></p></div>
<script>
  const shots = [...document.querySelectorAll('.shot')];
  const box = document.getElementById('box');
  let at = -1;
  const show = (i) => {
    at = (i + shots.length) % shots.length;
    box.querySelector('img').src = shots[at].dataset.src;
    box.querySelector('p').textContent = shots[at].dataset.cap;
    box.classList.add('on');
  };
  shots.forEach((b, i) => b.addEventListener('click', () => show(i)));
  box.addEventListener('click', () => box.classList.remove('on'));
  addEventListener('keydown', (e) => {
    if (!box.classList.contains('on')) return;
    if (e.key === 'Escape') box.classList.remove('on');
    if (e.key === 'ArrowRight') show(at + 1);
    if (e.key === 'ArrowLeft') show(at - 1);
  });
  addEventListener('play', (e) => document.querySelectorAll('audio').forEach((a) => a !== e.target && a.pause()), true);
</script>
</body>
</html>
`;
writeFileSync('audition/index.html', html);
console.log('audition/index.html written');
