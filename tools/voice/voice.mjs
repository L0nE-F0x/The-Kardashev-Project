#!/usr/bin/env node
/**
 * Speak the game's voiced lines with the cast's ElevenLabs voices (tools/voice/cast.json), at build time.
 *
 *   node tools/voice/voice.mjs                 speak every line that is missing or changed, then prune the rest
 *   node tools/voice/voice.mjs --only juno,bit only these speakers (nothing is pruned)
 *   node tools/voice/voice.mjs --dry-run       list what would be spoken and what it costs, call nothing
 *   node tools/voice/voice.mjs --force         speak again even if unchanged
 *
 * Which lines: `SOURCES` below (the campus lines for now). The company's advisors are spoken once per home region
 * (American, British, Indian English); Sol, Lena and Bit once. A line's file is named by a hash of its text
 * (src/audio/voiceKey.ts, shared with the game), so edited text is a new line and the old file is pruned.
 *
 * Every take is transcribed (ElevenLabs Scribe) and compared with the script; a misread take is spoken again (up to
 * three tries, the best kept, anything still off listed at the end). Then silence is trimmed, loudness set to
 * −18 LUFS with peaks under −1.5 dBTP (two-pass loudnorm) and it is encoded as mono Opus into public/audio/voice/.
 * public/audio/voice/index.json lists what exists (the game asks it before fetching); tools/voice/voiced.json keeps
 * what made each file (also the cache). Raw takes go to audio-src/voice/raw/ (gitignored). The key is read from
 * ~/.config/elevenlabs/key and never printed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCAL_SPEAKERS, voicePath } from '../../src/audio/voiceKey.ts';
import { CAMPUS_LINES } from '../../src/content/campusLines.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CAST = `${ROOT}tools/voice/cast.json`;
const VOICED = `${ROOT}tools/voice/voiced.json`;
const OUT = `${ROOT}public/audio/voice`;
const RAW = `${ROOT}audio-src/voice/raw`;
const API = 'https://api.elevenlabs.io';

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : null);
const only = opt('--only')?.split(',') ?? null;
const dry = flag('--dry-run');
const force = flag('--force');

const cast = JSON.parse(readFileSync(CAST, 'utf8'));
const voiced = existsSync(VOICED) ? JSON.parse(readFileSync(VOICED, 'utf8')) : { files: {} };
const saveVoiced = () => writeFileSync(VOICED, JSON.stringify(voiced, null, 1) + '\n');
const REGIONS = Object.keys(cast.regions);

/** Every line the game can speak: [speaker, text]. Add a source here when more of the game is voiced. */
const SOURCES = {
  campus: () => Object.entries(CAMPUS_LINES).flatMap(([who, lines]) => lines.map((l) => [who, l.text])),
};

/** What the voice is given instead of the written text, where a word is easily misread. */
const SAY = [
  [/\bEvals\b/g, 'Ee-vals'],
  [/\bevals\b/g, 'ee-vals'],
];
const spoken = (text) => SAY.reduce((t, [re, s]) => t.replace(re, s), text).replace(/[“”]/g, '"').replace(/[‘’]/g, "'");

let key = null;
const apiKey = () => (key ??= readFileSync(`${homedir()}/.config/elevenlabs/key`, 'utf8').trim());

function voiceIdOf(speaker, region) {
  const v = cast.voices[speaker];
  if (!v) throw new Error(`${speaker} is not in cast.json`);
  if (!v.local) return v.voiceId;
  return region === v.baseRegion ? v.voiceId : v.regions?.[region]?.voiceId;
}

// ── checking a take against its script ──
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const numWords = (n) => (n < 20 ? ONES[n] : n < 100 ? `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}` : n < 1000 ? `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${numWords(n % 100)}` : ''}` : String(n));
/** Words that sound alike, and British/American spellings: compared as one. */
const SAME = { break: 'brake', block: 'bloc', donut: 'doughnut', okay: 'ok', alright: 'all right', haul: 'hall', zeros: 'zeroes', anymore: 'any more' };
const canon = (w) => (SAME[w] ?? w).replace(/ours$/, 'ors').replace(/our$/, 'or').replace(/([^aeiou])re$/, '$1er').replace(/ise(d|s)?$/, 'ize$1');
const words = (t) =>
  t
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\d+/g, (d) => ` ${numWords(Number(d))} `)
    .replace(/[^a-z' ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((w) => canon(w).split(' '));
function wer(ref, hyp) {
  const a = words(ref), b = words(hyp);
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return a.length ? d[a.length][b.length] / a.length : 0;
}

async function tts(voiceId, text, seed) {
  const res = await fetch(`${API}/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey(), 'content-type': 'application/json' },
    body: JSON.stringify({ text, model_id: cast.speechModel, language_code: 'en', seed }),
  });
  if (!res.ok) throw new Error(`text-to-speech: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  return Buffer.from(await res.arrayBuffer());
}

async function transcribe(buf) {
  const form = new FormData();
  form.append('file', new Blob([buf], { type: 'audio/mpeg' }), 'take.mp3');
  form.append('model_id', 'scribe_v1');
  form.append('language_code', 'en');
  const res = await fetch(`${API}/v1/speech-to-text`, { method: 'POST', headers: { 'xi-api-key': apiKey() }, body: form });
  if (!res.ok) throw new Error(`speech-to-text: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  return (await res.json()).text ?? '';
}

