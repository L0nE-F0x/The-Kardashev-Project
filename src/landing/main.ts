import './landing.css';
import mapUrl from '../content/generated/worldmap.bin?url';
import changelogRaw from '../../CHANGELOG.md?raw';
import { decodeWorldMap } from '../world/mapData';
import { subsolar } from '../world/sun';
import { APP_VERSION } from '../content/changelog';
import { STEAM_APP_ID, steamUrl } from './steam';

// scroll reveals and the other progressive touches only switch on when the script runs
document.documentElement.classList.add('js');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ── Steam: every button reads src/landing/steam.ts ───────────────────────────────────────────────
{
  const url = steamUrl();
  document.querySelectorAll<HTMLAnchorElement>('[data-steam]').forEach((a) => {
    const verb = a.querySelector('[data-steam-verb]');
    if (url) {
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.setAttribute('aria-label', 'Wishlist The Kardashev Project on Steam');
      if (verb) verb.textContent = 'Wishlist on';
    } else {
      a.setAttribute('role', 'note');
      a.setAttribute('aria-label', 'Coming soon to Steam');
    }
  });
  const widget = document.getElementById('steam-widget');
  const note = document.getElementById('closer-note');
  if (url && widget) {
    // Steam's own store widget: the price, the capsule and its own button
    const f = document.createElement('iframe');
    f.src = `https://store.steampowered.com/widget/${STEAM_APP_ID}/`;
    f.title = 'The Kardashev Project on Steam';
    f.loading = 'lazy';
    widget.append(f);
    widget.hidden = false;
    if (note) note.textContent = 'Windows 10 and 11, macOS 11 or newer, and 64-bit Linux.';
  }
}

// ── starfield background: a tile of soft points, a few of them warm ───────────────────────────
{
  const W = 700;
  const H = 520;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (g) {
    let h = 1977;
    const rnd = () => {
      h = (h * 1664525 + 1013904223) >>> 0;
      return h / 4294967296;
    };
    for (let i = 0; i < 130; i++) {
      const x = rnd() * W;
      const y = rnd() * H;
      const k = rnd();
      const r = k > 0.95 ? 1.2 : k > 0.65 ? 0.8 : 0.55;
      g.globalAlpha = k > 0.95 ? 0.8 : k > 0.65 ? 0.45 : 0.25;
      g.fillStyle = k > 0.95 ? '#fff1c9' : k > 0.65 ? '#d7e6ff' : '#9a94b8';
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    document.body.style.setProperty('--stars', `url(${c.toDataURL()})`);
  }
}

// ── the hero's reel: recorded from the game; a still for reduced motion, data saver or a phone on cellular ──
// (what is on screen is named in the corner: the cues follow the reel's cuts, in seconds)
const REEL: [number, string, string][] = [
  [0, 'Act I', 'The garage, Bay Area'],
  [3, 'Act I', 'West Texas Plains'],
  [6, 'Act II', 'Four years on the plains'],
  [9, 'Act II', 'Luleå under the northern lights'],
  [12, 'Act II', 'A reactor restart at sunset'],
  [15, 'Act III', 'The Charter on Lake Geneva'],
  [18, 'Act III', 'The Sahara megaproject'],
  [21, 'Act IV', 'Offshore wind, North Sea'],
  [24, 'Act IV', 'A fusion fleet, Great Plains'],
  [27, 'Act IV', 'Liftoff, Guiana'],
  [30, 'Act IV', 'Shackleton Base, the Moon'],
  [33, 'Act V', 'Mining Eros'],
  [36, 'Act V', 'Aurora, a town in space'],
  [39, 'Act V', 'The swarm'],
];
{
  const video = document.getElementById('hero-video') as HTMLVideoElement | null;
  const caption = document.getElementById('hero-caption');
  const toggle = document.getElementById('hero-toggle') as HTMLButtonElement | null;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (video && !reducedMotion && !conn?.saveData) {
    const small = window.matchMedia('(max-width: 900px)').matches;
    video.src = (small ? video.dataset.srcSmall : video.dataset.srcWide) ?? '';
    video.preload = 'auto';
    let cue = -1;
    const show = () => {
      if (!caption) return;
      const t = video.currentTime;
      let i = 0;
      while (i + 1 < REEL.length && REEL[i + 1][0] <= t) i++;
      if (i === cue) return;
      cue = i;
      caption.classList.add('fade');
      setTimeout(() => {
        caption.innerHTML = `<b>${REEL[i][1]}</b>${REEL[i][2]}`;
        caption.classList.remove('fade');
      }, 250);
    };
    video.addEventListener('playing', () => {
      video.classList.add('playing');
      if (toggle) toggle.hidden = false;
    });
    video.addEventListener('timeupdate', show);
    const play = () => void video.play().catch(() => {});
    play();
    // only plays while the hero is on screen (and the tab in front)
    let onScreen = true;
    let paused = false;
    new IntersectionObserver((e) => {
      onScreen = e[0].isIntersecting;
      if (onScreen && !paused) play();
      else video.pause();
    }).observe(video);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) video.pause();
      else if (onScreen && !paused) play();
    });
    toggle?.addEventListener('click', () => {
      paused = !paused;
      if (paused) video.pause();
      else play();
      toggle.setAttribute('aria-label', paused ? 'Play the background video' : 'Pause the background video');
      toggle.querySelector('use')?.setAttribute('href', paused ? '#i-play' : '#i-pause');
    });
  } else video?.remove();
}

