/**
 * Plate I of /manifesto: the cosmic perspective as a scroll-driven plate
 * (src/components/CosmicPlate.astro, src/lib/cosmic-plate.ts, src/scripts/
 * cosmic-plate.ts, src/scripts/cosmic-disc.ts). The pure camera maths is tested
 * as behaviour; the component contract (no-JS and reduced-motion states, the
 * canvas hidden from readers, the lists as text) is read from the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { en } from '../i18n/en';
import { es } from '../i18n/es';
import {
  ZOOM, SPACE_END, Z_END, E_FIN, rng, progressToZ, sceneScale, sceneOpacity, sceneDepth, captionIndex, scenes,
} from '../lib/cosmic-plate';

const ROOT = resolve(__dirname, '..', '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const view = read('src/views/Manifesto.astro');
const plate = read('src/components/CosmicPlate.astro');
const script = read('src/scripts/cosmic-plate.ts');
const disc = read('src/scripts/cosmic-disc.ts');

describe('cosmic plate camera', () => {
  it('maps the scroll to depth: space in the first share, time in the rest, clamped', () => {
    expect(progressToZ(-1)).toBe(0);
    expect(progressToZ(E_FIN)).toBeCloseTo(SPACE_END, 5);
    expect(progressToZ(1)).toBe(Z_END);
    expect(progressToZ(2)).toBe(Z_END);
  });

  it('eases the scene camera through the first moments of the time phase', () => {
    expect(sceneDepth(E_FIN)).toBeCloseTo(SPACE_END, 5);
    expect(sceneDepth(1)).toBeCloseTo(SPACE_END + 2.6, 5);
  });

  it('shows each scene at scale 1 on its own step and 1/ZOOM one step later', () => {
    expect(sceneScale(3, 3)).toBe(1);
    expect(sceneScale(3, 4)).toBeCloseTo(1 / ZOOM);
    expect(sceneScale(3, 2)).toBeCloseTo(ZOOM);
  });

  it('holds a scene fully on its own step and hides it far from it', () => {
    for (let i = 0; i < SPACE_END; i++) {
      expect(sceneOpacity(i, i)).toBe(1);
      expect(sceneOpacity(i, i + 1.5)).toBe(0);
    }
    expect(sceneOpacity(0, 0)).toBe(1);
    expect(sceneOpacity(4, 2)).toBe(0);
  });

  it('lets the last scene leave last, once deep time has taken the plate', () => {
    expect(sceneOpacity(SPACE_END, SPACE_END)).toBe(1);
    expect(sceneOpacity(SPACE_END, SPACE_END + 1.5)).toBeGreaterThan(0);
    expect(sceneOpacity(SPACE_END, Z_END)).toBe(0);
  });

  it('hands the caption to the dominant scene', () => {
    expect(captionIndex(0)).toBe(0);
    expect(captionIndex(4.5)).toBe(4);
    expect(captionIndex(4.7)).toBe(5);
    expect(captionIndex(99)).toBe(SPACE_END);
  });

  it('draws the same plate on every build', () => {
    const a = rng(7);
    const b = rng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(scenes()).toEqual(scenes());
    expect(scenes()).toHaveLength(SPACE_END + 1);
  });

  it('keeps every stroke hairline at any zoom', () => {
    const markup = scenes().join('');
    const strokes = markup.match(/stroke="currentColor"/g) ?? [];
    const fixed = markup.match(/vector-effect="non-scaling-stroke"/g) ?? [];
    expect(strokes.length).toBeGreaterThan(20);
    expect(fixed.length).toBe(strokes.length);
  });
});

describe('cosmic plate component', () => {
  it('sits in the perspective section after the intro', () => {
    const at = view.indexOf('<section id="perspective"');
    expect(view.indexOf('{c.intro}', at)).toBeGreaterThan(at);
    expect(view.indexOf('<CosmicPlate lang={lang} copy={c} />', at)).toBeGreaterThan(view.indexOf('{c.intro}', at));
  });

  it('draws deep time on a canvas hidden from readers, not with the old ruler', () => {
    expect(plate).toMatch(/<canvas class="cosmic-cv" aria-hidden="true"><\/canvas>/);
    expect(plate).not.toMatch(/class="ct"|timeRule|tm-lens|cosmic-coda/);
    expect(read('src/lib/cosmic-plate.ts')).not.toMatch(/timeRule|timeX|TIME_MARKS_GYR/);
  });

  it('carries the address and deep time as a text legend, the durations beside each span', () => {
    expect(plate).toContain('<figcaption class="cosmic-legend">');
    expect(plate).toMatch(/captions\.map\(\(\[name, scale\]\)/);
    expect(plate).toMatch(/copy\.timescales\.map\(\(\[span, name\], i\)/);
    expect(plate).toMatch(/\{span\} · \{durations\[i\]\}/);
  });

  it('keeps the counter and the sentence out of the live reading', () => {
    expect(plate).toMatch(/<div class="cosmic-reloj" aria-hidden="true">/);
    expect(plate).toMatch(/<p class="cosmic-frase" aria-hidden="true">/);
    expect(plate).not.toMatch(/aria-live|role="status"/);
  });

  it('grows the 960svh track only once the script is live', () => {
    expect(plate).toMatch(/\.cosmic\[data-live\] \.cosmic-track \{ height: 960vh; height: 960svh; \}/);
    expect(script).toContain("root.setAttribute('data-live', '')");
  });

  it('shows the Milky Way and deep time, still, under reduced motion, and only that', () => {
    expect(script).toMatch(/if \(reducedMotion\(\)\) \{\s*paintStill\(\);/);
    expect(script).toMatch(/paintSpace\(STILL_Z, STILL_Z, false\)/);
    expect(script).toMatch(/stillDisc\?\.draw\(ms\.universe \* 1\.03, 1, 0, false, 0\)/);
    expect(plate).toContain('<div class="cosmic-still" data-cosmic-still hidden>');
    expect(plate).toMatch(/<p class="cosmic-still-sentence"><\/p>/);
  });

  it('without JavaScript the plate shows its first scene only, and both lists in full', () => {
    expect(plate).toMatch(/style=\{i === 0 \? undefined : 'opacity:0'\}/);
    expect(plate).toMatch(/\.cosmic:not\(\[data-live\]\) \.cosmic-frase \{ display: none; \}/);
    expect(plate).toMatch(/\{copy\.addressTitle\}/);
    expect(plate).toMatch(/\{copy\.time\.listTitle\}/);
  });

  it('runs the loop only while the plate is on screen and the tab is visible', () => {
    expect(script).toMatch(/const want = \(\) => onScreen && document\.visibilityState === 'visible';/);
    expect(script).toContain("document.addEventListener('visibilitychange', sync);");
    expect(script).toMatch(/new IntersectionObserver\(/);
    expect(script).toMatch(/frame = requestAnimationFrame\(tick\)/);
  });

  it('dots beat on the clock, not on the scroll, and only the dot and its ring move each frame', () => {
    expect(script).toMatch(/disc\?\.draw\(n, en, seg % 1, true, seg \* 0\.01\)/);
    expect(script).toMatch(/entro = now;/);
    expect(script).toMatch(/paintAt\(performance\.now\(\)\)/);
    expect(disc).toMatch(/ctx\.drawImage\(dots, -half \* D, -half \* D\);/);
    expect(disc).toMatch(/ctx\.drawImage\(over, 0, 0\);/);
  });

  it('takes its colours from the page theme, and re-reads them when it changes', () => {
    expect(script).toMatch(/getPropertyValue\(v\)/);
    expect(script).toContain("addEventListener('univerlab:themechange', recolor);");
    expect(script).toMatch(/attributeFilter: \['style', 'class', 'data-bench-theme'\]/);
    expect(script).not.toMatch(/innerHTML/);
  });
});

describe('cosmos dictionary', () => {
  it.each([['en', en], ['es', es]] as const)('%s carries the plate copy', (_l, d) => {
    expect(d.cosmos.timescales).toHaveLength(6);
    expect(d.cosmos.timescales.every(([, , y]) => typeof y === 'number' && y > 0)).toBe(true);
    expect(d.cosmos.address).toHaveLength(7);
    for (const key of ['kicker', 'intro', 'hint', 'us', 'usScale', 'coda', 'addressTitle'] as const) {
      expect(d.cosmos[key].length).toBeGreaterThan(0);
    }
    expect(d.cosmos.time.listTitle.length).toBeGreaterThan(0);
    expect(d.cosmos.time.phrases).toHaveLength(6);
    expect(d.cosmos.time.universe).toContain('{month}');
    expect(d.cosmos.time.reducedSentence).toContain('{age}');
  });

  it('gives the English sentences of the prototype, with numbers and months computed', () => {
    expect(en.cosmos.time.phrases[0]).toBe('Let each life last one second.');
    expect(en.cosmos.time.phrases[5]).toBe('The Earth and the Sun: less than two years.');
    expect(en.cosmos.time.universe).toBe('The universe: {age}. To finish today, you would have started in {month}.');
    expect(en.cosmos.time.labels.species).toBe('our entire species');
    expect(en.cosmos.time.counter.arrived).toBe('since you arrived');
  });

  it('check-i18n parity holds', () => {
    expect(() => execFileSync('node', ['scripts/check-i18n.ts'], { cwd: ROOT, stdio: 'pipe' })).not.toThrow();
  });
});
