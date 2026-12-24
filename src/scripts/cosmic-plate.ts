// Drives Plate I (src/components/CosmicPlate.astro) from the scroll, as the
// approved prototype does: the first share of the scroll pulls back through
// the eight space scenes (SVG, scale and opacity only); the rest is deep time,
// drawn on a canvas (src/scripts/cosmic-disc.ts). The dot beats with the clock,
// never with the scroll. The loop runs only while the plate is on screen and
// the tab is visible. Reduced motion draws nothing moving: the Milky Way, and
// below it the whole of deep time, still. Without JavaScript the plate shows
// its first scene and the two lists carry everything.
import {
  E_FIN,
  SPACE_END,
  captionIndex,
  progressToZ,
  sceneDepth,
  sceneOpacity,
  sceneScale,
  VIEW,
} from '../lib/cosmic-plate';
import {
  durationText,
  fill,
  fmt,
  livesAt,
  milestones,
  monthOfStart,
  deepTimeProgress,
  phraseIndex,
  smooth,
  YEARS_PER_LIFE,
  type DurationWords,
  type Milestones,
} from '../lib/cosmic-time';
import { createDisc, type Disc, type DiscColors, type DiscLabels } from './cosmic-disc';

/** The copy the component hands over, as JSON (see CosmicPlate.astro). */
export interface PlateText {
  tag: string;
  space: [string, string][];
  time: [string, string][];
  years: number[];
  phrases: string[];
  universe: string;
  reducedSentence: string;
  coda: string;
  labels: DiscLabels;
  counter: { lives: string; life: string; million: string; arrived: string };
  duration: DurationWords;
}