// ── the climb: the K read-out and the page's colour follow the acts as they scroll past ─────────
{
  const acts = [...document.querySelectorAll<HTMLElement>('.act[data-act]')];
  const val = document.getElementById('kmeter-val');
  const bar = document.getElementById('kmeter-bar');
  const rail = document.getElementById('act-rail');
  const railItems = rail ? [...rail.querySelectorAll<HTMLElement>('li')] : [];
  const START = 0.729;
  let era = -1;
  let shown = '';
  const update = () => {
    const mid = window.innerHeight * 0.5;
    let k = START;
    let now = 0;
    for (const el of acts) {
      const r = el.getBoundingClientRect();
      const k0 = Number(el.dataset.k0);
      const k1 = Number(el.dataset.k1);
      const n = Number(el.dataset.act);
      if (r.top <= mid) {
        // how far through this act the middle of the window is
        const f = Math.min(1, Math.max(0, (mid - r.top) / Math.max(1, r.height)));
        k = k0 + (k1 - k0) * f;
        now = n;
      }
    }
    const last = acts[acts.length - 1]?.getBoundingClientRect();
    if (last && last.bottom < mid) now = 6; // past the acts: Type I reached, the page settles
    if (last && last.bottom < mid) k = 1;
    const text = k.toFixed(4);
    if (text !== shown && val) {
      shown = text;
      val.textContent = text;
      if (bar) bar.style.width = `${((k - START) / (1 - START)) * 100}%`;
    }
    const e = now >= 6 ? 0 : now;
    if (e !== era) {
      era = e;
      document.body.dataset.era = String(e);
    }
    railItems.forEach((li, i) => {
      li.classList.toggle('on', i + 1 === now);
      li.classList.toggle('done', i + 1 < now);
    });
    rail?.classList.toggle('hide', now === 0 || now === 6);
  };
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      update();
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  update();
  railItems.forEach((li) =>
    li.addEventListener('click', () => {
      const el = document.querySelector<HTMLElement>(`.act[data-act="${li.dataset.to}"]`);
      el?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    }),
  );
}

// ── the interface looks: five tabs over one frame ───────────────────────────────────────────────
{
  const tabs = [...document.querySelectorAll<HTMLButtonElement>('.looks-tabs [role="tab"]')];
  const imgs = [...document.querySelectorAll<HTMLImageElement>('.looks-frame img')];
  const pick = (i: number, focus = false) => {
    tabs.forEach((t, j) => {
      t.setAttribute('aria-selected', String(i === j));
      t.tabIndex = i === j ? 0 : -1;
    });
    imgs.forEach((im, j) => im.classList.toggle('on', i === j));
    if (focus) tabs[i]?.focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => pick(i));
    t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') pick((i + 1) % tabs.length, true);
      else if (e.key === 'ArrowLeft') pick((i - 1 + tabs.length) % tabs.length, true);
    });
  });
  // the other four load once the frame is near, so a tab switch never waits
  const frame = document.querySelector('.looks-frame');
  if (frame && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (e) => {
        if (!e[0].isIntersecting) return;
        imgs.forEach((im) => (im.loading = 'eager'));
        io.disconnect();
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(frame);
  }
  pick(0);
}