/** Trim the silence at both ends, set the loudness (two passes) and encode mono Opus. */
function encode(raw, out) {
  const trim = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.03,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.08,areverse';
  const target = 'I=-18:TP=-1.5:LRA=11';
  const p = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', raw, '-af', `${trim},loudnorm=${target}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' });
  const report = p.stderr.match(/\{[^{}]*"input_i"[^{}]*\}/);
  if (!report) throw new Error(`loudnorm gave no measurement for ${raw}`);
  const m = JSON.parse(report[0]);
  const second = `${trim},loudnorm=${target}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,aresample=48000`;
  mkdirSync(dirname(out), { recursive: true });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-af', second, '-ac', '1', '-c:a', 'libopus', '-b:a', '40k', '-application', 'voip', out]);
}

// ── the plan ──
const lines = Object.values(SOURCES).flatMap((f) => f());
const jobs = [];
const wanted = new Set();
for (const [speaker, text] of lines) {
  for (const region of LOCAL_SPEAKERS.includes(speaker) ? REGIONS : ['us']) {
    const path = voicePath(speaker, text, region);
    if (wanted.has(path)) continue;
    wanted.add(path);
    if (only && !only.includes(speaker)) continue;
    const voiceId = voiceIdOf(speaker, region);
    if (!voiceId) throw new Error(`${speaker} has no ${region} voice yet (tools/voice/cast.mjs)`);
    const say = spoken(text);
    const hash = createHash('sha256').update(JSON.stringify([cast.speechModel, voiceId, say])).digest('hex').slice(0, 16);
    if (!force && voiced.files[path]?.hash === hash && existsSync(`${OUT}/${path}`)) continue;
    jobs.push({ speaker, region, text, say, path, voiceId, hash });
  }
}
const chars = jobs.reduce((n, j) => n + j.say.length, 0);
console.log(`${lines.length} lines, ${wanted.size} files; ${jobs.length} to speak (${chars} characters ≈ ${chars} credits a take)${dry ? ' — dry run' : ''}`);
if (dry) {
  for (const j of jobs.slice(0, 40)) console.log(`  ${j.path.padEnd(28)} ${j.say}`);
  if (jobs.length > 40) console.log(`  … and ${jobs.length - 40} more`);
  process.exit(0);
}

const flagged = [];
let n = 0;
for (const j of jobs) {
  let best = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const buf = await tts(j.voiceId, j.say, 1000 + attempt * 7919 + (parseInt(j.hash.slice(0, 6), 16) % 1000));
    const heard = await transcribe(buf);
    const err = wer(j.text, heard);
    if (!best || err < best.err) best = { buf, heard, err, attempt };
    if (err === 0) break;
  }
  const raw = `${RAW}/${j.path.replace(/\.ogg$/, '.mp3')}`;
  mkdirSync(dirname(raw), { recursive: true });
  writeFileSync(raw, best.buf);
  encode(raw, `${OUT}/${j.path}`);
  voiced.files[j.path] = { hash: j.hash, speaker: j.speaker, region: LOCAL_SPEAKERS.includes(j.speaker) ? j.region : null, text: j.text, ...(j.say !== j.text ? { say: j.say } : {}), model: cast.speechModel, voiceId: j.voiceId, heard: best.heard, wer: +best.err.toFixed(3), tries: best.attempt + 1, at: new Date().toISOString() };
  saveVoiced();
  if (best.err > 0) flagged.push(`${j.path}: "${j.text}" → heard "${best.heard}"`);
  n++;
  process.stdout.write(`\r${n}/${jobs.length} ${j.path}${best.err ? ` (heard differently, ${best.attempt + 1} tries)` : ''}`.padEnd(70) + (best.err ? '\n' : ''));
}
if (jobs.length) console.log('');

// prune what no line asks for any more (only on a full run)
if (!only) {
  for (const path of Object.keys(voiced.files)) {
    if (wanted.has(path)) continue;
    rmSync(`${OUT}/${path}`, { force: true });
    delete voiced.files[path];
    console.log(`pruned ${path}`);
  }
  saveVoiced();
}
const files = Object.keys(voiced.files).filter((p) => existsSync(`${OUT}/${p}`)).sort();
writeFileSync(`${OUT}/index.json`, JSON.stringify({ v: 1, files }) + '\n');
console.log(`index: ${files.length} files`);
if (flagged.length) console.log(`\nStill heard differently after three tries (listen, or add a SAY respelling):\n  ${flagged.join('\n  ')}`);