/** The scene the reduced-motion plate holds: the Milky Way. */
const STILL_Z = 4;
/** Caption of deep time for each phase of the scroll (index into text.time). */
const timeCaption = (p: number) => (p < 0.2 ? 5 : p < 0.55 ? 4 : p < 0.685 ? 3 : p < 0.76 ? 1 : p < 0.9 ? 0 : 5);
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function mountCosmicPlate(): void {
  const root = document.querySelector<HTMLElement>('[data-cosmic]');
  if (!root) return;
  const track = root.querySelector<HTMLElement>('.cosmic-track');
  const stage = root.querySelector<HTMLElement>('.cosmic-stage');
  const svg = root.querySelector<SVGSVGElement>('.cosmic-svg');
  const scenes = Array.from(root.querySelectorAll<SVGGElement>('.cs'));
  const canvas = root.querySelector<HTMLCanvasElement>('.cosmic-cv');
  const name = root.querySelector<HTMLElement>('.cap-name');
  const scale = root.querySelector<HTMLElement>('.cap-scale');
  const frase = root.querySelector<HTMLElement>('.cosmic-frase');
  const counter = root.querySelector<HTMLElement>('.cosmic-reloj');
  const counterN = counter?.querySelector<HTMLElement>('b') ?? null;
  const counterT = counter?.querySelector<HTMLElement>('span') ?? null;
  const hint = root.querySelector<HTMLElement>('.cosmic-hint');
  const still = root.querySelector<HTMLElement>('[data-cosmic-still]');
  const stillCanvas = still?.querySelector<HTMLCanvasElement>('.cosmic-cv') ?? null;
  const stillName = still?.querySelector<HTMLElement>('.cosmic-still-name') ?? null;
  const stillScale = still?.querySelector<HTMLElement>('.cosmic-still-scale') ?? null;
  const stillSentence = still?.querySelector<HTMLElement>('.cosmic-still-sentence') ?? null;
  if (!track || !stage || !name || !scale) return;

  let text: PlateText | null = null;
  try {
    text = JSON.parse(root.querySelector('[data-cosmic-captions]')?.textContent || 'null');
  } catch (e) {
    // Without the copy the space phase still runs; the deep-time phase waits.
  }
  const ms: Milestones | null =
    text && Array.isArray(text.years) && text.years.length === 6 ? milestones(text.years) : null;
  const tag = text?.tag ?? 'en-US';

  // Space: the scenes, and the caption of the dominant one.
  let shownSpace = -1;
  const paintSpace = (zz: number, z: number, inTime: boolean) => {
    scenes.forEach((g, i) => {
      const o = sceneOpacity(i, zz);
      g.style.opacity = o.toFixed(3);
      g.style.visibility = o > 0.001 ? 'visible' : 'hidden';
      if (o > 0.001) g.setAttribute('transform', `scale(${sceneScale(i, zz).toPrecision(5)})`);
    });
    hint?.classList.toggle('off', z > 0.25);
    if (inTime) return;
    // Leaving deep time: the next return to it must write its caption again.
    shownCap = -1;
    const idx = captionIndex(z);
    if (idx === shownSpace) return;
    shownSpace = idx;
    const c = text?.space[idx];
    name.textContent = c ? c[0] : '';
    scale.textContent = c ? c[1] : '';
  };

  // Narrow (portrait) plates crop the scenes instead of shrinking them.
  const fitSvg = () => {
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    const narrow = r.width < r.height * 1.2;
    svg.setAttribute('preserveAspectRatio', narrow ? 'xMidYMid slice' : 'xMidYMid meet');
  };

  // Colours of the page's own theme (day and night), re-read when it changes.
  const readColors = (): DiscColors => {
    const cs = getComputedStyle(document.documentElement);
    const pick = (v: string, fb: string) => cs.getPropertyValue(v).trim() || fb;
    return { ink: pick('--ink', '#1d1510'), accent: pick('--accent', '#87222c'), bg: pick('--bg', '#f4f0ea') };
  };
  const family = () => (name ? getComputedStyle(name).fontFamily : 'serif');

  const disc: Disc | null =
    ms && text && canvas ? createDisc(canvas, { milestones: ms, labels: text.labels, family }) : null;
  const stillDisc: Disc | null =
    ms && text && stillCanvas ? createDisc(stillCanvas, { milestones: ms, labels: text.labels, family }) : null;
  disc?.setColors(readColors());
  stillDisc?.setColors(readColors());

  const sizeCanvas = (c: HTMLCanvasElement | null, d: Disc | null) => {
    if (!c || !d) return;
    const r = c.parentElement?.getBoundingClientRect() ?? stage.getBoundingClientRect();
    d.resize(r.width, r.height, Math.min(2.5, devicePixelRatio || 1));
  };

  // The deep-time sentences and the counter, from the scroll position.
  let entro = 0;
  let shownPhrase = '';
  let shownCap = -1;
  let phraseTimer = 0;
  const monthNow = text && ms ? monthOfStart(Date.now(), text.years[0] / YEARS_PER_LIFE, tag) : '';
  const paintTime = (prog: number, now: number) => {
    if (!text || !ms) return;
    const en = smooth(E_FIN + 0.022, E_FIN + 0.05, prog);
    if (en > 0 && !entro) entro = now;
    const t = prog > E_FIN + 0.004;
    const p = deepTimeProgress(prog, E_FIN);
    const n = livesAt(p, ms);
    const seg = entro ? (now - entro) / 1000 : 0;
    disc?.draw(n, en, seg % 1, true, seg * 0.01);

    // The sentence: phrases 0…5, the universe's line (6), blank (7), the coda (8).
    const k = phraseIndex(p);
    const phraseText = !t || en < 0.5
      ? ''
      : k === 6
        ? fill(text.universe, { age: durationText(text.years[0] / YEARS_PER_LIFE, text.duration, tag), month: monthNow })
        : k === 7
          ? ''
          : k === 8
            ? text.coda
            : fill(text.phrases[k], { life: durationText(text.years[3] / YEARS_PER_LIFE, text.duration, tag) });
    if (frase && frase.dataset.t !== phraseText) {
      frase.dataset.t = phraseText;
      frase.style.opacity = '0';
      clearTimeout(phraseTimer);
      phraseTimer = window.setTimeout(() => {
        if (frase) frase.textContent = phraseText;
        if (frase) frase.style.opacity = phraseText ? '1' : '0';
      }, reducedMotion() ? 0 : 140);
    }

    // The counter: the seconds lived in deep time, then the lives since arrival.
    if (counter) counter.style.opacity = t && en > 0.5 ? '1' : '0';
    if (t && counterN && counterT) {
      const fin = p > 0.945 || p < 0.12;
      const v = fin ? Math.max(1, Math.floor(seg) + 1) : Math.min(n / (n > 1e8 ? 1.03 : n > 5e4 ? 1.12 : 1.08), ms.universe);
      counterN.textContent = fin
        ? `${fmt(v, tag)} ${v > 1 ? text.counter.lives : text.counter.life}`
        : durationText(v, text.duration, tag);
      counterT.textContent = fin
        ? text.counter.arrived
        : v < 1e6
          ? `${fmt(v, tag)} ${text.counter.lives}`
          : `${(Math.round(v / 1e5) / 10).toLocaleString(tag)} ${text.counter.million}`;
    }

    // The caption: the space scene while the pull-back lasts, then deep time.
    if (t) {
      const c = timeCaption(p);
      if (c !== shownCap) {
        shownCap = c;
        shownSpace = -1;
        name.textContent = text.time[c][0];
        scale.textContent = text.time[c][1];
      }
    }
  };

  /** Lays out the plate for the current size (both canvases and the SVG). */
  const fit = () => {
    fitSvg();
    sizeCanvas(canvas, disc);
  };

  const paintAt = (now: number) => {
    const r = track.getBoundingClientRect();
    const top = parseFloat(getComputedStyle(stage).top) || 0;
    const run = r.height - stage.offsetHeight;
    const prog = run > 0 ? Math.max(0, Math.min(1, (top - r.top) / run)) : 0;
    const z = progressToZ(prog);
    const inTime = prog > E_FIN + 0.004;
    paintSpace(sceneDepth(prog), z, inTime);
    paintTime(prog, now);
  };

  // Reduced motion: the Milky Way, and under it deep time whole and still.
  const paintStill = () => {
    if (!text || !ms) return;
    paintSpace(STILL_Z, STILL_Z, false);
    if (still) still.hidden = false;
    if (stillName) stillName.textContent = text.time[0][0];
    if (stillScale) stillScale.textContent = text.time[0][1];
    if (stillSentence) {
      stillSentence.textContent = fill(text.reducedSentence, {
        age: durationText(text.years[0] / YEARS_PER_LIFE, text.duration, tag),
      });
    }
    sizeCanvas(stillCanvas, stillDisc);
    stillDisc?.draw(ms.universe * 1.03, 1, 0, false, 0);
  };

  fit();
  if (reducedMotion()) {
    paintStill();
    addEventListener('resize', () => {
      fit();
      paintStill();
    });
    return;
  }

  root.setAttribute('data-live', '');
  // Runs only while the plate is on screen and the tab is visible.
  let onScreen = false;
  let frame = 0;
  const want = () => onScreen && document.visibilityState === 'visible';
  const tick = () => {
    frame = 0;
    if (!want()) return;
    paintAt(performance.now());
    frame = requestAnimationFrame(tick);
  };
  const sync = () => {
    if (want() && !frame) frame = requestAnimationFrame(tick);
    else if (!want() && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };
  new IntersectionObserver((entries) => {
    onScreen = entries.some((e) => e.isIntersecting);
    sync();
  }).observe(track);
  document.addEventListener('visibilitychange', sync);

  // A theme change (day, night, or the sky's own turn) re-reads the colours.
  const recolor = () => {
    disc?.setColors(readColors());
    stillDisc?.setColors(readColors());
    if (!frame) paintAt(performance.now());
  };
  addEventListener('univerlab:themechange', recolor);
  new MutationObserver(recolor).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style', 'class', 'data-bench-theme'],
  });

  addEventListener('resize', () => {
    fit();
    paintAt(performance.now());
  });
  fit();
  paintAt(performance.now());
  sync();
}