// ── the spinning Earth in "the score": the game's own globe, the sun where it really is right now ───────
// (baking its textures takes a second or so of the main thread, so it waits until the section is near and the
// page is idle; until then a dark planet stands in, and the lit one fades in over it. Without WebGL: a still.)
{
  const canvas = document.getElementById('globe') as HTMLCanvasElement | null;
  const shade = document.getElementById('globe-shade');
  const still = () => {
    if (!canvas) return;
    const img = new Image();
    img.className = 'globe-still';
    img.alt = 'The Earth from space: the game’s globe';
    img.src = './globe.png';
    canvas.replaceWith(img);
    shade?.remove();
  };
  const start = async () => {
    if (!canvas) return;
    try {
      const buf = await (await fetch(mapUrl)).arrayBuffer();
      const lods = decodeWorldMap(buf);
      const view = { lon: subsolar(new Date()).lon + 40 }; // start with the terminator in view
      await new Promise<void>((done) => ('requestIdleCallback' in window ? window.requestIdleCallback(() => done(), { timeout: 1200 }) : setTimeout(done, 300)));
      const { spinGlobe3d } = await import('./globe3d');
      // the coarser map is plenty at this size and bakes in half the time
      if (!(await spinGlobe3d(canvas, lods[0], reducedMotion, view))) return still();
      const done = () => shade?.remove();
      canvas.addEventListener('transitionend', done, { once: true });
      setTimeout(done, 2400);
    } catch {
      still();
    }
  };
  if (canvas && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (e) => {
        if (!e[0].isIntersecting) return;
        io.disconnect();
        void start();
      },
      { rootMargin: '900px 0px' },
    );
    io.observe(canvas);
  } else void start();
}

// ── latest updates: the three newest releases from CHANGELOG.md, each with its summary and a few highlights ──
{
  const box = document.getElementById('changelog');
  if (box) {
    interface Rel {
      version: string;
      title: string;
      date: string;
      summary: string;
      items: string[];
    }
    const rels: Rel[] = [];
    let cur: Rel | null = null;
    for (const line of changelogRaw.split('\n')) {
      const h = line.match(/^##\s+([\d.]+)\s*[—-]\s*(.+?)\s*(?:\((.+)\))?\s*$/);
      if (h) {
        cur = { version: h[1], title: h[2], date: h[3] ?? '', summary: '', items: [] };
        rels.push(cur);
        if (rels.length > 3) break;
        continue;
      }
      if (!cur) continue;
      const b = line.match(/^\s*[-*]\s+(.+)$/);
      if (b) cur.items.push(b[1]);
      else if (line.trim() && !cur.summary && !cur.items.length) cur.summary = line.trim();
    }
    const date = (d: string) => {
      const t = new Date(`${d}T12:00:00Z`);
      return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    };
    // a highlight is the bold lead of a changelog line ("**The ending can be finished.**"), or the line itself
    const lead = (s: string) => {
      const m = s.match(/^\*\*(.+?)\*\*/);
      return m ? m[1].replace(/[.:]$/, '') : s.replace(/\*\*/g, '');
    };
    box.innerHTML = rels
      .slice(0, 3)
      .map(
        (r, i) => `<article class="release${i === 0 ? ' latest' : ''}">
          <div class="release-meta"><span class="ver">v${esc(r.version)}</span><span>${esc(date(r.date))}</span></div>
          <h3>${esc(r.title)}</h3>
          ${r.summary ? `<p>${esc(r.summary.replace(/\*\*/g, ''))}</p>` : ''}
          ${i === 0 ? `<ul>${r.items.slice(0, 5).map((it) => `<li>${esc(lead(it))}</li>`).join('')}</ul>` : ''}
        </article>`,
      )
      .join('');
  }
  const v = document.getElementById('foot-version');
  if (v) v.textContent = `Version ${APP_VERSION}`;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

// ── reveal on scroll ─────────────────────────────────────────────────────────────────────────
{
  const els = document.querySelectorAll<HTMLElement>('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            e.target.classList.add('in');
            io.unobserve(e.target);
          }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.06 },
    );
    els.forEach((el) => io.observe(el));
  } else els.forEach((el) => el.classList.add('in'));
}

