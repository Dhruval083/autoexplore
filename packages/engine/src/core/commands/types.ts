// What a YAML command is. Each command lives in its own file in this folder and is listed in
// registry.ts. The registry is the single source of truth: the parser, `lint`, the runner and
// the help page (docs/YAML_COMMANDS.md) are all built from it.
import type { ElementHandle, Page } from 'playwright';
import type { z } from 'zod';
import type { Config } from '../config/config.js';
import type { InPage } from '../inpage/bridge.js';
import type { ElementInfo, Purpose } from '../inpage/types.js';
import type { Target } from '../selectors/grammar.js';
import type { Step } from '../yaml/model.js';

export const groups = ['Moving around', 'Doing things', 'Checking things', 'Capturing', 'Waiting'] as const;
export type Group = (typeof groups)[number];

/** One row of a table in the help page. */
export interface DocRow {
  group: Group;
  /** The command as shown, such as `snapshot` or `snapshot:`. Defaults to the command name with a colon. */
  shownAs?: string;
  /** Example lines, without the `target:` line. */
  example: string[];
  text: string;
}

export interface DetailLine {
  needed: boolean;
  /** A needed line that may be left out when the step has this other line instead (`option:` or `search:`). */
  neededUnless?: string;
  /** Checks the value as written. Its messages are shown to the person. */
  check: z.ZodType<unknown, string>;
}

export interface CommandDef {
  name: string;
  /** `named`: `- click: Next`. `bare`: `- reload`. `either`: `- snapshot` or `- snapshot: My name`. */
  form: 'named' | 'bare' | 'either';
  /** Checks the words after the colon, for commands where they are a value and not a label. */
  nameCheck?: z.ZodType<unknown, string>;
  /**
   * `needed`: the step must have a `target:` line.
   * `none`: the step never uses one.
   * `optional`: works with and without one (`press`).
   * `route or target`: needs a `route:` line, a `target:` line, or both (`on screen`).
   */
  target: 'needed' | 'none' | 'optional' | 'route or target';
  details: Record<string, DetailLine>;
  /** True when the page may change because of this step, so the runner waits for it to go quiet. */
  settles: boolean;
  docs: DocRow[];
  run(context: StepContext, step: Step): Promise<void>;
}

export interface FoundElement {
  ref: number;
  handle: ElementHandle<Element>;
  info: ElementInfo;
  /** Which entry of the step's target list matched, from 0. Above 0 means the step was healed. */
  targetIndex: number;
  target: Target;
}

/** What a command can ask of whoever runs it. The runner provides this. */
export interface StepContext {
  readonly page: Page;
  readonly inpage: InPage;
  readonly config: Config;
  /** Absolute path of the workspace folder. */
  readonly workspaceRoot: string;
  /** Absolute path of the file attached by `upload` steps that name none. */
  readonly uploadFile: string;
  /** How long the step may take, in milliseconds. */
  timeoutFor(step: Step): number;
  /** Finds the step's element through its targets. Throws when none matches. */
  find(step: Step, purpose: Purpose): Promise<FoundElement>;
  /** Like `find`, but answers null when nothing matched in the given time. */
  look(step: Step, purpose: Purpose, timeoutMs: number): Promise<FoundElement | null>;
  /** Replaces ${...} with values from the config and the secrets file. */
  value(text: string): string;
  /** Waits until the page is quiet. */
  settle(step: Step): Promise<void>;
  /** Fails the step when the page shows nothing. */
  refuseBlankPage(): Promise<void>;
  /** Runs a shared flow at this point. */
  runFlow(name: string, step: Step): Promise<void>;
  /** Saves a picture of the page. `upload` is false for `screenshot`, which never leaves the machine. */
  capture(step: Step, options: { name: string; upload: boolean }): Promise<void>;
  /** Remembers which screen the journey is on, for naming pictures and for reports. */
  enterScreen(name: string): void;
  currentScreen(): string;
  /** Adds a remark to the step in the report. */
  remark(text: string): void;
}
