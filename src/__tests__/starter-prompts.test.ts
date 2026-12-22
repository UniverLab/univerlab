/**
 * Starter prompts: one copyable AI-agent prompt per installable tool page.
 *
 * Six tools (canopy, letria, gitkit, ghscaff, demostage, facetmedia) ship a
 * "Starter prompt" block near their install command in both languages;
 * astro-denoise and quorum ship none. Copying reports the existing
 * `copy_install` funnel event with `kind: 'prompt'`; a denied clipboard
 * selects the text instead. Reads dist/ with the repo's "run
 * `npm run build` before `npm test`" convention.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

jest.mock('morphicons/element', () => ({
  defineMorphIcon: jest.fn(),
}));

import { starterPromptCopy as enPrompts } from '../i18n/en-starter-prompts';
import { starterPromptCopy as esPrompts } from '../i18n/es-starter-prompts';
import { useStarterPrompts } from '../i18n';
import { bindStarterPromptCopy } from '../lib/starter-prompt-client';

const LAYOUT = readFileSync(
  resolve(__dirname, '..', 'layouts', 'ExperimentLayout.astro'),
  'utf8',
);
const ROOT = resolve(__dirname, '..', '..');

function built(file: string): string {
  const path = join(ROOT, 'dist', file);
  if (!existsSync(path)) {
    throw new Error(`${file} not found in dist/ — run \`npm run build\` before \`npm test\`.`);
  }
  return readFileSync(path, 'utf8');
}

const TOOL_IDS = [
  'canopy',
  'letria',
  'gitkit',
  'ghscaff',
  'demostage',
  'facetmedia',
] as const;

describe('starter-prompt copy: parity across languages', () => {
  it('covers exactly the six installable tools, never quorum or astro-denoise', () => {
    for (const copy of [enPrompts, esPrompts]) {
      expect(Object.keys(copy.prompts).sort()).toEqual([...TOOL_IDS].sort());
      expect(copy.prompts).not.toHaveProperty('quorum');
      expect(copy.prompts).not.toHaveProperty('astro-denoise');
    }
  });

  it('carries the heading, the intro with a {tool} slot, and the guide label', () => {
    expect(enPrompts.heading).toBe('Starter prompt');
    expect(esPrompts.heading).toBe('Prompt de inicio');
    expect(enPrompts.fullGuide).toBe('Full guide');
    expect(esPrompts.fullGuide).toBe('Guía completa');
    for (const copy of [enPrompts, esPrompts]) {
      expect(copy.intro).toContain('{tool}');
    }
    expect(enPrompts.intro).toContain('installs {tool}');
    expect(esPrompts.intro).toContain('instala {tool}');
  });

  it('resolves per language through useStarterPrompts', () => {
    expect(useStarterPrompts('en')).toBe(enPrompts);
    expect(useStarterPrompts('es')).toBe(esPrompts);
  });

  it('gives every tool a non-empty prompt in both languages', () => {
    for (const id of TOOL_IDS) {
      expect(enPrompts.prompts[id].text.length).toBeGreaterThan(100);
      expect(esPrompts.prompts[id].text.length).toBeGreaterThan(100);
    }
  });
});

describe('starter-prompt copy: the Canopy prompt is the published Novena text', () => {
  const CANOPY_ES = `Quiero montar una fábrica de software con agentes usando Canopy
(https://univerlab.org/canopy). Acompáñame un paso a la vez y espera
mi confirmación antes de cada comando que cambie algo en mi equipo.
Si estás en el navegador sin acceso a mi terminal, pregúntame mi
sistema operativo y dame los comandos uno por uno para que yo los
corra y te pegue la salida; cuando tenga un agente de terminal,
avísame para seguir allí desde el paso 2.

1. Revisa mi equipo: sistema operativo, terminal, git y si ya tengo
   un agente de terminal (Claude Code, Codex, Gemini CLI u otro). Si
   no tengo, recomiéndame uno que hoy ofrezca acceso gratuito o de
   prueba y ayúdame a instalarlo y a iniciar sesión. En Windows,
   todo va dentro de WSL.
2. Instala Canopy y corre su configuración guiada:
     curl -fsSL https://install.univerlab.org/canopy | sh
     canopy setup
   Explícame cada pantalla en una o dos frases.
3. En una rama nueva de prueba (nunca directo en main) o en un
   proyecto de ensayo, instala el grafo de inicio:
     canopy graph install adversarial-developer
   Lee su README y configura su compuerta con los comandos de
   formato, lint y pruebas de mi proyecto (si no tiene, crea una
   verificación mínima de que compila o arranca). Pruébala una vez.
4. Pregúntame qué quiero construir primero. Conviértelo en vertical
   slices, cada uno con una sola oración de intención, y
   muéstrame solo las intenciones para que las apruebe o las corrija.
5. Con mi aprobación, crea las specs en Canopy, córrelas en el grafo
   y avísame cuando termine o cuando necesite algo de mí.

Desde el paso 3, antes de cualquier acción con Canopy corre
\`canopy skill\` y sigue lo que indique.`;

  it('matches the spec verbatim in Spanish', () => {
    expect(esPrompts.prompts.canopy.text).toBe(CANOPY_ES);
  });

  it('links the published Novena guide under the Canopy block only', () => {
    const guide = 'https://library.univerlab.org/guias/fabrica-de-software.pdf';
    expect(esPrompts.prompts.canopy.guideUrl).toBe(guide);
    expect(enPrompts.prompts.canopy.guideUrl).toBe(guide);
    for (const id of TOOL_IDS) {
      if (id === 'canopy') continue;
      expect(enPrompts.prompts[id].guideUrl).toBeUndefined();
      expect(esPrompts.prompts[id].guideUrl).toBeUndefined();
    }
  });

  it('carries a faithful English translation with the same install commands', () => {
    const text = enPrompts.prompts.canopy.text;
    expect(text).toContain('https://univerlab.org/canopy');
    expect(text).toContain('curl -fsSL https://install.univerlab.org/canopy | sh');
    expect(text).toContain('canopy setup');
    expect(text).toContain('canopy graph install adversarial-developer');
    expect(text).toContain('`canopy skill`');
  });
});

describe('starter-prompt copy: the other five follow the spec frame', () => {
  const frameEs =
    'Acompáñame un paso a la vez y espera mi confirmación antes de cada comando que cambie algo en mi equipo.';
  const browserEs =
    'Si estás en el navegador sin acceso a mi terminal, dame los comandos uno por uno para que yo los corra y te pegue la salida.';
  const closingEs = 'Al terminar, dime qué hice y qué puedo probar después.';
  const frameEn =
    'wait for my confirmation before each command that changes anything on my machine.';
  const closingEn = "When we're done, tell me what I did and what I can try next.";

  it.each([
    ['letria', 'Letria', 'curl -fsSL https://install.univerlab.org/letria | sh'],
    ['gitkit', 'GitKit', 'curl -fsSL https://install.univerlab.org/gitkit | sh'],
    ['ghscaff', 'ghScaff', 'curl -fsSL https://install.univerlab.org/ghscaff | sh'],
    ['demostage', 'DemoStage', 'curl -fsSL https://install.univerlab.org/demostage | sh'],
    ['facetmedia', 'facetMedia', 'uv tool install facetmedia'],
  ] as const)('frames %s with its own install step', (id, name, install) => {
    const esText = esPrompts.prompts[id].text;
    expect(esText).toContain(`Quiero empezar a usar ${name} (https://univerlab.org/${id})`);
    expect(esText).toContain(frameEs);
    expect(esText).toContain(browserEs);
    expect(esText).toContain(install);
    expect(esText).toContain(closingEs);
    const enText = enPrompts.prompts[id].text;
    expect(enText).toContain(`I want to start using ${name} (https://univerlab.org/${id})`);
    expect(enText).toContain(frameEn);
    expect(enText).toContain(install);
    expect(enText).toContain(closingEn);
  });

  it('keeps each tool’s own CLI steps', () => {
    expect(esPrompts.prompts.letria.text).toContain('letria template list');
    expect(esPrompts.prompts.gitkit.text).toContain('gitkit init');
    expect(esPrompts.prompts.gitkit.text).toContain('gitkit status');
    expect(esPrompts.prompts.ghscaff.text).toContain('ghscaff doctor');
    expect(esPrompts.prompts.demostage.text).toContain('demo capture');
    expect(esPrompts.prompts.demostage.text).toContain('demo export');
    expect(esPrompts.prompts.facetmedia.text).toContain('facet doctor');
    expect(enPrompts.prompts.demostage.text).toContain('demo export');
    expect(enPrompts.prompts.facetmedia.text).toContain('facet doctor');
  });
});

describe('starter-prompt block in ExperimentLayout', () => {
  it('renders inside the install panel, after the install note and before the Banner', () => {
    const install = LAYOUT.indexOf('{exp.install && (');
    const note = LAYOUT.indexOf('<p class="install-note">');
    const block = LAYOUT.indexOf('data-starter-prompt');
    const banner = LAYOUT.indexOf('<Banner');
    expect(install).toBeGreaterThan(-1);
    expect(note).toBeGreaterThan(install);
    expect(block).toBeGreaterThan(note);
    expect(banner).toBeGreaterThan(block);
  });

  it('reuses the install plate’s copy button and keeps the prompt’s line breaks', () => {
    expect(LAYOUT).toContain('data-starter-prompt');
    expect(LAYOUT).toContain('data-tool={id}');
    expect(LAYOUT).toContain('<pre class="starter-pre"><code>{starter.text}</code></pre>');
    expect(LAYOUT).toContain('.starter-pre');
    expect(LAYOUT).toMatch(/\.starter-pre\s*\{[^}]*pre-wrap/);
  });

  it('wires the shared client and reports install copies with kind install', () => {
    expect(LAYOUT).toContain("import { bindStarterPromptCopy } from '../lib/starter-prompt-client'");
    expect(LAYOUT).toContain('bindStarterPromptCopy()');
    expect(LAYOUT).toContain("kind: 'install'");
  });
});

describe('bindStarterPromptCopy', () => {
  function mockFetchOnly(): jest.Mock {
    Object.defineProperty(window.navigator, 'sendBeacon', {
      value: undefined,
      configurable: true,
    });
    const fetchMock = jest.fn(() => Promise.resolve(new Response()));
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true });
    return fetchMock;
  }

  function box(tool: string, text: string): void {
    document.body.innerHTML =
      `<div data-starter-prompt data-tool="${tool}">` +
      `<pre><code>${text}</code></pre>` +
      '<button type="button" class="copy">copy</button></div>';
  }

  const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

  it('copies the whole prompt as plain text, line breaks kept', async () => {
    const text = esPrompts.prompts.gitkit.text;
    box('gitkit', text);
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    mockFetchOnly();
    bindStarterPromptCopy();
    document.querySelector('.copy')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(text);
    expect(writeText.mock.calls[0][0]).toContain('\n');
  });

  it('reports copy_install with kind prompt and the tool id', async () => {
    box('demostage', enPrompts.prompts.demostage.text);
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const fetchMock = mockFetchOnly();
    bindStarterPromptCopy();
    document.querySelector('.copy')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string) as Record<string, string>;
    expect(body['event']).toBe('copy_install');
    expect(body['tool']).toBe('demostage');
    expect(body['kind']).toBe('prompt');
    expect(document.querySelector('.copy')!.classList.contains('done')).toBe(true);
  });

  it('selects the prompt text when the clipboard write fails, with no check', async () => {
    box('letria', esPrompts.prompts.letria.text);
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText: jest.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    });
    mockFetchOnly();
    bindStarterPromptCopy();
    document.querySelector('.copy')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
    expect(window.getSelection()?.toString()).toContain('Quiero empezar a usar Letria');
    expect(document.querySelector('.copy')!.classList.contains('done')).toBe(false);
  });
});

describe('built experiment pages', () => {
  const WITH_BLOCK = [
    'canopy/index.html',
    'es/canopy/index.html',
    'letria/index.html',
    'es/letria/index.html',
    'gitkit/index.html',
    'es/gitkit/index.html',
    'ghscaff/index.html',
    'es/ghscaff/index.html',
    'demostage/index.html',
    'es/demostage/index.html',
    'facetmedia/index.html',
    'es/facetmedia/index.html',
  ];
  const WITHOUT_BLOCK = [
    'quorum/index.html',
    'es/quorum/index.html',
    'astro-denoise/index.html',
    'es/astro-denoise/index.html',
  ];

  it.each(WITH_BLOCK)('shows the starter-prompt block on %s', (file) => {
    const html = built(file);
    expect(html).toContain('data-starter-prompt');
    expect(html).toContain(file.startsWith('es/') ? 'Prompt de inicio' : 'Starter prompt');
  });

  it.each(WITHOUT_BLOCK)('shows no starter-prompt block on %s', (file) => {
    expect(built(file)).not.toContain('data-starter-prompt');
  });

  it('keeps the prompt line breaks in the built Canopy pages', () => {
    for (const file of ['canopy/index.html', 'es/canopy/index.html']) {
      expect(built(file)).toContain('canopy graph install adversarial-developer');
    }
  });

  it('links the full Novena guide under the Canopy block only', () => {
    const guide = 'https://library.univerlab.org/guias/fabrica-de-software.pdf';
    expect(built('canopy/index.html')).toContain(guide);
    expect(built('es/canopy/index.html')).toContain(guide);
    expect(built('letria/index.html')).not.toContain(guide);
    expect(built('es/gitkit/index.html')).not.toContain(guide);
  });
});
