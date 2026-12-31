// The result of a run, as saved to disk after every journey and shown in the report.
// This is also the machine-readable output (`results.json`).

import type { VisualRecord } from '../core/index.js';

export const failureReasons = [
  'Element not found',
  'Wrong screen',
  'Blank page',
  'Element disabled',
  'Unexpected validation error',
  'App error',
  'Timeout',
  'Shared flow failed',
  'Address changed, page did not',
  'Check failed',
  'Step could not be done',
  'Journey file error',
  'Mock not used',
] as const;

export type FailureReason = (typeof failureReasons)[number];

export type StepStatus = 'passed' | 'failed' | 'skipped';

export interface StepResult {
  /** The file the step is written in: the journey, or a shared flow it uses. */
  file: string;
  line: number;
  /** The step as written: `click: Next`. */
  label: string;
  command: string;
  status: StepStatus;
  durationMs: number;
  /** Name of the shared flow the step belongs to, when it is not the journey's own step. */
  flow?: string;
  /** The screen the journey was on, from the last `on screen`. */
  screen?: string;
  /** The target that found the element. */
  target?: string;
  /** How strong that target is: 1 test id ... 5 structure, 6 visible text. */
  tier?: number;
  kind?: string;
  /** Set when the first target failed and a later one worked. */
  healed?: { firstTarget: string; workedTarget: string; byText: boolean };
  /** Set when the step's first target is visible text. */
  foundByText?: boolean;
  remarks: string[];
  note?: string;
  /** Picture saved by a `snapshot` or `screenshot` step, relative to the report folder. */
  picture?: string;
}

export interface FailureInfo {
  reason: FailureReason;
  message: string;
  detail: string[];
  /** The reason inside the shared flow, when `reason` is "Shared flow failed". */
  cause?: FailureReason;
  /** `command` is the step's command alone, such as `fill`: unlike the label it holds no page text. */
  step: { file: string; line: number; label: string; command?: string };
  lastGoodStep?: { file: string; line: number; label: string };
  /** The address the page was on, path only. */
  address?: string;
  /** Relative to the report folder. */
  screenshot?: string;
  trace?: string;
}

export type JourneyStatus = 'passed' | 'failed' | 'blocked' | 'skipped';

export interface JourneyResult {
  /** As in the plan: the journey's id, with `@<mock>` at its end for a play with a mock. */
  id: string;
  file: string;
  title: string;
  /** The mock that answered chosen API calls in this play (docs/ARCHITECTURE.md, 18.4). */
  mock?: string;
  tags: string[];
  status: JourneyStatus;
  startedAt: string;
  durationMs: number;
  /** `fresh`: logged in for this journey. `reused`: kept the login of the journey before. `none`: ran logged out. */
  login: 'fresh' | 'reused' | 'none';
  steps: StepResult[];
  failure?: FailureInfo;
  /** Things worth knowing that did not fail the journey. */
  warnings: string[];
  /** Why the journey was not run, for `skipped`. */
  skippedBecause?: string;
}

/** One play of a journey in a run: with the app's own data, or with one mock. */
export interface PlannedPlay {
  id: string;
  file: string;
  mock?: string;
}

/** The title of a play as people read it: `Open card (with card-empty)`. */
export function playTitle(result: Pick<JourneyResult, 'id' | 'title' | 'mock'>): string {
  const title = result.title || result.id;
  return result.mock === undefined ? title : `${title} (with ${result.mock})`;
}

export type RunStatus = 'running' | 'paused' | 'stopped' | 'finished';

export interface RunRecord {
  id: string;
  workspace: string;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  status: RunStatus;
  baseUrl: string;
  browser: string;
  headless: boolean;
  freshLogin: boolean;
  /** What was asked for, in words: "everything", "tag negative", a path. */
  selection: string;
  /** The journeys of the run, fixed when it started. */
  plan: PlannedPlay[];
  results: Record<string, JourneyResult>;
  /** How many times the run logged in. */
  logins: number;
  /** Set when the run ended early by itself. */
  endedEarly?: string;
  /** What the visual checks came to (docs/ARCHITECTURE.md, section 12). Missing for a run made before they existed. */
  visual?: VisualRecord;
}

export interface RunTotals {
  planned: number;
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
  notRun: number;
  healedSteps: number;
  textSteps: number;
  durationMs: number;
}

export function totalsOf(run: RunRecord): RunTotals {
  const totals: RunTotals = { planned: run.plan.length, passed: 0, failed: 0, blocked: 0, skipped: 0, notRun: 0, healedSteps: 0, textSteps: 0, durationMs: 0 };
  for (const entry of run.plan) {
    const result = run.results[entry.id];
    if (!result) {
      totals.notRun += 1;
      continue;
    }
    totals[result.status] += 1;
    totals.durationMs += result.durationMs;
    for (const step of result.steps) {
      if (step.healed) totals.healedSteps += 1;
      if (step.foundByText || step.healed?.byText) totals.textSteps += 1;
    }
  }
  return totals;
}

/** 0 when everything passed, 1 when something failed. A run that was paused or stopped answers 130. */
export function exitCodeOf(run: RunRecord): number {
  if (run.status === 'paused' || run.status === 'stopped') return 130;
  const totals = totalsOf(run);
  return totals.failed + totals.blocked + totals.skipped + totals.notRun > 0 ? 1 : 0;
}
