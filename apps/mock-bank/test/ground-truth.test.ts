import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildGroundTruth, scanTestIds } from '../scripts/ground-truth';

const file = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'GROUND_TRUTH.md');

describe('GROUND_TRUTH.md', () => {
  it('is up to date. If this fails, run: npm run ground-truth', () => {
    expect(readFileSync(file, 'utf8')).toBe(buildGroundTruth());
  });

  it('lists the empty test id and the duplicate one the sample bank has on purpose', () => {
    const ids = scanTestIds();
    expect(ids.has('')).toBe(true);
    expect(ids.has('account-card')).toBe(true);
  });
});
