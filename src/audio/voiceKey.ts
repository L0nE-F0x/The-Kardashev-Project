/**
 * How a spoken line is found: by who says it and a hash of its exact text, so a line whose text changes is simply a
 * new line (the old file is no longer asked for, and `tools/voice/voice.mjs` speaks the new one). Shared by the game
 * (src/audio/voice.ts) and the generator, which imports this file in Node: keep it free of DOM and of other imports.
 */

/** Where the company is based decides how its own advisors sound (tools/voice/cast.json has the same map). */
export type VoiceRegion = 'us' | 'uk' | 'in';

/** Home site → accent. A home site missing here falls back to American (tests/voice.test.ts wants them all). */
export const REGION_OF_SITE: Record<string, VoiceRegion> = {
  'bay-area': 'us',
  'n-virginia': 'us',
  london: 'uk',
  bengaluru: 'in',
};

/** The company's own advisors: they sound like the home region. Everyone else has one voice everywhere. */
export const LOCAL_SPEAKERS: readonly string[] = ['juno', 'penny', 'mira', 'iris', 'kip'];

/** FNV-1a over the text's UTF-16 code units, as 8 hex digits: stable in Node and every browser. */
export function voiceKey(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** The served path of a line's audio, relative to the voice folder. */
export function voicePath(speaker: string, text: string, region: VoiceRegion): string {
  return LOCAL_SPEAKERS.includes(speaker) ? `${speaker}/${region}/${voiceKey(text)}.ogg` : `${speaker}/${voiceKey(text)}.ogg`;
}
