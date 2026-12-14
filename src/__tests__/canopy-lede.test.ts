import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

describe('canopy lede', () => {
  it('leads with the graph engine and the deterministic gates in both languages', () => {
    expect(en.experiments.canopy.lede.startsWith('AI coding agents write code nobody is watching.')).toBe(true);
    expect(en.experiments.canopy.lede).toContain('graph');
    expect(en.experiments.canopy.lede).toContain('gates');
    expect(en.experiments.canopy.lede).not.toContain('daemon');
    expect(en.experiments.canopy.lede.toLowerCase()).not.toContain('webrtc');
    expect(es.experiments.canopy.lede.startsWith('Los agentes de IA escriben código')).toBe(true);
    expect(es.experiments.canopy.lede).toContain('grafo');
    expect(es.experiments.canopy.lede).toContain('puertas');
    expect(es.experiments.canopy.lede).not.toContain('daemon');
    expect(es.experiments.canopy.lede.toLowerCase()).not.toContain('webrtc');
  });

  it('the koan is the same single hook in both languages', () => {
    expect(en.experiments.canopy.koan).toBe('No change ships without passing the gates.');
    expect(es.experiments.canopy.koan).toBe('Ningún cambio se publica sin pasar las puertas.');
  });

  it('keeps remote, memory, scheduling and the catalogue as secondary sections below the hook', () => {
    // Demoted, not deleted: the secondary capabilities live further down the page.
    for (const lang of [en, es]) {
      const c = lang.experiments.canopy;
      expect(c.remote.cols.join(' ')).toMatch(/WebRTC/i);
      expect(c.graphs.cols.join(' ')).toMatch(/emor/); // Memory / Memoria
      expect(c.catalogue.explore.length).toBeGreaterThan(0);
      // Gates stay ordered first: the engine section leads with pass/fail routing.
      expect(c.layer.cols[0].join(' ')).toMatch(/pass|fail/i);
      expect(c.layer.cols).toHaveLength(3);
      expect(c.remote.cols).toHaveLength(3);
    }
  });

  it('how it is built moved to its own key', () => {
    expect(en.experiments.canopy.how).toContain('graph engine');
    expect(en.experiments.canopy.how).toContain('<strong>');
    expect(es.experiments.canopy.how).toContain('motor de grafos');
    expect(es.experiments.canopy.how).toContain('<strong>');
  });

  it('the page prints how after the hero', () => {
    const text = readFileSync(resolve(process.cwd(), 'src/views/experiments/Canopy.astro'), 'utf8');
    const slot = text.indexOf('slot="before-genesis"');
    const how = text.indexOf('set:html={e.how}');
    const kicker = text.indexOf('class="mono-kicker"');
    expect(slot).toBeGreaterThanOrEqual(0);
    expect(how).toBeGreaterThan(slot);
    expect(kicker).toBeGreaterThan(how);
  });
});
