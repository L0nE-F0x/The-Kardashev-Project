/**
 * Spoken lines: the cast's voices (tools/voice/cast.json), made at build time by tools/voice/voice.mjs into
 * public/audio/voice/ as mono Opus at −18 LUFS. `speak` plays a line if it was voiced and is silent otherwise, so any
 * text may be offered: only what public/audio/voice/index.json lists is fetched. The company's own advisors sound like
 * the home region (src/audio/voiceKey.ts); Sol, Lena and Bit have one voice everywhere.
 *
 * One line at a time: a new line cuts the last one short. The music dips under the speech (`duckMusic`). Bit is the
 * same voice all game, given more of the shared hall as it grows (a voice with space around it from generation 6).
 */
import { audioCtx, audioRunning, duckMusic, getVolumes, glide, mixBus } from './engine';
import { voicePath, type VoiceRegion } from './voiceKey';

const BASE = '../audio/voice/';
/** Decoded lines kept for a replay (a three-second line is ~0.6 MB decoded): the oldest go first. */
const KEEP = 24;

let index: Promise<Set<string>> | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();
let playing: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
let serial = 0;

/** The list of voiced lines, fetched once. A missing or broken list means nothing is voiced. */
function voiced(): Promise<Set<string>> {
  index ??= fetch(`${BASE}index.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { files?: unknown } | null) => new Set(Array.isArray(j?.files) ? j.files.filter((f): f is string => typeof f === 'string') : []))
    .catch(() => new Set<string>());
  return index;
}

function load(ctx: BaseAudioContext, path: string): Promise<AudioBuffer | null> {
  let p = buffers.get(path);
  if (p) {
    buffers.delete(path); // most recently used goes to the back
    buffers.set(path, p);
    return p;
  }
  p = fetch(BASE + path)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .then((b) => ctx.decodeAudioData(b))
    .catch(() => null);
  buffers.set(path, p);
  while (buffers.size > KEEP) buffers.delete(buffers.keys().next().value!);
  return p;
}

/** Fade out the line being said (a quick fade, no click). */
function cut(ctx: BaseAudioContext): void {
  if (!playing) return;
  const { src, gain } = playing;
  playing = null;
  glide(gain.gain, 0, ctx.currentTime, 0.03);
  src.stop(ctx.currentTime + 0.15);
}

/** Stop whatever is being said, and anything still loading. */
export function stopVoice(): void {
  serial++;
  const ctx = audioCtx();
  if (ctx) cut(ctx);
}

/**
 * Say a line, if it was voiced. `region` is the home site's (REGION_OF_SITE); `bitGen` is Bit's form (bitForm) for
 * Bit's lines. Resolves when the line starts (or is skipped), not when it ends.
 */
export async function speak(speaker: string, text: string, region: VoiceRegion, bitGen = 1): Promise<void> {
  if (getVolumes().voice <= 0) return;
  const path = voicePath(speaker, text, region);
  const token = ++serial;
  if (!(await voiced()).has(path)) return;
  const ctx = audioCtx();
  const bus = mixBus('voice');
  if (!ctx || !bus || !audioRunning()) return;
  const buf = await load(ctx, path);
  // a newer line (or a stop) came while this one loaded: it wins
  if (!buf || token !== serial) return;
  cut(ctx);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const gain = ctx.createGain();
  // a touch of the shared hall (people in the open air); Bit, once it has outgrown the racks, rather more
  const send = ctx.createGain();
  send.gain.value = speaker === 'bit' ? (bitGen >= 8 ? 0.22 : bitGen >= 6 ? 0.14 : 0.05) : 0.04;
  src.connect(gain);
  gain.connect(bus.dry);
  gain.connect(send);
  send.connect(bus.rev);
  const t = ctx.currentTime + 0.02;
  src.start(t);
  duckMusic(0.5, buf.duration);
  const me = { src, gain };
  playing = me;
  src.onended = () => {
    src.onended = null;
    src.disconnect();
    gain.disconnect();
    send.disconnect();
    if (playing === me) playing = null;
  };
}
