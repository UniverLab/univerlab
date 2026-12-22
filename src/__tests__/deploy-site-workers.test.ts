/**
 * A site release must deploy every deployable worker whose folder changed
 * since the last release tag — announcements, get, status, whatsapp, booking
 * and sign-reminders — each with exactly the secrets and variables its own
 * manual workflow uses. The definitions live once, in deploy-production.yml,
 * which the release (deploy-site.yml) and each manual hotfix workflow call.
 *
 * This runs the `changes` step's own shell body in temp git repos (no tag ->
 * all true; single-worker change -> only that worker true; unrelated change
 * -> all false; shared src/ change -> every importing worker true, via the
 * real scripts/worker-deps.mjs copied into each temp repo), auto-discovers
 * every manual deploy workflow (so a new worker
 * with a deploy workflow but no release coverage fails here), and asserts the
 * shared workflow wires the outputs through to gated steps with one approval,
 * the get wrangler pin, the worker bindings, and a summary that fails the run
 * naming the worker.
 */
import { execFileSync, execSync } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';

const ROOT = resolve(__dirname, '../..');
const WORKFLOWS_DIR = resolve(ROOT, '.github/workflows');
const SITE_WORKFLOW = resolve(WORKFLOWS_DIR, 'deploy-site.yml');
const PRODUCTION_WORKFLOW = resolve(WORKFLOWS_DIR, 'deploy-production.yml');

/** Manual hotfix workflows: every deploy-*.yml except the release, the preview and the shared definition. */
const EXCLUDED = new Set(['deploy-site.yml', 'deploy-preview.yml', 'deploy-production.yml']);

function manualWorkflows(): string[] {
  return readdirSync(WORKFLOWS_DIR)
    .filter((f) => f.startsWith('deploy-') && f.endsWith('.yml') && !EXCLUDED.has(f))
    .sort();
}

/** The `deploy_<key>: true` flag a manual workflow passes to the shared workflow. */
function deployFlag(file: string): string {
  const src = readFileSync(resolve(WORKFLOWS_DIR, file), 'utf8');
  const match = src.match(/^\s+deploy_[a-z_]+: true$/m);
  if (!match) throw new Error(`${file} does not delegate a deploy_<worker>: true flag`);
  return match[0].trim().replace(/: true$/, '');
}

/** Flag key to worker folder: deploy_sign_reminders -> workers/sign-reminders. */
function workerDir(flag: string): string {
  return flag.replace(/^deploy_/, '').replace(/_/g, '-');
}

function readSite(): string {
  return readFileSync(SITE_WORKFLOW, 'utf8');
}

function readProduction(): string {
  return readFileSync(PRODUCTION_WORKFLOW, 'utf8');
}

/** The `changes` step's `run:` body with the YAML indent removed. */
function changesBody(): string {
  const workflow = readSite();
  const chunk = workflow
    .split(/^ {6}- name: /m)
    .find((s) => s.startsWith('Detect worker changes since the last release'));
  if (!chunk) throw new Error('the changes step is missing from deploy-site.yml');
  const body = chunk.slice(chunk.indexOf('run: |') + 'run: |'.length);
  return body
    .split('\n')
    .filter((line) => line.startsWith('          '))
    .map((line) => line.slice(10))
    .join('\n');
}

/** A temp git repo with `files` committed; optionally tagged `tag`. */
function makeRepo(files: Record<string, string>, tag?: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-changes-'));
  execSync('git init -q && git config user.email t@t && git config user.name t', { cwd: dir });
  for (const [name, content] of Object.entries(files)) {
    const file = join(dir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content, 'utf8');
  }
  execSync('git add -A && git commit -qm init', { cwd: dir });
  if (tag) execSync(`git tag ${tag}`, { cwd: dir });
  return dir;
}

