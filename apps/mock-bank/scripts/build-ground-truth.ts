import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGroundTruth } from './ground-truth';

// Writes apps/mock-bank/GROUND_TRUTH.md. Run with: npm run ground-truth
const target = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'GROUND_TRUTH.md');
writeFileSync(target, buildGroundTruth(), 'utf8');
console.log(`Wrote ${target}`);
