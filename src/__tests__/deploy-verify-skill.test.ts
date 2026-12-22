/**
 * The release deploy's "Verify the agent-facing surface is live" step used to
 * read the skill URL from the agent-skills index once. `wrangler pages deploy`
 * returns before Pages promotes the deployment, so an early read can be an
 * empty body, which left the URL blank and passed it to curl — the run failed
 * with `curl: option : blank argument` and "served Content-Type ''" even though
 * the deployment was fine (run 48485818143, 2026-12-10).
 *
 * This runs the step's own shell body against a stubbed curl, so a regression
 * is caught at PR time rather than seen in a release log.
 */
import { execFileSync } from 'child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

const ROOT = resolve(__dirname, '../..');

// The body `build-skills-index.ts` writes: `JSON.stringify(index, null, 2)`,
// so every `url` sits on its own line, and the description precedes it. The
// step's `sed` extraction has to read this shape, not a single compact line.
const INDEX_JSON = [
  '{',
  '  "$schema": "https://schemas.agentskills.io/discovery/0.2.0/schema.json",',
  '  "skills": [',
  '    {',
  '      "name": "architect-mindset",',
  '      "type": "skill-md",',
  '      "description": "Use this skill when designing systems rather than implementing them.",',
  '      "url": "https://univerlab.org/.well-known/agent-skills/architect-mindset/SKILL.md",',
  '      "digest": "sha256:108f4fd334540aacd0212bc512381a1c6904dbb6cc90d0378b7e23f8add98ddf"',
  '    },',
  '    {',
  '      "name": "canopy-sync",',
  '      "type": "skill-md",',
  '      "description": "Use this skill before acting on a shared workspace.",',
  '      "url": "https://univerlab.org/.well-known/agent-skills/canopy-sync/SKILL.md",',
  '      "digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000"',
  '    }',
  '  ]',
  '}',
  '',
].join('\n');

/** The step's `run:` body: its own lines with the 10-space YAML indent removed. */
function stepBody(): string {
  const workflow = readFileSync(resolve(ROOT, '.github/workflows/deploy-production.yml'), 'utf8');
  const chunk = workflow
    .split(/^ {6}- name: /m)
    .find((s) => s.startsWith('Verify the agent-facing surface is live'));
  if (!chunk) throw new Error('the verify step is missing from deploy-production.yml');
  // `env:` values are indented like the body, so start after `run: |`.
  const body = chunk.slice(chunk.indexOf('run: |') + 'run: |'.length);
  return body
    .split('\n')
    .filter((line) => line.startsWith('          '))
    .map((line) => line.slice(10))
    .join('\n');
}

/**
 * `reads` counts plain index reads; the stub serves the JSON only after that
 * many, which reproduces a deployment that is not live yet. A blank argument is
 * the original failure: real curl exits 2 with this message.
 */
const PROLOGUE = `sleep() { :; }
# The step reads the index inside $(...), a subshell, so the counter must live
# in a file for it to persist between reads.
: > .deploy-reads
curl() {
  for a in "$@"; do
    if [ -z "$a" ]; then
      echo "curl: option : blank argument" >&2
      return 2
    fi
  done
  for a in "$@"; do
    case "$a" in
      *%{content_type}*)
        case "$*" in
          *SKILL.md*|*text/markdown*) printf 'text/markdown; charset=utf-8' ;;
          *) printf 'application/json; charset=utf-8' ;;
        esac
        return 0
        ;;
    esac
  done
  reads=$(cat .deploy-reads 2>/dev/null || echo 0)
  reads=$((reads + 1))
  printf '%s' "$reads" > .deploy-reads
  if [ "$reads" -gt "\${EMPTY_READS:-0}" ]; then
    printf '%s' '${INDEX_JSON}'
  fi
  return 0
}
`;

function runStep(emptyReads: number): { status: number; output: string } {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-verify-'));
  const file = join(dir, 'step.sh');
  writeFileSync(file, `${PROLOGUE}\n${stepBody()}\n`, 'utf8');
  try {
    const stdout = execFileSync('bash', ['-e', '-o', 'pipefail', file], {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        DEPLOYMENT_URL: 'https://t.pages.dev',
        EMPTY_READS: String(emptyReads),
      },
    });
    return { status: 0, output: stdout };
  } catch (error) {
    const e = error as { status?: number; stdout?: string | Buffer; stderr?: string | Buffer };
    return { status: e.status ?? 1, output: `${String(e.stdout ?? '')}${String(e.stderr ?? '')}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('deploy-production.yml skill URL wait', () => {
  it('waits for the index to advertise a URL instead of passing a blank one to curl', () => {
    // Two empty reads first: this is the deploy whose read landed too early.
    const { status, output } = runStep(2);
    expect(status).toBe(0);
    expect(output).toContain('advertised no skill URL yet');
    expect(output).toContain('ok: https://t.pages.dev/.well-known/agent-skills/architect-mindset/SKILL.md');
    expect(output).not.toContain('blank argument');
  });

  it('fails naming the missing skill URL, never a Content-Type', () => {
    // The index never appears: the budget runs out. The step must blame the
    // index, not report the empty Content-Type the old code produced.
    const { status, output } = runStep(99);
    expect(status).toBe(1);
    expect(output).toContain('advertised no skill URL after 15 attempts');
    expect(output).not.toContain('served Content-Type');
  });

  it('does not wait when the index is already live', () => {
    const { status, output } = runStep(0);
    expect(status).toBe(0);
    expect(output).not.toContain('advertised no skill URL yet');
    expect(output).toContain('ok: https://t.pages.dev/.well-known/agent-skills/architect-mindset/SKILL.md');
  });
});
