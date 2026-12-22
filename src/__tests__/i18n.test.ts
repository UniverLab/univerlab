/**
 * Tests for i18n system
 * Using Given-When-Then (GWT) pattern for clear test documentation
 */
import { experiments as registry } from '../lib/experiments';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

describe('i18n system', () => {
  describe('English dictionary', () => {
    it('should have all required top-level sections', () => {
      // Given: The English dictionary is loaded
      // When: We check for required sections
      // Then: All top-level sections should be present
      expect(en).toHaveProperty('meta');
      expect(en).toHaveProperty('nav');
      expect(en).toHaveProperty('footer');
      expect(en).toHaveProperty('common');
      expect(en).toHaveProperty('status');
      expect(en).toHaveProperty('home');
      expect(en).toHaveProperty('experiments');
      expect(en).toHaveProperty('manifesto');
      expect(en).toHaveProperty('cosmos');
      expect(en).toHaveProperty('research');
      expect(en).toHaveProperty('people');
    });

    it('should have meta description', () => {
      // Given: The English dictionary meta section
      // When: We check the description
      // Then: It should be a non-empty string
      expect(en.meta.description).toBeTruthy();
      expect(typeof en.meta.description).toBe('string');
    });

    it('should have navigation items', () => {
      // Given: The English dictionary nav section
      // When: We check for required navigation items
      // Then: All navigation items should be present
      expect(en.nav).toHaveProperty('experiments');
      expect(en.nav).toHaveProperty('manifesto');
      expect(en.nav).toHaveProperty('people');
      expect(en.nav).toHaveProperty('github');
    });

    it('should have status labels', () => {
      // Given: The English dictionary status section
      // When: We check for required status labels
      // Then: All status labels should be present
      expect(en.status).toHaveProperty('active');
      expect(en.status).toHaveProperty('beta');
      expect(en.status).toHaveProperty('research');
    });
  });

  describe('Spanish dictionary', () => {
    it('should have all required top-level sections', () => {
      // Given: The Spanish dictionary is loaded
      // When: We check for required sections
      // Then: All top-level sections should be present
      expect(es).toHaveProperty('meta');
      expect(es).toHaveProperty('nav');
      expect(es).toHaveProperty('footer');
      expect(es).toHaveProperty('common');
      expect(es).toHaveProperty('status');
      expect(es).toHaveProperty('home');
      expect(es).toHaveProperty('experiments');
      expect(es).toHaveProperty('manifesto');
      expect(es).toHaveProperty('cosmos');
      expect(es).toHaveProperty('research');
      expect(es).toHaveProperty('people');
    });
  });

  describe('Dictionary parity', () => {
    it('should have same top-level keys in both languages', () => {
      // Given: English and Spanish dictionaries
      // When: We compare their top-level keys
      const enKeys = Object.keys(en);
      const esKeys = Object.keys(es);
      
      // Then: Both should have identical top-level structure
      expect(enKeys.sort()).toEqual(esKeys.sort());
    });

    it('manifesto keys are present in both languages', () => {
      for (const k of [
        'docStatus', 'docVersion', 'docDate',
        'paperShowcaseBlurb', 'paperDoiLabel',
        'lead', 'dissipativeTitle', 'otherTitle', 'ethicsTitle', 'heuristics',
        'partialTitle', 'provenanceTitle', 'limits', 'practiceTitle', 'toc',
      ]) {
        expect(en.manifesto).toHaveProperty(k);
        expect(es.manifesto).toHaveProperty(k);
      }
      // The deleted sections' copy must not linger in either dictionary.
      for (const gone of [
        'millionYearTestTitle', 'millionYearTestQuestion',
        'millionYearTestAnswer', 'millionYearTestClosing', 'attackLink',
        'transitionTitle', 'transitionBody', 'imperatives', 'pillars', 'purpose',
      ]) {
        expect(en.manifesto).not.toHaveProperty(gone);
        expect(es.manifesto).not.toHaveProperty(gone);
      }
    });

    it('novena gift keys are present and non-empty in both languages', () => {
      // Given: The bilingual gift page copy
      // When: We check the keys the /novena/ pages render
      // Then: Title, heading, blurb, open-button and language note exist
      // in both languages with no empty string
      for (const k of ['title', 'heading', 'blurb', 'open', 'note'] as const) {
        expect(typeof en.novena[k]).toBe('string');
        expect(en.novena[k].length).toBeGreaterThan(0);
        expect(typeof es.novena[k]).toBe('string');
        expect(es.novena[k].length).toBeGreaterThan(0);
      }
      expect(Object.keys(en.novena).sort()).toEqual(Object.keys(es.novena).sort());
    });

    it('should have same experiment IDs in both languages', () => {
      // Given: Experiments sections in both dictionaries
      // When: We compare experiment IDs
      const enExpKeys = Object.keys(en.experiments);
      const esExpKeys = Object.keys(es.experiments);
      
      // Then: Both should have identical experiment IDs
      expect(enExpKeys.sort()).toEqual(esExpKeys.sort());
    });

    it('should have same structure for each experiment', () => {
      // Given: Experiment IDs from English dictionary
      const enExpKeys = Object.keys(en.experiments);
      
      // When: We compare each experiment's structure
      enExpKeys.forEach(expId => {
        const enExp = en.experiments[expId as keyof typeof en.experiments];
        const esExp = es.experiments[expId as keyof typeof es.experiments];
        
        // Then: Both experiments should exist
        expect(enExp).toBeDefined();
        expect(esExp).toBeDefined();
        
        // And: Both should be objects
        expect(typeof enExp).toBe('object');
        expect(typeof esExp).toBe('object');
        
        // And: Both should have same keys
        const enExpKeys = Object.keys(enExp);
        const esExpKeys = Object.keys(esExp);
        expect(enExpKeys.sort()).toEqual(esExpKeys.sort());
      });
    });
  });

  describe('Experiment data validation', () => {
    it('should have required fields for each experiment in both languages', () => {
      // Given: Experiment IDs from English dictionary
      // Archived experiments keep only their registry copy, so the page fields are live-only.
      const archivedIds = new Set<string>(registry.filter((e) => e.status === 'archived').map((e) => e.id));
      const enExpKeys = Object.keys(en.experiments).filter((id) => !archivedIds.has(id));
      
      // When: We check required fields for each experiment
      enExpKeys.forEach(expId => {
        const enExp = en.experiments[expId as keyof typeof en.experiments];
        const esExp = es.experiments[expId as keyof typeof es.experiments];
        
        // Then: Required fields should exist in both languages
        ['need', 'tagline', 'thread', 'koan', 'lede', 'genesis', 'title', 'description'].forEach(field => {
          expect(enExp).toHaveProperty(field);
          expect(esExp).toHaveProperty(field);
          
          const enField = enExp[field as keyof typeof enExp];
          const esField = esExp[field as keyof typeof esExp];
          
          // And: String fields should be non-empty
          if (typeof enField === 'string' && typeof esField === 'string') {
            expect(enField.length).toBeGreaterThan(0);
            expect(esField.length).toBeGreaterThan(0);
          }
        });
        
        // And: Genesis should have required subfields
        expect((enExp as { genesis: object }).genesis).toHaveProperty('kicker');
        expect((enExp as { genesis: object }).genesis).toHaveProperty('title');
        expect((enExp as { genesis: object }).genesis).toHaveProperty('body');
        
        expect((esExp as { genesis: object }).genesis).toHaveProperty('kicker');
        expect((esExp as { genesis: object }).genesis).toHaveProperty('title');
        expect((esExp as { genesis: object }).genesis).toHaveProperty('body');
      });
    });

    it('should not assert equality between English and Spanish title and description', () => {
      // Given: Experiment IDs from English dictionary
      const enExpKeys = Object.keys(en.experiments);
      
      // When/Then: No comparison between en/es title/description — they are
      // written separately on purpose. This test exists to document that
      // decision and prevent accidental enforcement of equivalence.
      enExpKeys.forEach(expId => {
        const enExp = en.experiments[expId as keyof typeof en.experiments];
        const esExp = es.experiments[expId as keyof typeof es.experiments];
        
        // Both should have title and description as strings
        expect(typeof enExp.title).toBe('string');
        expect(typeof esExp.title).toBe('string');
        expect(typeof enExp.description).toBe('string');
        expect(typeof esExp.description).toBe('string');
      });
    });

    it('should fall back to "${name} — UniverLab" when title is omitted', () => {
      // Given: An experiment-like object without a title field
      const exp = { name: 'MyExperiment' as string };
      
      // When: We apply the fallback logic from ExperimentLayout.astro
      const title = (exp as any).title ?? `${exp.name} — UniverLab`;
      
      // Then: It should produce the expected fallback string
      expect(title).toBe('MyExperiment — UniverLab');
    });

    it('should use the supplied title when present', () => {
      // Given: An experiment-like object with a title field
      const exp = { name: 'MyExperiment', title: 'Custom Title — MyExperiment' };
      
      // When: We apply the fallback logic from ExperimentLayout.astro
      const title = exp.title ?? `${exp.name} — UniverLab`;
      
      // Then: It should use the supplied title
      expect(title).toBe('Custom Title — MyExperiment');
    });
  });

  describe('Home section validation', () => {
    it('should have hero section with required fields', () => {
      // Given: Home sections in both dictionaries
      // When: We check hero section structure
      // Then: Required fields should be present in both languages
      expect(en.home.hero).toHaveProperty('title');
      expect(en.home.hero).toHaveProperty('lede');
      expect(en.home.hero).toHaveProperty('tagline');
      expect(en.home.hero).toHaveProperty('senses');
      
      expect(es.home.hero).toHaveProperty('title');
      expect(es.home.hero).toHaveProperty('lede');
      expect(es.home.hero).toHaveProperty('tagline');
      expect(es.home.hero).toHaveProperty('senses');
    });

    it('should have senses array with valid structure', () => {
      // Given: Hero senses arrays in both dictionaries
      // When: We validate the structure
      // Then: Both should be arrays with valid items
      expect(Array.isArray(en.home.hero.senses)).toBe(true);
      expect(Array.isArray(es.home.hero.senses)).toBe(true);
      
      en.home.hero.senses.forEach(sense => {
        expect(sense).toHaveProperty('suffix');
        expect(sense).toHaveProperty('glosses');
        expect(Array.isArray(sense.glosses)).toBe(true);
        expect(sense.glosses.length).toBeGreaterThan(0);
      });

      es.home.hero.senses.forEach(sense => {
        expect(sense).toHaveProperty('suffix');
        expect(sense).toHaveProperty('glosses');
        expect(Array.isArray(sense.glosses)).toBe(true);
        expect(sense.glosses.length).toBeGreaterThan(0);
      });
    });

    it('the home title names AI agents and not CAD', () => {
      // Given: The home meta titles and descriptions in both languages
      // When: We check who they name and how long they are
      // Then: They name AI agents, never CAD, and fit the SEO length bounds
      expect(en.meta.title).toMatch(/AI agents|agentes de IA/);
      expect(es.meta.title).toMatch(/AI agents|agentes de IA/);

      for (const meta of [en.meta, es.meta]) {
        expect(meta.title).not.toContain('CAD');
        expect(meta.description).not.toContain('CAD');
        expect(meta.title.length).toBeLessThanOrEqual(60);
        expect(meta.description.length).toBeGreaterThanOrEqual(120);
        expect(meta.description.length).toBeLessThanOrEqual(160);
      }
    });

    it('home speaks in solo-lab first person, not institutional plural', () => {
      // Given: Every home string plus the meta description in both languages
      const strings: string[] = [];
      const collect = (v: unknown): void => {
        if (typeof v === 'string') strings.push(v);
        else if (Array.isArray(v)) v.forEach(collect);
        else if (v && typeof v === 'object') Object.values(v).forEach(collect);
      };
      collect(en.home);
      collect(es.home);
      collect(en.meta.description);
      collect(es.meta.description);

      // When: We scan for the old institutional-plural voice
      // Then: None of it remains on the home page
      expect(strings.length).toBeGreaterThan(0);
      for (const s of strings) {
        expect(s).not.toMatch(/\bWe build\b/);
        expect(s).not.toContain('Construimos sobre');
        expect(s).not.toContain('The laboratory is guided');
        expect(s).not.toContain('El laboratorio se guía');
      }
    });

    it('home hero and lab overview name the solo workshop', () => {
      // Given: The rewritten home copy in both languages
      // When: We check the solo first-person voice
      // Then: Hero, workbench, lineage, philosophy, directions and closing
      // speak as a one-person lab
      expect(en.home.hero.subtitle).toMatch(/^I build/);
      expect(es.home.hero.subtitle).toMatch(/^Construyo/);
      expect(en.home.hero.subtitle).toContain('Every technology was once frontier knowledge');
      expect(es.home.hero.subtitle).toContain(
        'Toda tecnología fue alguna vez conocimiento de frontera',
      );
      expect(en.home.hero.lede).toContain('my solo one-person lab');
      expect(es.home.hero.lede).toContain('mi taller unipersonal de oficio');
      expect(en.home.hero.ctaExperiments).toContain('the tools I build');
      expect(es.home.hero.ctaExperiments).toContain('lo que construyo');
      expect(en.home.workbench.text).toContain('I run this lab solo');
      expect(es.home.workbench.text).toContain('opero este taller solo');
      expect(en.home.lineage.body).toContain('because I needed them');
      expect(es.home.lineage.body).toContain('porque las necesité');
      expect(en.home.philosophy.body).toContain('I guide this solo lab by');
      expect(es.home.philosophy.body).toContain('Guío este taller por');
      expect(en.home.directions.title).toBe('Where I take the lab.');
      expect(es.home.directions.title).toBe('Hacia dónde llevo el taller.');
      expect(en.home.directions.axis).toContain('where I test it');
      expect(es.home.directions.axis).toContain('donde lo pongo a prueba');
      expect(en.home.closing.body).toContain('I build UniverLab');
      expect(es.home.closing.body).toContain('Mantengo UniverLab');
    });
  });
});