function commitFile(dir: string, name: string, content: string): void {
  const file = join(dir, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
  execSync(`git add -A && git commit -qm change`, { cwd: dir });
}

/** Every deployable worker the release loops over. */
const SIX_WORKERS = ['announcements', 'get', 'status', 'whatsapp', 'booking', 'sign-reminders'];

/** Minimal temp-repo files with all six worker src/ dirs present, so the step's dependency scan runs for each one. */
function sixWorkers(extra: Record<string, string> = {}): Record<string, string> {
  const files: Record<string, string> = {};
  for (const w of SIX_WORKERS) files[`workers/${w}/src/index.ts`] = `export const present = 1;\n`;
  return { ...files, ...extra };
}

/** Run the changes step body in `dir`, returning its GITHUB_OUTPUT entries. */
function runChanges(dir: string): Record<string, string> {
  // The step resolves shared files with scripts/worker-deps.mjs, so the temp
  // repo gets the real script (an untracked file never affects the diff).
  const depScript = join(dir, 'scripts', 'worker-deps.mjs');
  mkdirSync(dirname(depScript), { recursive: true });
  writeFileSync(depScript, readFileSync(resolve(ROOT, 'scripts/worker-deps.mjs'), 'utf8'), 'utf8');
  const script = mkdtempSync(join(tmpdir(), 'deploy-changes-run-'));
  const file = join(script, 'step.sh');
  const out = join(script, 'outputs');
  writeFileSync(file, `${changesBody()}\n`, 'utf8');
  try {
    execFileSync('bash', ['-e', '-o', 'pipefail', file], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_OUTPUT: out },
    });
    const entries: Record<string, string> = {};
    for (const line of readFileSync(out, 'utf8').split('\n')) {
      const match = line.match(/^(\w+)=(.*)$/);
      if (match) entries[match[1]] = match[2];
    }
    return entries;
  } finally {
    rmSync(script, { recursive: true, force: true });
  }
}

/** The `- name: <step>` chunk of a workflow source. */
function stepChunk(src: string, name: string): string {
  const chunk = src.split(/^ {6}- name: /m).find((s) => s.startsWith(name));
  if (!chunk) throw new Error(`the ${name} step is missing`);
  return chunk;
}

/** The space-separated worker list in a shell `for w in ...; do` line. */
function loopWorkers(body: string): string[] {
  const match = body.match(/for w in ([^;]+);/);
  if (!match) throw new Error('the `for w in ...;` loop is missing');
  return match[1].trim().split(/\s+/);
}

