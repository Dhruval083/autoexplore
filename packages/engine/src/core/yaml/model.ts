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
  steps: Step[];
  /** The file's text, so a report can show the failing step in place. */
  text: string;
}

/** How a step reads in a report or a message: `fill: Amount (SGD)`. */
export function stepLabel(step: Pick<Step, 'command' | 'name'>): string {
  return step.name === '' ? step.command : `${step.command}: ${step.name}`;
}
