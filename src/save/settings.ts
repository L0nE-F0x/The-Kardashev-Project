/** Player preferences, shared by every save slot. Stored in localStorage. */
export interface Settings {
  // gameplay
  autoPause: boolean;
  /** Playtest notes: a Note button and the J key stamp quick notes onto the save. */
  playtestNotes: boolean;
  offline: boolean;
  /** Game months per real hour away. */
  offlineRate: number;
  autosaveSec: number;
  /** Ask before spending at least this much (0 = never ask). */
  confirmSpend: number;
  goalTracker: boolean;
  /** Advisor tips: one-off nudges when something is stuck (game/tips.ts). */
  tips: boolean;
  // display
  uiScale: number;
  weather: boolean;
  dayNight: boolean;
  batterySaver: boolean;
  /** 3D detail (shadows, ambient occlusion, resolution, plants); 'auto' picks by the machine. */
  quality3d: 'auto' | 'high' | 'medium' | 'low';
  fps: boolean;
  /**
   * The interface's look (SPEC §34): it grows with the acts ('auto': plywood and paper in the garage, metal, glass,
   * first light, only light by Type I), or stays on one stage (1–5) the player has reached.
   */
  interfaceLook: 'auto' | 1 | 2 | 3 | 4 | 5;
  /** The furthest look this player has reached: the stages Settings offers to stay on. */
  lookReached: number;
  /** The look last worn, so the loading screen can wear it before the game has started. */
  lookNow: number;
  // audio (0..1)
  master: number;
  music: number;
  sfx: number;
  /** The sound of the place under the music: wind, birds, rain, the halls' hum. */
  ambience: number;
  /** The advisors and Bit speaking their lines (0 = text only). */
  voice: number;
  muteInBackground: boolean;
  // accessibility
  /** Text font: smooth Atkinson Hyperlegible (default), or the system's own. */
  textFont: 'clean' | 'system';
  colorblind: 'off' | 'deutan' | 'tritan';
  reducedMotion: boolean;
  highContrast: boolean;
  // controls
  wheel: 'zoom' | 'pan';
  // bookkeeping
  lastSeenVersion: string;
  tutorialOffered: boolean;
  /** New Game+: the best year each difficulty reached Type I, and the Steward founder unlocked. */
  typeIBest?: Record<string, number>;
  stewardUnlocked?: boolean;
}

const KEY = 'kardashev.settings.v1';

const prefersReducedMotion = () => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

export function defaultSettings(): Settings {
  return {
    autoPause: true,
    playtestNotes: false,
    offline: true,
    offlineRate: 1,
    autosaveSec: 20,
    confirmSpend: 0,
    goalTracker: true,
    tips: true,
    uiScale: 1,
    weather: true,
    dayNight: true,
    batterySaver: false,
    quality3d: 'auto',
    fps: false,
    interfaceLook: 'auto',
    lookReached: 1,
    lookNow: 1,
    master: 0.8,
    music: 0.6,
    sfx: 0.8,
    ambience: 0.7,
    voice: 0.9,
    muteInBackground: true,
    textFont: 'clean',
    colorblind: 'off',
    reducedMotion: prefersReducedMotion(),
    highContrast: false,
    wheel: 'zoom',
    lastSeenVersion: '',
    tutorialOffered: false,
  };
}

export function loadSettings(): Settings {
  const base = defaultSettings();
  try {
    const txt = window.localStorage.getItem(KEY);
    if (!txt) return base;
    const raw = JSON.parse(txt) as Partial<Settings> & Record<string, unknown> & { sound?: boolean; tutorialHints?: boolean; readableFont?: boolean };
    // v0.1 settings: { sound, offline, zoom, tutorialHints }
    if (raw.sound === false && raw.master === undefined) raw.master = 0;
    if (raw.tutorialHints !== undefined && raw.goalTracker === undefined) raw.goalTracker = raw.tutorialHints;
    // v0.4.1 and earlier: a "Readable font" toggle (the system font) over the pixel font
    if (raw.textFont === undefined && raw.readableFont === true) raw.textFont = 'system';
    delete raw.sound;
    delete raw.tutorialHints;
    delete raw.readableFont;
    // v0.12 and earlier: the pixel edition's settings (its zoom, its map clouds, which edition opens, phones) and
    // the retro options (the Classic look, the CRT filter, the Chiptune soundtrack, the Pixel text font)
    for (const k of ['zoom', 'clouds', 'edition', 'phoneFullscreen', 'uiStyle', 'crt', 'soundtrack']) delete raw[k];
    if (raw.textFont !== 'system') raw.textFont = 'clean';
    // a stored value is taken when it is the kind of thing its setting is (a damaged file can hold anything: a
    // word where a volume was, a size of zero), and sizes and volumes stay in their ranges
    const out = { ...base } as Record<string, unknown>;
    const defaults = base as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(raw)) {
      const d = defaults[k];
      if (d === undefined || d === null) out[k] = v;
      else if (typeof v === typeof d && (typeof v !== 'number' || Number.isFinite(v))) out[k] = v;
      else if (k === 'interfaceLook' && (v === 'auto' || (typeof v === 'number' && v >= 1 && v <= 5))) out[k] = v;
    }
    const s = out as unknown as Settings;
    const unit = (v: number, d: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d);
    s.uiScale = Math.max(0.75, Math.min(2, s.uiScale || 1));
    for (const k of ['master', 'music', 'sfx', 'ambience', 'voice'] as const) if (k in s) (s as unknown as Record<string, number>)[k] = unit((s as unknown as Record<string, number>)[k], (base as unknown as Record<string, number>)[k]);
    s.autosaveSec = Math.max(5, Math.min(600, s.autosaveSec || base.autosaveSec));
    if (!['auto', 'high', 'medium', 'low'].includes(s.quality3d)) s.quality3d = base.quality3d;
    if (!['off', 'deutan', 'tritan'].includes(s.colorblind)) s.colorblind = base.colorblind;
    if (!['zoom', 'pan'].includes(s.wheel)) s.wheel = base.wheel;
    s.lookReached = Math.max(1, Math.min(5, Math.round(s.lookReached) || 1));
    s.lookNow = Math.max(1, Math.min(5, Math.round(s.lookNow) || 1));
    return s;
  } catch {
    return base;
  }
}

export function saveSettings(s: Settings): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage blocked */
  }
}

/** The look for an act (1–5), or the one the player chose to stay on. */
export function lookFor(s: Settings, act: number): number {
  const grown = Math.max(1, Math.min(5, Math.round(act) || 1));
  return s.interfaceLook === 'auto' ? grown : Math.max(1, Math.min(5, s.interfaceLook));
}
export const LOOK_NAMES = ['', 'The garage', 'The scale-up', 'The Charter', 'Planetary', 'Type I'];

/** Apply the settings that live in CSS (font, contrast, colour-blind palette, UI scale). */
export function applyCssSettings(s: Settings): void {
  const root = document.documentElement;
  root.classList.toggle('font-system', s.textFont === 'system');
  root.classList.toggle('contrast', s.highContrast);
  root.classList.toggle('reduced-motion', s.reducedMotion);
  root.classList.toggle('cb-deutan', s.colorblind === 'deutan');
  root.classList.toggle('cb-tritan', s.colorblind === 'tritan');
  root.style.setProperty('--ui-zoom', String(s.uiScale));
}
