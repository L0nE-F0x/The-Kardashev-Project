#!/usr/bin/env node
/**
 * Cast the game's voices with ElevenLabs Voice Design (tools/voice/cast.json).
 *
 *   node tools/voice/cast.mjs audition [ids…]   three candidates for every speaker without a voiceId
 *                                              (--force: audition again even if candidates exist)
 *   node tools/voice/cast.mjs pick <id> <n>     keep candidate n (1–3): saves it to the ElevenLabs voice
 *                                              library (one voice slot) and writes its voiceId to cast.json
 *   node tools/voice/cast.mjs remix <id> <regions…>   a local advisor's kept voice with a region's accent:
 *                                              three candidates each (--strength 0–1: prompt vs the voice)
 *   node tools/voice/cast.mjs pick <id>.<region> <n>  keep a region's candidate
 *   node tools/voice/cast.mjs page              rebuild the listening page only
 *   --dry-run                                  say what would be called, call nothing
 *
 * Every voice is designed from a written brief, never cloned. The key is read from
 * ~/.config/elevenlabs/key at run time (never put it in the repo, never print it); nothing the game
 * ships sees it. Candidates and the listening page go to audio-src/voice/casting/ (gitignored):
 * open index.html there to listen. Credits spent are logged to audio-src/voice/cast-log.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CAST = `${ROOT}tools/voice/cast.json`;
const DIR = `${ROOT}audio-src/voice/casting`;
const LOG = `${ROOT}audio-src/voice/cast-log.json`;
const API = 'https://api.elevenlabs.io';

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const words = args.filter((a) => !a.startsWith('--'));
const cmd = words[0] ?? 'audition';
const dry = flag('--dry-run');

const cast = JSON.parse(readFileSync(CAST, 'utf8'));
mkdirSync(DIR, { recursive: true });
const log = existsSync(LOG) ? JSON.parse(readFileSync(LOG, 'utf8')) : { runs: [] };
const saveLog = () => writeFileSync(LOG, JSON.stringify(log, null, 2) + '\n');

let key = null;
function apiKey() {
  if (key) return key;
  const file = `${homedir()}/.config/elevenlabs/key`;
  if (!existsSync(file)) throw new Error(`No key at ${file}: put the ElevenLabs API key there (chmod 600).`);
  return (key = readFileSync(file, 'utf8').trim());
}

async function api(path, body) {
  const res = await fetch(`${API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'xi-api-key': apiKey(), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${(await res.text()).slice(0, 400)}`);
  return res.json();
}

/** Credits used so far this billing period (to log what a run cost). */
const creditsUsed = async () => (await api('/v1/user/subscription')).character_count;

/** Seconds, words a second and loudness of a candidate: a guide to pacing, not a verdict. */
function measure(file, text) {
  try {
    const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());
    const n = text.split(/\s+/).filter(Boolean).length;
    return { secs: +dur.toFixed(1), wps: +(n / dur).toFixed(2) };
  } catch {
    return null;
  }
}

