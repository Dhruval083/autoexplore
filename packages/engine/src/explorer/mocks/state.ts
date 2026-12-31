// What the mock pass remembers from one explore to the next, in .autoexplore/mocks.json
// (docs/ARCHITECTURE.md, 18.5): the calls each generated journey makes, and what came of
// each mock on each journey. Machine state: a lost file only means that more is tried again.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { toWrittenSteps, type JourneyFile } from '../../core/index.js';
import type { Replay } from '../journeys/verify.js';

/** What came of one mock on one journey. */
export type MockOutcome =
  /** Every step worked: the journey is played with the mock. */
  | 'same steps'
  /** The mock led to another screen: it has a journey of its own that ends there. */
  | 'own journey'
  /** Every step worked and no text changed on any picture. */
  | 'no change'
  /** The login itself did not get through with the mock. */
  | 'login'
  /** The journey did not make the mock's call this time. */
  | 'not called'
  /** The page turned white, the app crashed, or the journey could not be replayed. */
  | 'failed';

export interface MockTrial {
  /** The journey's steps when it was tried. */
  steps: string;
  outcome: MockOutcome;
  /** The journey of its own, relative to journeys/generated/. */
  file?: string;
  /** Why it did not work out, masked. */
  why?: string;
}

/** A journey's replay with the app's own data. */
export interface KnownReplay extends Replay {
  /** The journey's steps when it was replayed. */
  steps: string;
}

export interface MockState {
  version: 1;
  /** By file, relative to journeys/generated/, with `/`. */
  replays: Record<string, KnownReplay>;
  /** By mock name: the mock's version, and its trials by journey file. */
  trials: Record<string, { version: string; on: Record<string, MockTrial> }>;
}

export function mockStateFile(stateFolder: string): string {
  return path.join(stateFolder, 'mocks.json');
}

export function loadMockState(file: string): MockState {
  const empty: MockState = { version: 1, replays: {}, trials: {} };
  if (!existsSync(file)) return empty;
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as Partial<MockState>;
    if (data.version === 1 && data.replays && data.trials) return { version: 1, replays: data.replays, trials: data.trials };
  } catch {
    // A damaged file is started again: the journeys are replayed once more.
  }
  return empty;
}

export function saveMockState(file: string, state: MockState): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(state, null, 1)}\n`, 'utf8');
}

/** A hash of a journey's steps. The `ignore:` lines do not count: they change nothing the journey does. */
export function stepsKey(journey: Pick<JourneyFile, 'steps'>): string {
  const steps = toWrittenSteps(journey).map((step) => ({ ...step, ignore: undefined }));
  return createHash('sha1').update(JSON.stringify(steps)).digest('hex').slice(0, 16);
}
