// Writes audition/sounds.html: every sound, music cue and voice take with a verdict control, and a
// button that copies the verdicts as text. Written as a page fragment so it can be published as is.
//   node tools/audition/build-sounds.mjs
import { existsSync, writeFileSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { MUSIC, SFX } from './gen-audio.mjs';
import { R2 } from './gen-audio-r2.mjs';

const picks = JSON.parse(readFileSync('tools/audition/picks.json', 'utf8'));

const has = (f) => existsSync(`audition/audio/${f}`);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** One row: a name, what was asked for, one player per take, and a verdict. */
function row(key, name, detail, takes, choices) {
  const players = takes
    .filter((t) => has(t.file))
    .map((t) => `<div class="take"><span class="tag">${t.tag}</span><audio id="a-${key}-${t.tag}" controls preload="none" src="audio/${t.file}"></audio></div>`)
    .join('');
  if (!players) return '';
  const radios = choices
    .map((c) => `<label><input type="radio" id="v-${key}-${c.toLowerCase().replace(/\W+/g, '')}" name="v-${key}" value="${c}"><span>${c}</span></label>`)
    .join('');
  return `<article class="row" data-key="${key}" data-name="${esc(name)}">
    <div class="what"><h3>${esc(name)}</h3><p>${detail}</p></div>
    <div class="takes">${players}</div>
    <div class="verdict"><div class="seg" role="radiogroup" aria-label="Verdict for ${esc(name)}">${radios}</div>
      <input type="text" id="n-${key}" class="note" placeholder="Note (optional)" aria-label="Note for ${esc(name)}"></div>
  </article>`;
}

const pair = (stem) => [{ tag: 'A', file: `${stem}-1.mp3` }, { tag: 'B', file: `${stem}-2.mp3` }];
const ABN = ['A', 'B', 'Neither'];

const music = R2.music.map((m) => row(`r2-music-${m.id}`, m.label, `${m.duration} s, ${m.bpm} bpm, ${m.key}: the same key and tempo as the tense cue, so one can follow the other. ${esc(m.prompt)}`, pair(`r2-${m.id}`), ABN)).join('\n');

const voices = R2.voices.map((v) => row(`r2-voice-${v.id}`, v.label, `<q>${esc(v.text.replace(/ \.\.\. /g, ' / '))}</q><br>A: ${esc(v.takes[0])}<br>B: ${esc(v.takes[1])}`, pair(`r2-voice-${v.id}`), ABN)).join('\n');

const sfx = R2.sfx.map((s) => row(`r2-sfx-${s.id}`, s.label, esc(s.prompt), pair(`r2-${s.id}`), ABN)).join('\n');

const NAMES = Object.fromEntries([...MUSIC, ...SFX].map((x) => [x.id, x.label]));
const kept = [
  ...Object.entries(picks.music).filter(([, t]) => t).map(([id]) => NAMES[id]),
  ...Object.entries(picks.voices).filter(([, v]) => v.take).map(([id, v]) => `${id[0].toUpperCase()}${id.slice(1)} voice ${'AB'[v.take - 1]}`),
  ...Object.entries(picks.sfx).filter(([, t]) => t).map(([id, t]) => `${NAMES[id]} ${'AB'[t - 1]}`),
];

const html = `<title>Discordant Union Sound Audition</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;700&family=JetBrains+Mono:wght@400;600&display=swap">
<style>
  /* Layout: one column of rows; each row is what was asked for, the takes, then the verdict. A sticky tally bar holds the copy button. */
  :root {
    --bg: #1a1d16; --panel: #22261c; --line: #3b4231; --fg: #e8e6d8; --dim: #a5a892; --brass: #d9a441; --on-brass: #1a1d16; --ok: #8cc66a; --no: #e07a5f;
    --display: 'Space Grotesk', 'Segoe UI', system-ui, sans-serif; --text: 'Inter', 'Segoe UI', system-ui, sans-serif; --mono: 'JetBrains Mono', ui-monospace, Consolas, monospace;
    color-scheme: dark;
  }
  @media (prefers-color-scheme: light) { :root:not([data-theme="dark"]) { --bg: #efeee2; --panel: #e4e3d3; --line: #c2c2a8; --fg: #23261c; --dim: #5d6150; --brass: #8a5f0d; --on-brass: #fbfaf0; --ok: #3f7a22; --no: #a8432a; color-scheme: light; } }
  :root[data-theme="light"] { --bg: #efeee2; --panel: #e4e3d3; --line: #c2c2a8; --fg: #23261c; --dim: #5d6150; --brass: #8a5f0d; --on-brass: #fbfaf0; --ok: #3f7a22; --no: #a8432a; color-scheme: light; }
  * { box-sizing: border-box; }
  body { background: var(--bg); color: var(--fg); font: 15px/1.5 var(--text); padding-block: 0 96px; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
  body::before { content: ""; position: fixed; inset: 0 0 auto; height: env(safe-area-inset-top, 0px); z-index: 10; background: var(--bg); }
  main { max-width: 1080px; margin: 0 auto; display: flex; flex-direction: column; gap: 28px; padding-top: 28px; }
  h1 { font: 700 28px/1.15 var(--display); margin: 0 0 6px; text-wrap: balance; }
  .lede { color: var(--dim); max-width: 65ch; margin: 0; }
  h2 { font: 700 13px/1 var(--mono); letter-spacing: 0.14em; text-transform: uppercase; color: var(--brass); margin: 0 0 4px; }
  h2 + p { color: var(--dim); margin: 0 0 10px; font-size: 13px; }
  section { display: flex; flex-direction: column; }
  .row { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1.3fr) minmax(0, 0.9fr); gap: 16px; align-items: start; padding: 14px 0; border-top: 1px solid var(--line); }
  .what { min-width: 0; }
  h3 { font: 500 16px/1.3 var(--display); margin: 0 0 2px; }
  .what p { margin: 0; color: var(--dim); font-size: 12.5px; line-height: 1.45; }
  .what q { color: var(--fg); font-style: italic; }
  .takes { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .take { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .tag { font: 600 12px/1 var(--mono); width: 22px; height: 22px; display: grid; place-items: center; border: 1px solid var(--line); border-radius: 3px; color: var(--dim); flex: none; }
  audio { flex: 1; min-width: 0; height: 36px; }
  .verdict { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .seg { display: flex; border: 1px solid var(--line); border-radius: 4px; overflow: hidden; }
  .seg label { flex: 1; cursor: pointer; }
  .seg input { position: absolute; opacity: 0; pointer-events: none; }
  .seg span { display: block; text-align: center; padding: 6px 4px; font: 600 12px/1.2 var(--mono); color: var(--dim); border-left: 1px solid var(--line); }
  .seg label:first-child span { border-left: 0; }
  .seg input:checked + span { background: var(--brass); color: var(--on-brass); }
  .seg input:focus-visible + span { outline: 2px solid var(--fg); outline-offset: -2px; }
  .note { width: 100%; background: var(--panel); color: var(--fg); border: 1px solid var(--line); border-radius: 4px; padding: 6px 8px; font: 13px/1.3 var(--text); }
  .kept { color: var(--fg); font-size: 13.5px; line-height: 1.7; max-width: 90ch; margin: 0; }
  .note::placeholder { color: var(--dim); }
  .bar { position: fixed; left: 0; right: 0; bottom: 0; background: var(--panel); border-top: 1px solid var(--line); padding: 10px max(16px, env(safe-area-inset-right, 0px)) calc(10px + env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px)); z-index: 5; }
  .bar div { max-width: 1080px; margin: 0 auto; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  #tally { font: 13px/1.3 var(--mono); color: var(--dim); flex: 1; min-width: 12ch; }
  button { font: 600 13px/1 var(--display); padding: 10px 14px; border-radius: 4px; border: 1px solid var(--line); background: transparent; color: var(--fg); cursor: pointer; }
  button.go { background: var(--brass); color: var(--on-brass); border-color: var(--brass); }
  button:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
  #out { width: 100%; min-height: 180px; background: var(--panel); color: var(--fg); border: 1px solid var(--line); border-radius: 4px; padding: 10px; font: 12.5px/1.5 var(--mono); }
  @media (max-width: 760px) { .row { grid-template-columns: minmax(0, 1fr); gap: 10px; } }
</style>
<main>
  <header>
    <h1>Discordant Union: sound audition, round two</h1>
    <p class="lede">New takes for the eight things you turned down. Listen, mark each one, then press Copy my picks and paste the result into the chat. Your marks are remembered in this browser.</p>
  </header>
  <section id="music"><h2>Music</h2><p>Battle, redone darker and built on the tense cue's bass and clock-tick guitar.</p>
${music}
  </section>
  <section id="voices"><h2>Voices</h2><p>Two new voices for Okafor: A is deeper and graver, B is softer and drier.</p>
${voices}
  </section>
  <section id="effects"><h2>Effects</h2><p>Two takes each. Interrupt has two ideas, a weapon snap and a drum sting: mark the one you want and set the other to Neither.</p>
${sfx}
  </section>
  <section id="kept"><h2>Already in the game</h2><p>Your round-one picks.</p><p class="kept">${kept.map(esc).join(' · ')}</p></section>
  <section id="result" hidden><h2>Your picks</h2><p>Select all and copy if the button could not reach the clipboard.</p><textarea id="out" readonly aria-label="Your picks as text"></textarea></section>
</main>
<div class="bar"><div><span id="tally"></span><button id="clear" type="button">Clear marks</button><button id="copy" class="go" type="button">Copy my picks</button></div></div>
<script>
  const KEY = 'du-sound-audition-v2';
  const rows = [...document.querySelectorAll('.row')];
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { saved = {}; }
  const read = () => Object.fromEntries(rows.map((r) => [r.dataset.key, { v: r.querySelector('input[type=radio]:checked')?.value || '', n: r.querySelector('.note').value.trim() }]));
  const tally = () => {
    const s = read();
    const done = Object.values(s).filter((x) => x.v).length;
    document.getElementById('tally').textContent = done + ' of ' + rows.length + ' marked';
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
  };
  rows.forEach((r) => {
    const s = saved[r.dataset.key];
    if (s?.v) r.querySelectorAll('input[type=radio]').forEach((i) => (i.checked = i.value === s.v));
    if (s?.n) r.querySelector('.note').value = s.n;
    r.addEventListener('change', tally);
    r.addEventListener('input', tally);
  });
  tally();
  addEventListener('play', (e) => document.querySelectorAll('audio').forEach((a) => a !== e.target && a.pause()), true);
  document.getElementById('clear').addEventListener('click', () => {
    rows.forEach((r) => { r.querySelectorAll('input[type=radio]').forEach((i) => (i.checked = false)); r.querySelector('.note').value = ''; });
    tally();
  });
  document.getElementById('copy').addEventListener('click', async () => {
    const s = read();
    const lines = ['Sound audition picks, round two:'];
    for (const r of rows) {
      const x = s[r.dataset.key];
      if (x.v || x.n) lines.push('- ' + r.dataset.key + ' (' + r.dataset.name + '): ' + (x.v || 'no mark') + (x.n ? ' | ' + x.n : ''));
    }
    const unmarked = rows.filter((r) => !s[r.dataset.key].v && !s[r.dataset.key].n).length;
    if (unmarked) lines.push('(' + unmarked + ' not marked)');
    const text = lines.join('\\n');
    const out = document.getElementById('out');
    out.value = text;
    document.getElementById('result').hidden = false;
    const btn = document.getElementById('copy');
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; }
    catch { out.focus(); out.select(); btn.textContent = 'Select and copy below'; }
    out.scrollIntoView({ block: 'center' });
    setTimeout(() => (btn.textContent = 'Copy my picks'), 2500);
  });
</script>
`;
writeFileSync('audition/sounds.html', html);
console.log(`audition/sounds.html written (${(html.length / 1024).toFixed(0)} KB)`);