async function audition(ids) {
  const want = Object.entries(cast.voices).filter(([id, v]) => (ids.length ? ids.includes(id) : !v.voiceId));
  const todo = want.filter(([id]) => flag('--force') || !existsSync(`${DIR}/${id}.json`));
  console.log(`${todo.length} speaker(s) to audition${dry ? ' (dry run)' : ''}: ${todo.map(([id]) => id).join(', ') || 'none'}`);
  if (dry || todo.length === 0) return;
  const before = await creditsUsed();
  for (const [id, v] of todo) {
    process.stdout.write(`… ${id}: designing `);
    let design;
    let model = cast.designModel;
    try {
      design = await api('/v1/text-to-voice/design', { voice_description: v.brief, text: v.sample, model_id: model });
    } catch (e) {
      // the v3 designer is newer; fall back to the multilingual one if this account or key can't use it
      if (model === 'eleven_multilingual_ttv_v2') throw e;
      console.log(`(${model} refused: ${String(e.message).slice(0, 120)}; trying eleven_multilingual_ttv_v2) `);
      model = 'eleven_multilingual_ttv_v2';
      design = await api('/v1/text-to-voice/design', { voice_description: v.brief, text: v.sample, model_id: model });
    }
    const previews = design.previews ?? [];
    if (previews.length === 0) throw new Error(`${id}: no candidates came back`);
    const kept = previews.map((p, i) => {
      const file = `${DIR}/${id}_${i + 1}.mp3`;
      writeFileSync(file, Buffer.from(p.audio_base_64, 'base64'));
      return { n: i + 1, generated_voice_id: p.generated_voice_id, ...measure(file, v.sample) };
    });
    writeFileSync(`${DIR}/${id}.json`, JSON.stringify({ id, model, brief: v.brief, sample: v.sample, at: new Date().toISOString(), previews: kept }, null, 2) + '\n');
    console.log(`✓ ${kept.map((k) => `#${k.n} ${k.secs}s ${k.wps} w/s`).join(' · ')}`);
  }
  const spent = (await creditsUsed()) - before;
  log.runs.push({ at: new Date().toISOString(), cmd: 'audition', speakers: todo.map(([id]) => id), credits: spent });
  saveLog();
  console.log(`credits spent: ${spent}`);
}

/** The accent change asked of a remix: only the accent, the person stays. */
const remixPrompt = (r) =>
  `Change only the accent, to ${cast.regions[r].accent}. Keep everything else exactly the same: the same person, age, gender, pitch, warmth, personality, pacing and delivery.`;

/** Three candidates of a local advisor's voice with a region's accent (`juno.us_1.mp3` …). */
async function remix(id, r) {
  const v = cast.voices[id];
  if (!v?.local) throw new Error(`"${id}" is not a local advisor`);
  if (!cast.regions[r]) throw new Error(`No region "${r}" (${Object.keys(cast.regions).join(', ')})`);
  if (r === v.baseRegion) throw new Error(`${id}'s own voice already serves ${r}`);
  if (!v.voiceId) throw new Error(`${id} has no voice yet: pick one first`);
  if (dry) return console.log(`would remix ${id} → ${r}: ${remixPrompt(r)}`);
  const before = await creditsUsed();
  process.stdout.write(`… ${id}.${r}: remixing `);
  const strength = args.includes('--strength') ? Number(args[args.indexOf('--strength') + 1]) : undefined;
  const out = await api(`/v1/text-to-voice/${v.voiceId}/remix`, { voice_description: remixPrompt(r), text: v.sample, ...(strength != null ? { prompt_strength: strength } : {}) });
  const kept = (out.previews ?? []).map((p, i) => {
    const file = `${DIR}/${id}.${r}_${i + 1}.mp3`;
    writeFileSync(file, Buffer.from(p.audio_base_64, 'base64'));
    return { n: i + 1, generated_voice_id: p.generated_voice_id, ...measure(file, v.sample) };
  });
  if (kept.length === 0) throw new Error(`${id}.${r}: no candidates came back`);
  writeFileSync(`${DIR}/${id}.${r}.json`, JSON.stringify({ id: `${id}.${r}`, model: 'remix', brief: remixPrompt(r), sample: v.sample, strength, at: new Date().toISOString(), previews: kept }, null, 2) + '\n');
  console.log(`✓ ${kept.map((k) => `#${k.n} ${k.secs}s ${k.wps} w/s`).join(' · ')}`);
  const spent = (await creditsUsed()) - before;
  log.runs.push({ at: new Date().toISOString(), cmd: 'remix', speaker: `${id}.${r}`, credits: spent });
  saveLog();
}

/** Keep candidate n: `juno` (the designed voice) or `juno.us` (a region's remix). */
async function pick(key, n) {
  const [id, r] = key.split('.');
  const v = cast.voices[id];
  if (!v) throw new Error(`No speaker "${id}" in cast.json`);
  if (r && !v.local) throw new Error(`${id} has one voice everywhere`);
  const meta = JSON.parse(readFileSync(`${DIR}/${key}.json`, 'utf8'));
  const p = meta.previews.find((x) => x.n === Number(n));
  if (!p) throw new Error(`${key} has no candidate #${n}`);
  const name = r ? `${v.name} (${cast.regions[r].label})` : v.local ? `${v.name} (${cast.regions[v.baseRegion].label})` : v.name;
  if (dry) return console.log(`would keep ${key} #${n} as "${name}"`);
  const made = await api('/v1/text-to-voice', { voice_name: name, voice_description: r ? `${v.brief} ${remixPrompt(r)}` : v.brief, generated_voice_id: p.generated_voice_id });
  const picked = { n: Number(n), model: meta.model, at: new Date().toISOString(), kind: r ? 'remix of the designed voice (accent only)' : 'designed (ElevenLabs Voice Design), not a clone' };
  if (r) {
    v.regions ??= {};
    v.regions[r] = { voiceId: made.voice_id, picked };
  } else {
    v.voiceId = made.voice_id;
    v.picked = picked;
  }
  writeFileSync(CAST, JSON.stringify(cast, null, 2) + '\n');
  log.runs.push({ at: new Date().toISOString(), cmd: 'pick', speaker: key, n: Number(n), voiceId: made.voice_id });
  saveLog();
  console.log(`✓ ${key}: kept candidate #${n} → ${made.voice_id}`);
}

/** The listening page: every speaker's brief, script and candidates side by side. */
function page() {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const takesOf = (key, keptN) => {
    const meta = JSON.parse(readFileSync(`${DIR}/${key}.json`, 'utf8'));
    return meta.previews
      .map((p) => `<div class="take${keptN === p.n ? ' kept' : ''}"><b>#${p.n}${keptN === p.n ? ' kept' : ''}</b><audio controls preload="none" src="${key}_${p.n}.mp3"></audio><small>${p.secs ?? '?'} s · ${p.wps ?? '?'} words/s</small></div>`)
      .join('');
  };
  const rows = Object.entries(cast.voices)
    .map(([id, v]) => {
      const f = `${DIR}/${id}.json`;
      if (!existsSync(f)) return '';
      const meta = JSON.parse(readFileSync(f, 'utf8'));
      const own = v.local ? ` (serves ${cast.regions[v.baseRegion].label})` : ' (everywhere)';
      const regions = v.local
        ? Object.keys(cast.regions)
            .filter((r) => r !== v.baseRegion && existsSync(`${DIR}/${id}.${r}.json`))
            .map((r) => `<h3>${esc(cast.regions[r].label)}</h3><div class="takes">${takesOf(`${id}.${r}`, v.regions?.[r]?.picked?.n)}</div>`)
            .join('')
        : '';
      return `<section><h2>${esc(v.name.replace('Kardashev — ', ''))} <span>${esc(v.role)}</span>${v.voiceId ? ' <em>cast</em>' : ''}</h2>
<p class="brief">${esc(meta.brief)}</p><p class="line">“${esc(meta.sample)}”</p><h3>Designed voice${own}</h3><div class="takes">${takesOf(id, v.picked?.n)}</div>${regions}</section>`;
    })
    .join('\n');
  writeFileSync(
    `${DIR}/index.html`,
    `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>The Kardashev Project — casting</title>
<style>
body{font:15px/1.5 system-ui,sans-serif;background:#101418;color:#e6e9ec;max-width:980px;margin:32px auto;padding:0 20px}
h1{font-weight:600;margin-bottom:4px}h1+p{color:#9aa4ad;margin-top:0}
section{border-top:1px solid #2a323a;padding:18px 0}h3{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#9aa4ad;margin:14px 0 6px}h2{margin:0 0 6px;font-size:19px}h2 span{color:#9aa4ad;font-weight:400;font-size:15px}
em{font-style:normal;background:#2f6b45;border-radius:4px;padding:1px 6px;font-size:12px;vertical-align:middle}
.brief{color:#9aa4ad;margin:4px 0}.line{font-style:italic;margin:6px 0 10px}
.takes{display:flex;gap:14px;flex-wrap:wrap}.take{display:flex;flex-direction:column;gap:4px;background:#182028;border:1px solid #2a323a;border-radius:8px;padding:10px}
.take.kept{border-color:#4fae74}.take small{color:#7d8790}audio{width:270px}
</style>
<h1>Casting</h1>
<p>Each set reads the same lines from the game; the kept candidate is outlined in green. The company's advisors have a voice per home region (American: Bay Area, Northern Virginia · British: London · Indian English: Bengaluru): the same person, only the accent changed.</p>
${rows}
</html>
`,
  );
  console.log(`page: ${DIR}/index.html`);
}

try {
  if (cmd === 'audition') await audition(words.slice(1));
  else if (cmd === 'pick') await pick(words[1], words[2]);
  else if (cmd === 'remix') for (const r of words.slice(2)) await remix(words[1], r);
  else if (cmd !== 'page') throw new Error(`unknown command "${cmd}"`);
  page();
} catch (e) {
  console.error(String(e.message ?? e));
  process.exit(1);
}
