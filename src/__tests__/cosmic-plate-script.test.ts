/**
 * The page script of Plate I (src/scripts/cosmic-plate.ts), run in jsdom over a
 * fixture with the component's hooks: the scenes and captions follow the
 * scroll, the deep-time sentence and counter follow the time phase, the loop
 * runs only while the plate is on screen and the tab is visible, and reduced
 * motion shows the Milky Way and deep time still.
 */
import { mountCosmicPlate } from '../scripts/cosmic-plate';
import { en } from '../i18n/en';
import { E_FIN, SPACE_END } from '../lib/cosmic-plate';

const TEXT = {
  tag: 'en-US',
  space: Array.from({ length: 8 }, (_, i) => [`scene ${i}`, `scale ${i}`]),
  time: en.cosmos.timescales.map(([span, name]) => [name, span]),
  years: en.cosmos.timescales.map(([, , y]) => y),
  phrases: en.cosmos.time.phrases,
  universe: en.cosmos.time.universe,
  reducedSentence: en.cosmos.time.reducedSentence,
  coda: en.cosmos.coda,
  labels: en.cosmos.time.labels,
  counter: en.cosmos.time.counter,
  duration: en.cosmos.time.duration,
};

/** A 2D context that accepts every call the disc makes, and records none. */
const ctxStub = new Proxy({} as Record<string, unknown>, {
  get: (t, k: string) => {
    if (k in t) return t[k];
    if (k === 'createLinearGradient') return () => ({ addColorStop: () => undefined });
    return () => undefined;
  },
  set: (t, k: string, v) => {
    t[k] = v;
    return true;
  },
});

function fixture(payload: string = JSON.stringify(TEXT)): HTMLElement {
  document.body.innerHTML = `
    <figure data-cosmic>
      <div class="cosmic-track"><div class="cosmic-stage">
        <svg class="cosmic-svg">
          ${Array.from({ length: 8 }, (_, i) => `<g class="cs" data-i="${i}" style="${i ? 'opacity:0' : ''}"></g>`).join('')}
        </svg>
        <canvas class="cosmic-cv"></canvas>
        <div class="cosmic-cap"><span class="cap-name">scene 0</span><span class="cap-scale">scale 0</span></div>
        <p class="cosmic-frase"></p>
        <div class="cosmic-reloj"><b></b><span></span></div>
        <p class="cosmic-hint"></p>
      </div></div>
      <div class="cosmic-still" data-cosmic-still hidden>
        <div class="cosmic-stage"><canvas class="cosmic-cv"></canvas></div>
        <p class="cosmic-still-cap"><span class="cosmic-still-name"></span> <span class="cosmic-still-scale"></span></p>
        <p class="cosmic-still-sentence"></p>
      </div>
      <script type="application/json" data-cosmic-captions>${payload}</script>
    </figure>`;
  const size = { width: 800, height: 500, top: 0, left: 0, right: 800, bottom: 500, x: 0, y: 0, toJSON: () => ({}) };
  document.querySelectorAll<HTMLElement>('.cosmic-stage, .cosmic-svg').forEach((el) => {
    el.getBoundingClientRect = () => size as DOMRect;
  });
  return document.querySelector('[data-cosmic]') as HTMLElement;
}

/** Puts the track so that the scroll progress through it is `p`. */
function scrollTo(track: HTMLElement, p: number): void {
  const height = 5000;
  const run = height;
  track.getBoundingClientRect = () => ({ top: -p * run, height, bottom: 0, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON: () => ({}) });
}

let observers: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];
let frames: FrameRequestCallback[] = [];
let reduced = false;

beforeEach(() => {
  observers = [];
  frames = [];
  reduced = false;
  HTMLCanvasElement.prototype.getContext = (() => ctxStub) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  (window as any).IntersectionObserver = class {
    constructor(cb: (e: Array<{ isIntersecting: boolean }>) => void) { observers.push(cb); }
    observe() {}
  };
  window.matchMedia = ((q: string) => ({ matches: reduced && q.includes('reduce') })) as any;
  window.requestAnimationFrame = (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; };
  window.cancelAnimationFrame = () => { frames = []; };
});

