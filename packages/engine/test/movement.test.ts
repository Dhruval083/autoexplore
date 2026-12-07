import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * After login the tool moves only by clicking (owner decision D-35): on the bank app a reload,
 * the back button and a typed address all end the session. This test reads the engine's source
 * and fails when a new place starts to navigate in one of those three ways.
 */

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

/** The only files allowed to navigate, and why. */
const ALLOWED: Record<string, string> = {
  'core/commands/open.ts': 'the "open" command, which the login flow starts with',
  'core/commands/go-back.ts': 'the "go back" command, which lint warns about',
  'core/commands/reload.ts': 'the "reload" command, which lint warns about',
  'runner/doctor.ts': 'doctor tests on purpose what each of the three does to the session',
};

const NAVIGATION = /\.(goto|reload|goBack|goForward)\s*\(|location\.(assign|replace|reload)\s*\(|location\.href\s*=[^=]|history\.(back|forward|go)\s*\(/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return name.endsWith('.ts') ? [full] : [];
  });
}

describe('moving by clicking only', () => {
  it('navigates by address, back or reload in the named places only', () => {
    const found = sourceFiles(srcDir)
      .filter((file) => readFileSync(file, 'utf8').split('\n').some((line) => NAVIGATION.test(line)))
      .map((file) => path.relative(srcDir, file).split(path.sep).join('/'))
      .sort();
    expect(found).toEqual(Object.keys(ALLOWED).sort());
  });

  it('recognises the calls it is looking for', () => {
    for (const line of ['await page.goto(url)', 'page.reload({})', 'await page.goBack()', 'location.href = "/x"', 'window.location.assign(x)', 'history.back()']) {
      expect(NAVIGATION.test(line), line).toBe(true);
    }
    for (const line of ['new URL(href, location.href).origin', 'if (location.href === x)', 'const gotoStep = 1']) {
      expect(NAVIGATION.test(line), line).toBe(false);
    }
  });
});
