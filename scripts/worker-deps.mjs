// Shared site files a worker bundles, found by following its real imports.
//
// Usage: node scripts/worker-deps.mjs <worker>
// Prints the repo-relative POSIX paths the worker pulls in from outside its
// own folder (one per line, sorted), so a release can deploy the worker when
// any of them changed. Follows direct and transitive imports: every local
// file reachable from workers/<worker>/src/ is parsed, and every reachable
// file outside workers/<worker>/ is printed. Exits non-zero when the worker
// has no src/ dir or when a local import cannot be resolved.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CODE_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const INDEX_EXTS = [...CODE_EXTS, '.json'];

function fail(message) {
  process.stderr.write(`worker-deps: ${message}\n`);
  process.exit(1);
}

/** Walk a directory, returning every file under it. */
function walk(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full));
    else if (entry.isFile()) found.push(full);
  }
  return found;
}

function isCode(file) {
  return CODE_EXTS.some((ext) => file.endsWith(ext));
}

/** A worker's own test files never ship, so they never count as deps. */
function isTestFile(file) {
  const base = file.split('/').pop();
  return base.includes('.test.') || base.includes('.spec.');
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'throw', 'case', 'delete', 'void', 'typeof', 'yield',
  'await', 'in', 'instanceof', 'new', 'of', 'else', 'do', 'export', 'default',
]);

function isIdentStart(c) {
  return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c === '_' || c === '$';
}

function isIdentPart(c) {
  return isIdentStart(c) || (c >= '0' && c <= '9');
}

function isDigit(c) {
  return c >= '0' && c <= '9';
}

/** Read a single- or double-quoted string starting at `start`, returning value and next index. */
function readString(src, start) {
  const quote = src[start];
  let value = '';
  let i = start + 1;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      value += src[i + 1] ?? '';
      i += 2;
      continue;
    }
    if (c === quote) return { value, next: i + 1 };
    value += c;
    i++;
  }
  return { value, next: i };
}

/** Advance past a regex literal starting at the opening `/` and its flags. */
function skipRegex(src, start) {
  let i = start + 1;
  let inClass = false;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) {
      i++;
      while (i < src.length && isIdentPart(src[i])) i++;
      return i;
    } else if (c === '\n') {
      return i;
    }
    i++;
  }
  return i;
}

/**
 * Extract every module specifier from JS/TS source using a lightweight lexer:
 * `import … from '…'`, `export … from '…'`, side-effect `import '…'`, and
 * `import('…')` (including `import type` and comments inside `import()`).
 * Comments, strings, template text and regex literals are skipped as tokens so
 * `"from './x'"`, `"import('./x')"`, `// import ...`, and `replace(/"/g, ...)`
 * never trigger false matches or corrupt lexer state, while expressions inside
 * `${…}` are still scanned.
 */
function specifiers(src) {
  const found = [];
  const tplBraceDepth = [];
  let inTemplate = false;
  let canStartRegex = true;
  let prevPunct = '';
  let importKw = false;
  let fromKw = false;
  let afterImportParen = false;

  const resetMatch = () => {
    importKw = false;
    fromKw = false;
    afterImportParen = false;
  };

  let i = 0;
  while (i < src.length) {
    if (inTemplate) {
      const c = src[i];
      if (c === '\\') {
        i += 2;
      } else if (c === '`') {
        inTemplate = false;
        canStartRegex = false;
        prevPunct = '';
        resetMatch();
        i++;
      } else if (c === '$' && src[i + 1] === '{') {
        inTemplate = false;
        tplBraceDepth.push(0);
        canStartRegex = true;
        prevPunct = '{';
        resetMatch();
        i += 2;
      } else {
        i++;
      }
      continue;
    }

    const c = src[i];
    const d = src[i + 1] ?? '';

    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v') {
      i++;
      continue;
    }
    if (c === '/' && d === '/') {
      i += 2;
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      i += 2;
      while (i + 1 < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === "'" || c === '"') {
      const { value, next } = readString(src, i);
      if (importKw || fromKw || afterImportParen) found.push(value);
      canStartRegex = false;
      prevPunct = '';
      resetMatch();
      i = next;
      continue;
    }
    if (c === '`') {
      inTemplate = true;
      prevPunct = '';
      resetMatch();
      i++;
      continue;
    }
    if (c === '/' && canStartRegex) {
      i = skipRegex(src, i);
      canStartRegex = false;
      prevPunct = '';
      resetMatch();
      continue;
    }
    if (isDigit(c) || (c === '.' && isDigit(d))) {
      i++;
      while (i < src.length && (isIdentPart(src[i]) || src[i] === '.')) i++;
      canStartRegex = false;
      prevPunct = '';
      resetMatch();
      continue;
    }
    if (isIdentStart(c)) {
      let end = i + 1;
      while (end < src.length && isIdentPart(src[end])) end++;
      const word = src.slice(i, end);
      const afterDot = prevPunct === '.' || prevPunct === '?.';
      resetMatch();
      if (!afterDot) {
        if (word === 'import') importKw = true;
        else if (word === 'from') fromKw = true;
      }
      canStartRegex = !afterDot && REGEX_PRECEDING_KEYWORDS.has(word);
      prevPunct = '';
      i = end;
      continue;
    }

    if (c === '{' && tplBraceDepth.length > 0) {
      tplBraceDepth[tplBraceDepth.length - 1]++;
    } else if (c === '}' && tplBraceDepth.length > 0) {
      if (tplBraceDepth[tplBraceDepth.length - 1] === 0) {
        tplBraceDepth.pop();
        inTemplate = true;
        prevPunct = '';
        resetMatch();
        i++;
        continue;
      }
      tplBraceDepth[tplBraceDepth.length - 1]--;
    }

    const wasImportKw = importKw;
    resetMatch();
    if (c === '(' && wasImportKw) afterImportParen = true;

    if (c === '?' && d === '.' && !isDigit(src[i + 2] ?? '')) {
      prevPunct = '?.';
      canStartRegex = false;
      i += 2;
      continue;
    }
    if ((c === '+' && d === '+') || (c === '-' && d === '-')) {
      prevPunct = c + d;
      canStartRegex = false;
      i += 2;
      continue;
    }
    prevPunct = c;
    canStartRegex = c !== ')' && c !== ']';
    i++;
  }
  return found;
}

