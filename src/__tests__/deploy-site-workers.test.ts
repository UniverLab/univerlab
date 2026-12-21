/**
 * deploy-site.yml releases must deploy the status worker the same way they
 * deploy the announcements and get workers: the `changes` step detects
 * workers/status since the last release tag, and the `deploy` job has gated
 * setup + deploy steps for it. deploy-status.yml stays the hotfix path.
 *
 * This runs the step's own shell body in temp git repos (no tag -> all true;
 * status-only change -> only status true; unrelated change -> status false),
 * and asserts the workflow YAML wires the output through to gated steps.
 */
import { execFileSync, execSync } from 'child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';

const ROOT = resolve(__dirname, '../..');
const SITE_WORKFLOW = resolve(ROOT, '.github/workflows/deploy-site.yml');
const STATUS_WORKFLOW = resolve(ROOT, '.github/workflows/deploy-status.yml');

function readWorkflow(): string {
  return readFileSync(SITE_WORKFLOW, 'utf8');
}

/** The `changes` step's `run:` body with the YAML indent removed. */
function changesBody(): string {
  const workflow = readWorkflow();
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

/** Run the changes step body in `dir`, returning its GITHUB_OUTPUT entries. */
function runChanges(dir: string): Record<string, string> {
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

/** The `- name: <step>` chunk of deploy-site.yml. */
function stepChunk(name: string): string {
  const chunk = readWorkflow()
    .split(/^ {6}- name: /m)
    .find((s) => s.startsWith(name));
  if (!chunk) throw new Error(`the ${name} step is missing from deploy-site.yml`);
  return chunk;
}

describe('deploy-site.yml status worker detection', () => {
  it('deploys every worker when there is no release tag yet', () => {
    const dir = makeRepo({ 'workers/status/src/index.ts': 'x' });
    try {
      const outputs = runChanges(dir);
      expect(outputs).toEqual({ announcements: 'true', get: 'true', status: 'true' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('deploys only the status worker when just workers/status changed', () => {
    const dir = makeRepo({ 'workers/status/src/index.ts': 'a' }, 'v1.0.0');
    try {
      commitFile(dir, 'workers/status/src/index.ts', 'b');
      const outputs = runChanges(dir);
      expect(outputs).toEqual({ announcements: 'false', get: 'false', status: 'true' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips the status worker when the change is unrelated', () => {
    const dir = makeRepo({ 'workers/status/src/index.ts': 'a' }, 'v1.0.0');
    try {
      commitFile(dir, 'src/pages/index.astro', 'unrelated');
      const outputs = runChanges(dir);
      expect(outputs.status).toBe('false');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('deploy-site.yml status worker wiring', () => {
  it('exposes the status result as a version job output', () => {
    expect(readWorkflow()).toContain('status: ${{ steps.changes.outputs.status }}');
  });

  it('sets up the status worker behind the status guard', () => {
    const chunk = stepChunk('Set up the status worker');
    expect(chunk).toContain(`if: needs.version.outputs.status == 'true'`);
    expect(chunk).toContain('working-directory: univerlab/workers/status');
    expect(chunk).toContain('npm ci');
    expect(chunk).toContain('npm run typecheck');
  });

  it('deploys the status worker with Wrangler and no version pin', () => {
    const chunk = stepChunk('Deploy the status worker');
    expect(chunk).toContain(`if: needs.version.outputs.status == 'true'`);
    expect(chunk).toContain('cloudflare/wrangler-action@v3');
    expect(chunk).toContain('workingDirectory: univerlab/workers/status');
    expect(chunk).toContain('command: deploy');
    expect(chunk).not.toContain('wranglerVersion');
  });

  it('stays workflow_dispatch only', () => {
    const workflow = readWorkflow();
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).not.toMatch(/^\s*push:/m);
  });

  it('leaves deploy-status.yml as the hotfix path', () => {
    const hotfix = readFileSync(STATUS_WORKFLOW, 'utf8');
    expect(hotfix).toContain('workflow_dispatch');
    expect(hotfix).toContain('workers/status');
    expect(readWorkflow()).toContain('deploy-status.yml');
  });
});