/** Run the `Report worker deploys` step body with the given env, returning exit code, summary and output. */
function runReport(env: Record<string, string>): { status: number; summary: string; output: string } {
  const chunk = stepChunk(readProduction(), 'Report worker deploys');
  const body = chunk.slice(chunk.indexOf('run: |') + 'run: |'.length)
    .split('\n')
    .filter((line) => line.startsWith('          '))
    .map((line) => line.slice(10))
    .join('\n');
  const dir = mkdtempSync(join(tmpdir(), 'deploy-report-run-'));
  const file = join(dir, 'report.sh');
  const summaryFile = join(dir, 'summary.md');
  writeFileSync(file, `${body}\n`, 'utf8');
  try {
    const output = execFileSync('bash', ['-eo', 'pipefail', file], {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_STEP_SUMMARY: summaryFile, ...env },
    });
    return { status: 0, summary: readFileSync(summaryFile, 'utf8'), output };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return {
      status: e.status ?? 1,
      summary: existsSync(summaryFile) ? readFileSync(summaryFile, 'utf8') : '',
      output: `${e.stdout ?? ''}${e.stderr ?? ''}`,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const ALL_OUTPUTS: Record<string, string> = {
  announcements: 'true',
  get: 'true',
  status: 'true',
  whatsapp: 'true',
  booking: 'true',
  sign_reminders: 'true',
};

describe('deploy-site.yml worker change detection', () => {
  it('deploys every worker when there is no release tag yet', () => {
    const dir = makeRepo(sixWorkers());
    try {
      expect(runChanges(dir)).toEqual(ALL_OUTPUTS);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('deploys only the whatsapp worker when just workers/whatsapp changed', () => {
    const dir = makeRepo(sixWorkers({ 'workers/whatsapp/src/index.ts': 'a' }), 'v1.0.0');
    try {
      commitFile(dir, 'workers/whatsapp/src/index.ts', 'b');
      const outputs = runChanges(dir);
      expect(outputs).toEqual({ ...ALL_OUTPUTS, announcements: 'false', get: 'false', status: 'false', booking: 'false', sign_reminders: 'false' });
      expect(outputs.whatsapp).toBe('true');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('deploys only the sign-reminders worker when just workers/sign-reminders changed', () => {
    const dir = makeRepo(sixWorkers({ 'workers/sign-reminders/src/index.ts': 'a' }), 'v1.0.0');
    try {
      commitFile(dir, 'workers/sign-reminders/src/index.ts', 'b');
      const outputs = runChanges(dir);
      expect(outputs.sign_reminders).toBe('true');
      for (const [key, value] of Object.entries(outputs)) {
        if (key !== 'sign_reminders') expect(value).toBe('false');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips every worker when the change is unrelated', () => {
    const dir = makeRepo(sixWorkers({ 'workers/booking/src/index.ts': 'a' }), 'v1.0.0');
    try {
      commitFile(dir, 'src/pages/index.astro', 'unrelated');
      const outputs = runChanges(dir);
      expect(Object.values(outputs)).toEqual(['false', 'false', 'false', 'false', 'false', 'false']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('deploys a worker when a directly imported src/ file changed', () => {
    const dir = makeRepo(sixWorkers({
      'workers/whatsapp/src/index.ts': `import { en } from '../../../src/i18n/en.ts';\nexport const lang = en;\n`,
      'src/i18n/en.ts': 'export const en = 1;\n',
    }), 'v1.0.0');
    try {
      commitFile(dir, 'src/i18n/en.ts', 'export const en = 2;\n');
      const outputs = runChanges(dir);
      expect(outputs.whatsapp).toBe('true');
      for (const [key, value] of Object.entries(outputs)) {
        if (key !== 'whatsapp') expect(value).toBe('false');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('deploys every worker sharing one directly imported src/ file', () => {
    const usesSpots = `import { spots } from '../../../src/lib/founding-spots.ts';\nexport const left = spots;\n`;
    const dir = makeRepo(sixWorkers({
      'workers/whatsapp/src/uses-spots.ts': usesSpots,
      'workers/announcements/src/index.ts': usesSpots,
      'src/lib/founding-spots.ts': 'export const spots = 70;\n',
    }), 'v1.0.0');
    try {
      commitFile(dir, 'src/lib/founding-spots.ts', 'export const spots = 69;\n');
      const outputs = runChanges(dir);
      expect(outputs.whatsapp).toBe('true');
      expect(outputs.announcements).toBe('true');
      for (const [key, value] of Object.entries(outputs)) {
        if (key !== 'whatsapp' && key !== 'announcements') expect(value).toBe('false');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('deploys a worker when a transitively imported src/ file changed', () => {
    const dir = makeRepo(sixWorkers({
      'workers/sign-reminders/src/index.ts':
        `import { run } from './runner';\nimport type { Cfg } from './config';\nexport const start = (c: Cfg) => run(c);\n`,
      'workers/sign-reminders/src/runner.ts': `export { run } from './steps';\n`,
      'workers/sign-reminders/src/steps.ts':
        `import type { Cfg } from './config';\nimport('./lazy');\nimport { mid } from '../../../src/mid.ts';\nexport const run = (c: Cfg) => mid + c.n;\n`,
      'workers/sign-reminders/src/config.ts': `import './runner';\nexport interface Cfg { n: number }\n`,
      'workers/sign-reminders/src/lazy.ts': 'export const lazy = 1;\n',
      'src/mid.ts': `import { deep } from './deep';\nexport const mid = deep;\n`,
      'src/deep.ts': 'export const deep = 1;\n',
    }), 'v1.0.0');
    try {
      commitFile(dir, 'src/deep.ts', 'export const deep = 2;\n');
      const outputs = runChanges(dir);
      expect(outputs.sign_reminders).toBe('true');
      for (const [key, value] of Object.entries(outputs)) {
        if (key !== 'sign_reminders') expect(value).toBe('false');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ignores commented-out imports when deciding a src/ change', () => {
    const dir = makeRepo(sixWorkers({
      'workers/whatsapp/src/index.ts':
        `// import { ghost } from '../../../src/ghost.ts';\n/* import { ghost } from '../../../src/ghost.ts'; */\nexport const w = 1;\n`,
      'src/ghost.ts': 'export const ghost = 1;\n',
    }), 'v1.0.0');
    try {
      commitFile(dir, 'src/ghost.ts', 'export const ghost = 2;\n');
      const outputs = runChanges(dir);
      expect(Object.values(outputs)).toEqual(['false', 'false', 'false', 'false', 'false', 'false']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ignores import-like text inside strings and keeps comment stripping intact after regex quotes', () => {
    const dir = makeRepo(sixWorkers({
      'workers/whatsapp/src/index.ts': [
        `const esc = (s: string) => s.replace(/"/g, '&quot;').replace(/'/g, '&#39;');`,
        `// import { ghost } from '../../../src/ghost.ts';`,
        `const msg = "loaded from './not-an-import' and import('./also-not')";`,
        `const tpl = \`see from './still-not'\`;`,
        `export { esc, msg, tpl };`,
      ].join('\n') + '\n',
      'src/ghost.ts': 'export const ghost = 1;\n',
    }), 'v1.0.0');
    try {
      commitFile(dir, 'src/ghost.ts', 'export const ghost = 2;\n');
      const outputs = runChanges(dir);
      expect(Object.values(outputs)).toEqual(['false', 'false', 'false', 'false', 'false', 'false']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ignores imports from a worker test folder when deciding a src/ change', () => {
    const dir = makeRepo(sixWorkers({
      'workers/whatsapp/test/helper.ts': `import { en } from '../../../src/i18n/en.ts';\nexport const e = en;\n`,
      'src/i18n/en.ts': 'export const en = 1;\n',
    }), 'v1.0.0');
    try {
      commitFile(dir, 'src/i18n/en.ts', 'export const en = 2;\n');
      const outputs = runChanges(dir);
      expect(Object.values(outputs)).toEqual(['false', 'false', 'false', 'false', 'false', 'false']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('worker-deps.mjs tracks the real shared imports', () => {
  function realDeps(worker: string): string[] {
    const out = execFileSync('node', [resolve(ROOT, 'scripts/worker-deps.mjs'), worker], {
      cwd: ROOT,
      encoding: 'utf8',
    }) as unknown as string;
    return out.split('\n').filter((line) => line.length > 0);
  }

  it('tracks the whatsapp shared files, direct and transitive', () => {
    const deps = realDeps('whatsapp');
    for (const file of [
      'src/i18n/en.ts',
      'src/i18n/es.ts',
      'src/lib/contact-email.ts',
      'src/lib/experiments.ts',
      'src/lib/founding-spots.ts',
      'src/lib/prices.ts',
    ]) {
      expect(deps).toContain(file);
    }
    expect(deps).toEqual([...deps].sort());
  });

  it('tracks the announcements shared file', () => {
    expect(realDeps('announcements')).toEqual(['src/lib/founding-spots.ts']);
  });

  it('tracks the sign-reminders shared files, direct and transitive', () => {
    const deps = realDeps('sign-reminders');
    for (const file of [
      'src/lib/sign/handlers.ts',
      'src/lib/sign/store.ts',
      'src/lib/sign/evidence.ts',
      'src/lib/sign/mail.ts',
      'src/i18n/en.ts',
      'src/i18n/es.ts',
    ]) {
      expect(deps).toContain(file);
    }
  });

  it('reports no shared files for get, status and booking', () => {
    expect(realDeps('get')).toEqual([]);
    expect(realDeps('status')).toEqual([]);
    expect(realDeps('booking')).toEqual([]);
  });

  it('fails on a missing worker and on an unresolvable import', () => {
    expect(() => execFileSync('node', [resolve(ROOT, 'scripts/worker-deps.mjs'), 'nope'], {
      cwd: ROOT,
      stdio: 'pipe',
    })).toThrow();
    const dir = makeRepo(sixWorkers({
      'workers/whatsapp/src/index.ts': `import { x } from './missing';\nexport const w = x;\n`,
    }));
    const target = join(dir, 'scripts', 'worker-deps.mjs');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(resolve(ROOT, 'scripts/worker-deps.mjs'), 'utf8'), 'utf8');
    try {
      expect(() => execFileSync('node', [target, 'whatsapp'], { cwd: dir, stdio: 'pipe' })).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('every manual worker workflow is covered by the site release', () => {
  it('discovers the six worker workflows', () => {
    expect(manualWorkflows()).toEqual([
      'deploy-announcements.yml',
      'deploy-booking.yml',
      'deploy-sign-reminders.yml',
      'deploy-status.yml',
      'deploy-whatsapp.yml',
      'deploy-worker.yml',
    ]);
  });

  it('covers each discovered worker in the release change detection', () => {
    const workers = loopWorkers(changesBody());
    for (const file of manualWorkflows()) {
      expect(workers).toContain(workerDir(deployFlag(file)));
    }
  });

  it('declares a deploy input and gated steps for each discovered worker', () => {
    const production = readProduction();
    for (const file of manualWorkflows()) {
      const flag = deployFlag(file);
      const dir = workerDir(flag);
      expect(production).toContain(`${flag}:`);
      expect(production).toContain(`workingDirectory: univerlab/workers/${dir}`);
    }
  });

  it('passes every discovered worker flag from the release deploy job', () => {
    const site = readSite();
    for (const file of manualWorkflows()) {
      expect(site).toContain(`${deployFlag(file)}:`);
    }
  });
});

describe('manual workflows delegate without local deploy definitions', () => {
  it.each(manualWorkflows())('%s calls the shared workflow with secrets inherited', (file) => {
    const src = readFileSync(resolve(WORKFLOWS_DIR, file), 'utf8');
    expect(src).toContain('uses: ./.github/workflows/deploy-production.yml');
    expect(src).toContain('secrets: inherit');
    expect(src).toContain('workflow_dispatch');
  });

  it.each(manualWorkflows())('%s defines no wrangler deploy of its own', (file) => {
    const src = readFileSync(resolve(WORKFLOWS_DIR, file), 'utf8');
    expect(src).not.toContain('wrangler-action');
    expect(src).not.toMatch(/^\s*secrets: \|/m);
    expect(src).not.toMatch(/^\s*vars: \|/m);
  });

  it.each(manualWorkflows())('%s keeps CI, the main guard and the production approval', (file) => {
    const src = readFileSync(resolve(WORKFLOWS_DIR, file), 'utf8');
    expect(src).toContain('uses: ./.github/workflows/ci.yml');
    expect(src).toContain('needs: ci');
    expect(src).toContain(`github.ref == 'refs/heads/main'`);
  });
});

describe('deploy-production.yml release guards', () => {
  it('stays behind the production environment and runs only from main', () => {
    const production = readProduction();
    expect(production).toContain('environment: production');
    expect(production).toContain(`if: github.ref == 'refs/heads/main'`);
  });

  it('uses an IndexNow key the site really serves', () => {
    // The step only warns when the key file is missing, so a wrong key would
    // stop every notification without failing a deploy.
    const key = readProduction().match(/^\s+INDEXNOW_KEY: (\S+)$/m)?.[1] ?? '';
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(readFileSync(resolve(ROOT, 'public', `${key}.txt`), 'utf8').trim()).toBe(key);
  });

  it('keeps the release workflow_dispatch only with no push trigger', () => {
    const site = readSite();
    expect(site).toContain('workflow_dispatch:');
    expect(site).not.toMatch(/^\s*push:/m);
  });

  it('pins only the get worker to a wrangler version', () => {
    const production = readProduction();
    expect(stepChunk(production, 'Deploy the get worker')).toContain(`wranglerVersion: '4.111.0'`);
    for (const name of [
      'Deploy the announcements worker',
      'Deploy the status worker',
      'Deploy the whatsapp worker',
      'Deploy the booking worker',
      'Deploy the sign-reminders worker',
    ]) {
      expect(stepChunk(production, name)).not.toContain('wranglerVersion');
    }
  });

  it('deploys get with no setup step', () => {
    const production = readProduction();
    expect(production).not.toContain('setup_get');
  });

  it('guards each worker deploy on its setup outcome and keeps going on failure', () => {
    const production = readProduction();
    for (const flag of ['deploy_announcements', 'deploy_status', 'deploy_whatsapp', 'deploy_booking', 'deploy_sign_reminders']) {
      const setup = stepChunk(production, `Set up the ${flag.replace(/^deploy_/, '').replace(/_/g, '-')} worker`);
      expect(setup).toContain(`if: inputs.${flag} == true`);
      expect(setup).toContain('continue-on-error: true');
    }
    for (const [flag, setup] of [
      ['deploy_announcements', 'setup_announcements'],
      ['deploy_status', 'setup_status'],
      ['deploy_whatsapp', 'setup_whatsapp'],
      ['deploy_booking', 'setup_booking'],
      ['deploy_sign_reminders', 'setup_sign_reminders'],
    ]) {
      const deploy = stepChunk(production, `Deploy the ${flag.replace(/^deploy_/, '').replace(/_/g, '-')} worker`);
      expect(deploy).toContain(`inputs.${flag} == true && steps.${setup}.outcome == 'success'`);
      expect(deploy).toContain('continue-on-error: true');
    }
  });
});

describe('deploy-production.yml worker bindings', () => {
  it('deploys whatsapp with its secrets, vars and renames', () => {
    const deploy = stepChunk(readProduction(), 'Deploy the whatsapp worker');
    for (const name of ['WA_APP_SECRET', 'WA_VERIFY_TOKEN', 'WA_ACCESS_TOKEN', 'WA_CONTACTS_SECRET', 'WA_USAGE_SECRET', 'OPERATOR_PHONE', 'INTERNAL_CALL_SECRET', 'META_API_KEY', 'RESEND_API_KEY', 'OPERATOR_EMAIL']) {
      expect(deploy).toContain(name);
    }
    expect(deploy).toContain('${{ secrets.BOOKING_INTERNAL_CALL_SECRET }}');
    expect(deploy).toContain('${{ vars.WA_TEXT_MODEL }}');
    expect(deploy).toContain('${{ vars.WA_GUARD_CONFIG }}');
    expect(deploy).toContain('${{ secrets.WA_CONTACTS_SECRET }}');
    expect(deploy).toContain('${{ secrets.WA_USAGE_SECRET }}');
  });

  it('documents both admin-view secrets in the whatsapp README', () => {
    const readme = readFileSync(resolve(ROOT, 'workers/whatsapp/README.md'), 'utf8');
    for (const name of ['WA_CONTACTS_SECRET', 'WA_USAGE_SECRET', 'WA_API_URL']) {
      expect(readme).toContain(name);
    }
  });

  it('deploys booking with its secrets, vars and renames', () => {
    const deploy = stepChunk(readProduction(), 'Deploy the booking worker');
    for (const name of ['GOOGLE_CLIENT_ID', 'GOOGLE_REFRESH_TOKEN', 'TURNSTILE_SECRET', 'INTERNAL_CALL_SECRET', 'SIGN_BOOKING_SECRET']) {
      expect(deploy).toContain(name);
    }
    expect(deploy).toContain('${{ secrets.BOOKING_INTERNAL_CALL_SECRET }}');
    expect(deploy).toContain('${{ vars.BOOKING_CALENDAR_ID }}');
    expect(deploy).toContain('${{ vars.BOOKING_CONFIG_JSON }}');
  });

  it('installs the site dependencies before the sign-reminders worker setup', () => {
    const setup = stepChunk(readProduction(), 'Set up the sign-reminders worker');
    expect(setup).toContain('[ -d node_modules ] || npm ci');
    const deploy = stepChunk(readProduction(), 'Deploy the sign-reminders worker');
    expect(deploy).toContain('RESEND_API_KEY');
  });
});

describe('deploy-production.yml run summary', () => {
  const report = () => stepChunk(readProduction(), 'Report worker deploys');

  it('lists every discovered worker as deployed or unchanged', () => {
    const chunk = report();
    expect(chunk).toContain('if: always()');
    expect(chunk).toContain('$GITHUB_STEP_SUMMARY');
    const workers = loopWorkers(chunk);
    for (const file of manualWorkflows()) {
      expect(workers).toContain(workerDir(deployFlag(file)));
    }

    const res = runReport({
      WANT_ANNOUNCEMENTS: 'false',
      WANT_GET: 'false',
      WANT_STATUS: 'false',
      WANT_WHATSAPP: 'true',
      SETUP_WHATSAPP: 'success',
      DEPLOY_WHATSAPP: 'success',
      WANT_BOOKING: 'false',
      WANT_SIGN_REMINDERS: 'true',
      SETUP_SIGN_REMINDERS: 'success',
      DEPLOY_SIGN_REMINDERS: 'success',
    });
    expect(res.status).toBe(0);
    expect(res.summary).toContain('- announcements: unchanged');
    expect(res.summary).toContain('- get: unchanged');
    expect(res.summary).toContain('- status: unchanged');
    expect(res.summary).toContain('- whatsapp: deployed');
    expect(res.summary).toContain('- booking: unchanged');
    expect(res.summary).toContain('- sign-reminders: deployed');
  });

  it('fails the run naming the failed worker while reporting the rest', () => {
    const res = runReport({
      WANT_ANNOUNCEMENTS: 'false',
      WANT_GET: 'true',
      DEPLOY_GET: 'success',
      WANT_STATUS: 'false',
      WANT_WHATSAPP: 'true',
      SETUP_WHATSAPP: 'failure',
      DEPLOY_WHATSAPP: 'skipped',
      WANT_BOOKING: 'true',
      SETUP_BOOKING: 'success',
      DEPLOY_BOOKING: 'failure',
      WANT_SIGN_REMINDERS: 'false',
    });
    expect(res.status).toBe(1);
    expect(res.summary).toContain('- get: deployed');
    expect(res.summary).toContain('- whatsapp: skipped (setup failure)');
    expect(res.summary).toContain('- booking: failed');
    expect(res.output).toMatch(/::error::Worker deploys failed:.*whatsapp\(setup\).*booking/);
  });

  it('fails the run when get fails without a setup step', () => {
    const res = runReport({
      WANT_ANNOUNCEMENTS: 'false',
      WANT_GET: 'true',
      DEPLOY_GET: 'failure',
      WANT_STATUS: 'false',
      WANT_WHATSAPP: 'false',
      WANT_BOOKING: 'false',
      WANT_SIGN_REMINDERS: 'false',
    });
    expect(res.status).toBe(1);
    expect(res.summary).toContain('- get: failed');
    expect(res.output).toContain('::error::Worker deploys failed: get');
  });

  it('prints no secret or variable values', () => {
    const chunk = report();
    expect(chunk).not.toContain('secrets.');
    expect(chunk).not.toContain('vars.');
  });
});

describe('deploy-site.yml release shape', () => {
  it('exposes every worker result as a version job output', () => {
    const site = readSite();
    for (const file of manualWorkflows()) {
      const key = deployFlag(file).replace(/^deploy_/, '');
      expect(site).toContain(`${key}: \${{ steps.changes.outputs.${key} }}`);
    }
  });

  it('creates the release tag after the shared deploy finishes', () => {
    const site = readSite();
    expect(site).toContain('needs: [version, deploy]');
    expect(site).toContain('Create and push tag');
    expect(site).toContain('contents: write');
  });

  it('leaves a hotfix comment naming the shared workflow', () => {
    expect(readSite()).toContain('deploy-production.yml');
    for (const file of manualWorkflows()) {
      expect(readFileSync(resolve(WORKFLOWS_DIR, file), 'utf8')).toContain('deploy-production.yml');
    }
    expect(existsSync(PRODUCTION_WORKFLOW)).toBe(true);
  });
});
