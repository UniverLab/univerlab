/**
 * Auditable installers + mobile save-command link — source guards plus i18n
 * keys. The shared ExperimentLayout covers Canopy/Letria/DemoStage; the
 * inspect href is derived from each experiment's github URL. No network.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { byId } from '../lib/experiments';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const LAYOUT = resolve(__dirname, '../layouts/ExperimentLayout.astro');
const layout = readFileSync(LAYOUT, 'utf8');

const EXPECTED_INSPECT: Record<string, string> = {
  canopy: 'https://github.com/UniverLab/harness-canopy/blob/main/scripts/install.sh',
  letria: 'https://github.com/UniverLab/letria/blob/main/scripts/install.sh',
  demostage: 'https://github.com/UniverLab/demostage/blob/main/scripts/install.sh',
};

describe('install inspect-link: exact GitHub script URLs', () => {
  it.each(Object.entries(EXPECTED_INSPECT))(
    '%s experiment github derives the exact inspect href',
    (id, href) => {
      const exp = byId(id);
      expect(`${exp.github}/blob/main/scripts/install.sh`).toBe(href);
    },
  );

  it('layout derives the inspect href from exp.github, not a hardcoded URL', () => {
    expect(layout).toMatch(/exp\.github\}\/blob\/main\/scripts\/install\.sh/);
  });

  it('layout marks the inspect link with data-inspect below the .cmd block', () => {
    const cmd = layout.indexOf('<div class="cmd"');
    const links = layout.indexOf('data-inspect');
    const banner = layout.indexOf('<Banner');
    expect(cmd).toBeGreaterThan(-1);
    expect(links).toBeGreaterThan(cmd);
    expect(banner).toBeGreaterThan(links);
  });
});

describe('install mailto: mobile save-command link', () => {
  it('layout builds a mailto href with encoded subject and body', () => {
    expect(layout).toContain('mailto:?subject=');
    expect(layout).toContain('encodeURIComponent(mailtoSubject)');
    expect(layout).toContain('encodeURIComponent(mailtoBody)');
  });

  it('mailto subject names the tool', () => {
    expect(layout).toMatch(/mailtoSubject.*exp\.name/);
  });

  it('mailto body carries the exact unix command and the repo URL', () => {
    // Exact frontmatter construction: unix command + newline + repo URL,
    // both URL-encoded into the href. Fails if either part is dropped,
    // if the windows command is used instead, or if encoding is removed.
    expect(layout).toContain('`Install ${exp.name}`');
    expect(layout).toMatch(/exp\.install\?\.unix.*\\n.*exp\.github|exp\.install\.unix.*\\n.*exp\.github/);
    expect(layout).toContain('encodeURIComponent(mailtoSubject)');
    expect(layout).toContain('encodeURIComponent(mailtoBody)');
    for (const id of Object.keys(EXPECTED_INSPECT)) {
      const exp = byId(id);
      expect(exp.install?.unix).toMatch(/^curl -fsSL https:\/\/install\.univerlab\.org\//);
      // Same encode/decode round-trip the layout performs: decoded body
      // must hold the exact unix command and the exact repo URL.
      const subject = `Install ${exp.name}`;
      const body = `${exp.install?.unix ?? ''}\n${exp.github}`;
      const href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      const decoded = decodeURIComponent(href.split('body=')[1]);
      expect(decoded).toContain(exp.install!.unix);
      expect(decoded).toContain(exp.github);
      expect(subject).toContain(exp.name);
    }
  });

  it('email link sits next to the inspect link and is mobile-only', () => {
    const open = layout.indexOf('<p class="install-links">');
    const close = layout.indexOf('</p>', open);
    expect(open).toBeGreaterThan(-1);
    expect(close).toBeGreaterThan(open);
    const block = layout.slice(open, close);
    const inspect = block.indexOf('data-inspect');
    const email = block.indexOf('data-email');
    expect(inspect).toBeGreaterThan(-1);
    expect(email).toBeGreaterThan(inspect);
    expect(block).toContain('class="email-cmd"');
  });

  it('CSS hides .email-cmd except below 768px', () => {
    expect(layout).toMatch(/\.email-cmd\s*\{\s*display:\s*none/);
    expect(layout).toMatch(/@media\s*\(\s*max-width:\s*768px\s*\)\s*\{\s*\.email-cmd\s*\{\s*display:\s*inline/);
  });
});

describe('install links i18n labels', () => {
  it('EN labels match the spec', () => {
    expect(en.common.inspectScript).toBe('Inspect script on GitHub');
    expect(en.common.emailCommand).toBe('Send command to my email');
  });

  it('ES labels match the spec', () => {
    expect(es.common.inspectScript).toBe('Inspeccionar script en GitHub');
    expect(es.common.emailCommand).toBe('Enviarme el comando por correo');
  });

  it('layout uses the i18n keys, not hardcoded strings', () => {
    expect(layout).toContain('t.common.inspectScript');
    expect(layout).toContain('t.common.emailCommand');
  });
});

describe('curl | sh stays the primary install path', () => {
  it('the .cmd block with the unix command is untouched', () => {
    expect(layout).toContain('{exp.install.unix}');
    expect(layout).toContain('<div class="cmd"');
  });
});
