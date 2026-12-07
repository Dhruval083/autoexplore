import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { mayImport, modules } from '../boundaries.config.js';

/**
 * Checks the module boundaries of docs/ARCHITECTURE.md, section 2, by reading the imports of
 * every source file. The same table drives the lint rule in eslint.config.js; this test is the
 * second line of defence and also catches a module folder nobody added to the table.
 */

const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const allowedFor = mayImport as Record<string, string[]>;

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

/** Relative import specifiers in a file: `from './x'`, `import './x'` and `import('./x')`. */
export function relativeImports(source: string): string[] {
  const found: string[] = [];
  const pattern = /(?:from\s*|import\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g;
  for (const match of source.matchAll(pattern)) {
    if (match[1]) found.push(match[1]);
  }
  return found;
}

/** True when `fromModule` may import the path `targetPath` (relative to src, forward slashes). */
export function isAllowed(fromModule: string, targetPath: string): boolean {
  const targetModule = targetPath.split('/')[0] ?? '';
  if (targetModule === fromModule) return true;
  const allowed = allowedFor[fromModule] ?? [];
  return allowed.some((entry) => entry === targetModule || targetPath === entry || targetPath.startsWith(`${entry}/`));
}

describe('engine module boundaries', () => {
  it('lists every folder under src in the boundary table', () => {
    const folders = readdirSync(srcDir).filter((name) => statSync(join(srcDir, name)).isDirectory());
    expect(folders.sort()).toEqual([...modules].sort());
    expect(Object.keys(mayImport).sort()).toEqual([...modules].sort());
  });

  it('keeps the runner free of the explorer', () => {
    expect(isAllowed('runner', 'explorer/graph/state')).toBe(false);
    expect(isAllowed('core', 'runner/executor')).toBe(false);
    expect(isAllowed('explorer', 'runner/executor')).toBe(true);
    expect(isAllowed('guide', 'explorer/forms/filler')).toBe(true);
    expect(isAllowed('guide', 'explorer/graph/state')).toBe(false);
  });

  it('finds relative imports in source text', () => {
    const sample = [
      "import { a } from '../core/a.js';",
      "import '../runner/side-effect.js';",
      "const b = await import('./local.js');",
      "import { z } from 'zod';",
    ].join('\n');
    expect(relativeImports(sample)).toEqual(['../core/a.js', '../runner/side-effect.js', './local.js']);
  });

  it('has no import that crosses a forbidden boundary', () => {
    const violations: string[] = [];
    for (const file of listSourceFiles(srcDir)) {
      const fromModule = relative(srcDir, file).split(sep)[0] ?? '';
      for (const spec of relativeImports(readFileSync(file, 'utf8'))) {
        const target = relative(srcDir, resolve(dirname(file), spec)).split(sep).join('/');
        if (target.startsWith('..')) continue; // outside src: not an engine module
        if (!isAllowed(fromModule, target)) {
          violations.push(`${relative(srcDir, file)} imports ${spec}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