// ── the nav: a glass bar once you scroll, and the section you're in lit ─────────────────────
{
  const nav = document.getElementById('nav');
  const onScroll = () => nav?.classList.toggle('scrolled', window.scrollY > 24);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  const links = [...document.querySelectorAll<HTMLAnchorElement>('.nav nav a[href^="#"]')];
  const sections = links.map((a) => document.querySelector<HTMLElement>(a.getAttribute('href')!)).filter((x): x is HTMLElement => !!x);
  if ('IntersectionObserver' in window && sections.length) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          for (const a of links) a.classList.toggle('on', a.getAttribute('href') === `#${e.target.id}`);
        }
      },
      { rootMargin: '-45% 0px -50% 0px' },
    );
    sections.forEach((sec) => io.observe(sec));
  }
}

// ── screenshots: any picture on the page opens full size; arrows step through them all ──────────
{
  const lb = document.getElementById('lightbox');
  const shots = [...document.querySelectorAll<HTMLButtonElement>('.shot')];
  if (lb && shots.length) {
    const img = lb.querySelector('img')!;
    const cap = lb.querySelector('figcaption')!;
    const count = lb.querySelector('.lb-count');
    let at = 0;
    let opener: HTMLElement | null = null;
    // while it's open, the page behind it can't take focus or clicks
    const behind = [...document.querySelectorAll<HTMLElement>('#nav, #main, .foot')];
    const label = (b: HTMLButtonElement) => b.closest('figure')?.querySelector('figcaption')?.textContent || b.querySelector('img')!.alt;
    const show = (i: number) => {
      at = (i + shots.length) % shots.length;
      const b = shots[at];
      img.src = b.dataset.full ?? b.querySelector('img')!.src;
      img.alt = b.querySelector('img')!.alt;
      cap.textContent = label(b);
      if (count) count.textContent = `${at + 1} / ${shots.length}`;
      // the next one ahead of time
      const n = shots[(at + 1) % shots.length].dataset.full;
      if (n) new Image().src = n;
    };
    const open = (i: number, from: HTMLElement) => {
      opener = from;
      show(i);
      lb.hidden = false;
      behind.forEach((el) => (el.inert = true));
      document.body.style.overflow = 'hidden';
      lb.querySelector<HTMLButtonElement>('.lb-close')!.focus();
    };
    const close = () => {
      lb.hidden = true;
      behind.forEach((el) => (el.inert = false));
      document.body.style.overflow = '';
      opener?.focus();
    };
    shots.forEach((b, i) => b.addEventListener('click', () => open(i, b)));
    lb.querySelector('.lb-close')!.addEventListener('click', close);
    lb.querySelector('.lb-prev')!.addEventListener('click', () => show(at - 1));
    lb.querySelector('.lb-next')!.addEventListener('click', () => show(at + 1));
    // a click anywhere but the picture and the buttons closes it
    lb.addEventListener('click', (e) => {
      if (!(e.target as Element).closest('img, button')) close();
    });
    // touch: swipe sideways for the next shot (the arrow buttons are hidden on small screens)
    let x0: number | null = null;
    lb.addEventListener('touchstart', (e) => (x0 = e.touches.length === 1 ? e.touches[0].clientX : null), { passive: true });
    lb.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 50) show(at + (dx < 0 ? 1 : -1));
    });
    window.addEventListener('keydown', (e) => {
      if (lb.hidden) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') show(at - 1);
      else if (e.key === 'ArrowRight') show(at + 1);
    });
  }
}

// ── the web game is gone (v0.12): drop what its installable app left in this browser ──────────────
// (public/sw.js replaces the old service worker and removes itself; this covers a visit that comes here first)
if ('serviceWorker' in navigator) {
  void navigator.serviceWorker
    .getRegistrations()
    .then((rs) => rs.forEach((r) => void r.unregister()))
    .catch(() => {});
  if ('caches' in window) void caches.keys().then((ks) => ks.forEach((k) => void caches.delete(k))).catch(() => {});
}
