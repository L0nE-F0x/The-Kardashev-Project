import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { HOME_SITES } from '../src/content/sites';
import { CAMPUS_LINES } from '../src/content/campusLines';
import { LOCAL_SPEAKERS, REGION_OF_SITE, voiceKey, voicePath } from '../src/audio/voiceKey';

/**
 * Spoken lines (tools/voice/, src/audio/voice.ts): files are found by a hash of each line's text, so these keep the
 * hash, the regions and the cast in step with each other and with the files that ship.
 */
const cast = JSON.parse(readFileSync('tools/voice/cast.json', 'utf8')) as {
  regions: Record<string, { sites: string[] }>;
  voices: Record<string, { local?: boolean; voiceId?: string; baseRegion?: string; regions?: Record<string, { voiceId?: string }> }>;
};
const index = JSON.parse(readFileSync('public/audio/voice/index.json', 'utf8')) as { files: string[] };

describe('voice lines', () => {
  it('names a file by a hash that never changes (a new hash would orphan every voiced line)', () => {
    expect(voiceKey('')).toBe('811c9dc5');
    expect(voiceKey("Concrete's curing nicely. Please don't lean on it.")).toBe('072722c2');
  });

  it('gives every home site an accent, the same one the cast was made for', () => {
    for (const s of HOME_SITES) expect(REGION_OF_SITE[s.id], s.id).toBeDefined();
    for (const [region, r] of Object.entries(cast.regions)) for (const site of r.sites) expect(REGION_OF_SITE[site], site).toBe(region);
  });

  it('agrees with the cast on who sounds local, and every local advisor has a voice in every region', () => {
    const local = Object.entries(cast.voices).filter(([, v]) => v.local).map(([id]) => id).sort();
    expect([...LOCAL_SPEAKERS].sort()).toEqual(local);
    for (const id of local) {
      const v = cast.voices[id];
      for (const region of Object.keys(cast.regions)) {
        const voiceId = region === v.baseRegion ? v.voiceId : v.regions?.[region]?.voiceId;
        expect(voiceId, `${id} in ${region}`).toBeTruthy();
      }
    }
  });

  it('ships every file its list names', () => {
    for (const f of index.files) expect(existsSync(`public/audio/voice/${f}`), f).toBe(true);
  });

  it('has every campus line spoken (after editing one: node tools/voice/voice.mjs)', () => {
    const have = new Set(index.files);
    const missing: string[] = [];
    for (const [who, lines] of Object.entries(CAMPUS_LINES)) {
      if (!cast.voices[who]) continue;
      for (const l of lines)
        for (const region of LOCAL_SPEAKERS.includes(who) ? Object.keys(cast.regions) : ['us'])
          if (!have.has(voicePath(who, l.text, region as 'us'))) missing.push(`${who}/${region}: ${l.text}`);
    }
    expect(missing).toEqual([]);
  });
});
