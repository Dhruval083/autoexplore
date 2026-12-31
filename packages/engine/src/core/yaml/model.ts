// What a journey, shared flow or guide file holds once it has been read.
import type { Target } from '../selectors/grammar.js';

export type FileKind = 'journey' | 'flow' | 'guide';

/** One entry of a step's `target:` line. */
export interface StepTarget {
  target: Target;
  line: number;
}

export interface Step {
  /** The command, such as `click` or `pick date`. Always a command the registry knows. */
  command: string;
  /** The words after the colon. A label for people, or the value for commands such as `open` and `wait`. */
  name: string;
  line: number;
  /** Targets from the `target:` line, in the order they are tried. */
  targets: StepTarget[];
  /** Targets from the `ignore:` line of a `snapshot`. */
  ignore: StepTarget[];
  /** The command's own detail lines, such as `with` or `option`, as written. */
  details: Record<string, string>;
  detailLines: Record<string, number>;
  optional: boolean;
  timeoutMs?: number;
  note?: string;
}

export interface JourneyFile {
  kind: FileKind;
  /** Absolute path of the file. */
  file: string;
  title: string;
  about?: string;
  tags: string[];
  /** Shared flows to run first, such as `common/login`. */
  use: string[];
  /**
   * The data the journey is played with, as written: `default`, the app's own mock server, and
   * the names of mocks from mocks.yaml (docs/ARCHITECTURE.md, section 18). Missing: default only.
   */
  runWith?: string[];
  steps: Step[];
  /** The file's text, so a report can show the failing step in place. */
  text: string;
}

/** The word in `run with:` for the app's own data, with no call answered by the tool. */
export const DEFAULT_DATA = 'default';
/** A name for a mock: letters, digits, - and _. */
export const MOCK_NAME = /^[A-Za-z0-9][\w-]*$/;

/** What `run with:` asks for: the app's own data or not, and which mocks, each once. */
export function playsOf(journey: Pick<JourneyFile, 'runWith'> | undefined): { withDefault: boolean; mocks: string[] } {
  const names = journey?.runWith ?? [DEFAULT_DATA];
  return { withDefault: names.includes(DEFAULT_DATA), mocks: Array.from(new Set(names.filter((name) => name !== DEFAULT_DATA))) };
}

/** How a step reads in a report or a message: `fill: Amount (SGD)`. */
export function stepLabel(step: Pick<Step, 'command' | 'name'>): string {
  return step.name === '' ? step.command : `${step.command}: ${step.name}`;
}