/**
 * Resolve a relative (`./`, `../`) or site-root (`@/`, meaning `src/`)
 * specifier to an absolute file, trying the exact path, every code
 * extension plus `.json`/`.d.ts`, and `/index.*`. Returns null for bare,
 * `node:` and `cloudflare:` imports, which never track a repo file.
 */
function resolveLocal(spec, fromFile) {
  if (spec.startsWith('node:') || spec.startsWith('cloudflare:')) return null;
  let base;
  if (spec.startsWith('./') || spec.startsWith('../')) {
    base = resolve(dirname(fromFile), spec);
  } else if (spec.startsWith('@/')) {
    base = join(ROOT, 'src', spec.slice(2));
  } else {
    return null;
  }
  const leaf = spec.split('/').pop();
  const candidates = [];
  if (/\.[A-Za-z0-9]+$/.test(leaf)) candidates.push(base);
  for (const ext of [...CODE_EXTS, '.json', '.d.ts']) candidates.push(base + ext);
  for (const ext of INDEX_EXTS) candidates.push(join(base, `index${ext}`));
  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // try the next candidate
    }
  }
  return candidateHint(spec, fromFile);
}

function candidateHint(spec, fromFile) {
  fail(`cannot resolve import '${spec}' from ${relative(ROOT, fromFile)}`);
  return null;
}

function repoPath(abs) {
  return relative(ROOT, abs).split('\\').join('/');
}

function main() {
  const worker = process.argv[2];
  if (!worker) fail('usage: node scripts/worker-deps.mjs <worker>');
  const prefix = `workers/${worker}/`;
  const srcDir = join(ROOT, prefix, 'src');
  let isDir = false;
  try {
    isDir = statSync(srcDir).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) fail(`no src/ dir for worker '${worker}'`);

  const visited = new Set();
  const deps = new Set();
  const queue = walk(srcDir).filter((file) => isCode(file) && !isTestFile(file));
  for (const file of queue) visited.add(file);

  while (queue.length > 0) {
    const file = queue.shift();
    let content;
    try {
      content = readFileSync(file, 'utf8');
    } catch {
      fail(`cannot read ${repoPath(file)}`);
    }
    for (const spec of specifiers(content)) {
      if (spec.startsWith('node:') || spec.startsWith('cloudflare:')) continue;
      if (!spec.startsWith('./') && !spec.startsWith('../') && !spec.startsWith('@/')) continue;
      const resolved = resolveLocal(spec, file);
      const rel = repoPath(resolved);
      if (rel.startsWith(prefix)) {
        if (isCode(resolved) && !visited.has(resolved)) {
          visited.add(resolved);
          queue.push(resolved);
        }
      } else {
        deps.add(rel);
        if (isCode(resolved) && !visited.has(resolved)) {
          visited.add(resolved);
          queue.push(resolved);
        }
      }
    }
  }

  const sorted = [...deps].sort();
  if (sorted.length > 0) process.stdout.write(`${sorted.join('\n')}\n`);
}

main();