afterEach(() => {
  jest.useRealTimers();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

const flush = () => { const run = frames; frames = []; run.forEach((f) => f(0)); };
const onScreen = () => observers.forEach((cb) => cb([{ isIntersecting: true }]));
const scene = (i: number) => document.querySelectorAll<SVGGElement>('.cs')[i];
const text = (sel: string) => document.querySelector(sel)!.textContent;

describe('cosmic plate script', () => {
  it('starts live, on the observer, with the first caption', () => {
    const root = fixture();
    scrollTo(root.querySelector('.cosmic-track')!, 0);
    mountCosmicPlate();
    expect(root.hasAttribute('data-live')).toBe(true);
    expect(Number(scene(0).style.opacity)).toBe(1);
    expect(scene(3).style.visibility).toBe('hidden');
    expect(text('.cap-name')).toBe('scene 0');
    expect(text('.cap-scale')).toBe('scale 0');
  });

  it('pulls back with the scroll, but only while the plate is on screen', () => {
    const root = fixture();
    const track = root.querySelector<HTMLElement>('.cosmic-track')!;
    scrollTo(track, 0);
    mountCosmicPlate();
    scrollTo(track, (3 / SPACE_END) * E_FIN);
    expect(frames).toHaveLength(0);
    onScreen();
    flush();
    expect(Number(scene(3).style.opacity)).toBe(1);
    expect(scene(3).getAttribute('transform')).toBe('scale(1.0000)');
    expect(text('.cap-name')).toBe('scene 3');
    expect(document.querySelector('.cosmic-hint')!.classList.contains('off')).toBe(true);
  });

  it('does not run while the tab is hidden, and resumes when it is shown again', () => {
    const root = fixture();
    scrollTo(root.querySelector('.cosmic-track')!, 0);
    mountCosmicPlate();
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    onScreen();
    expect(frames).toHaveLength(0);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(frames).toHaveLength(1);
  });

  it('gives deep time its sentence, its counter and its caption at the end of the scroll', () => {
    jest.useFakeTimers();
    const root = fixture();
    const track = root.querySelector<HTMLElement>('.cosmic-track')!;
    scrollTo(track, 0);
    mountCosmicPlate();
    scrollTo(track, 0.9);
    onScreen();
    flush();
    jest.advanceTimersByTime(200);
    expect(text('.cosmic-frase')).toMatch(
      /^The universe: five and a half years\. To finish today, you would have started in \w+ \d{4}\.$/,
    );
    expect((document.querySelector('.cosmic-reloj') as HTMLElement).style.opacity).toBe('1');
    expect(text('.cosmic-reloj b')).not.toBe('');
    expect(text('.cap-name')).toBe(TEXT.time[0][0]);
    expect(Number(scene(0).style.opacity)).toBe(0);
  });

  it('writes the deep-time caption again when the scroll comes back to it from the space phase', () => {
    const root = fixture();
    const track = root.querySelector<HTMLElement>('.cosmic-track')!;
    scrollTo(track, 0.9);
    mountCosmicPlate();
    onScreen();
    flush();
    expect(text('.cap-name')).toBe(TEXT.time[0][0]);
    scrollTo(track, 0.1);
    flush();
    expect(text('.cap-name')).toBe('scene 2');
    scrollTo(track, 0.9);
    flush();
    expect(text('.cap-name')).toBe(TEXT.time[0][0]);
  });

  it('shows the sentence of the moment, computed from the position in deep time', () => {
    jest.useFakeTimers();
    const root = fixture();
    const track = root.querySelector<HTMLElement>('.cosmic-track')!;
    scrollTo(track, 0);
    mountCosmicPlate();
    scrollTo(track, 0.5);
    onScreen();
    flush();
    jest.advanceTimersByTime(200);
    expect(text('.cosmic-frase')).toBe('One after another, without a pause.');
    expect(text('.cap-name')).toBe(TEXT.time[5][0]);
  });

  it('shows the Milky Way and deep time, still, under reduced motion', () => {
    reduced = true;
    const root = fixture();
    scrollTo(root.querySelector('.cosmic-track')!, 0);
    mountCosmicPlate();
    expect(root.hasAttribute('data-live')).toBe(false);
    expect(Number(scene(4).style.opacity)).toBe(1);
    expect(text('.cap-name')).toBe('scene 4');
    const still = document.querySelector<HTMLElement>('[data-cosmic-still]')!;
    expect(still.hidden).toBe(false);
    expect(text('.cosmic-still-name')).toBe(TEXT.time[0][0]);
    expect(text('.cosmic-still-sentence')).toBe(
      'If each life lasted one second, the universe would have been going for five and a half years.',
    );
    expect(frames).toHaveLength(0);
  });

  it('runs without its copy, and does nothing without the plate', () => {
    const root = fixture('{oops');
    scrollTo(root.querySelector('.cosmic-track')!, 0);
    expect(() => mountCosmicPlate()).not.toThrow();
    expect(text('.cap-name')).toBe('');
    document.body.innerHTML = '';
    expect(() => mountCosmicPlate()).not.toThrow();
  });

  it('re-reads the page colours when the theme changes', () => {
    const root = fixture();
    scrollTo(root.querySelector('.cosmic-track')!, 0.5);
    mountCosmicPlate();
    expect(() => window.dispatchEvent(new Event('univerlab:themechange'))).not.toThrow();
  });
});
