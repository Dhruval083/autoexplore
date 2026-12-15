// The command registry: every word a journey file may use, in the order the help page shows them.
// To add a command, add its file to this folder and list it here. The parser, `lint`, the
// runner and docs/YAML_COMMANDS.md pick it up from this list.
import { z } from 'zod';
import { parseDuration, parseYesNo } from '../text.js';
import { check } from './check.js';
import { clear } from './clear.js';
import { click } from './click.js';
import { expectChecked } from './expect-checked.js';
import { expectDisabled } from './expect-disabled.js';
import { expectEnabled } from './expect-enabled.js';
import { expectErrorOn } from './expect-error-on.js';
import { expectHidden } from './expect-hidden.js';
import { expectValue } from './expect-value.js';
import { expectVisible } from './expect-visible.js';
import { fill } from './fill.js';
import { goBack } from './go-back.js';
import { hover } from './hover.js';
import { onScreen } from './on-screen.js';
import { open } from './open.js';
import { pickDate } from './pick-date.js';
import { press } from './press.js';
import { reload } from './reload.js';
import { screenshot } from './screenshot.js';
import { scrollToBottom } from './scroll-to-bottom.js';
import { scrollTo } from './scroll-to.js';
import { select } from './select.js';
import { snapshot } from './snapshot.js';
import type { CommandDef } from './types.js';
import { uncheck } from './uncheck.js';
import { upload } from './upload.js';
import { use } from './use.js';
import { waitFor } from './wait-for.js';
import { waitUntilGone } from './wait-until-gone.js';
import { wait } from './wait.js';

export const commands: readonly CommandDef[] = [
  onScreen, open, use, goBack, reload,
  click, fill, clear, select, check, uncheck, pickDate, upload, press, hover, scrollTo, scrollToBottom,
  expectVisible, expectHidden, expectEnabled, expectDisabled, expectErrorOn, expectChecked, expectValue,
  snapshot, screenshot,
  waitFor, waitUntilGone, wait,
];

const byName = new Map(commands.map((command) => [command.name, command]));

export const commandNames: readonly string[] = commands.map((command) => command.name);

export function findCommand(name: string): CommandDef | undefined {
  return byName.get(name.trim().replace(/\s+/g, ' ').toLowerCase());
}

/** A line that any step may carry, next to the command's own detail lines. */
export interface StepLine {
  name: string;
  check: z.ZodType<unknown, string>;
  example: string;
  text: string;
}

export const stepLines: readonly StepLine[] = [
  {
    name: 'target',
    check: z.string(),
    example: 'target: testid=promo-close',
    text: 'How the tool finds the element. Needed on every step that touches or checks an element. One target, or a list tried in order. See section 6',
  },
  {
    name: 'optional',
    check: z.string().refine((text) => parseYesNo(text) !== undefined, { message: 'must be yes or no' }),
    example: 'optional: yes',
    text: 'If the element is not there, skip the step without failing',
  },
  {
    name: 'timeout',
    check: z.string().refine((text) => parseDuration(text) !== undefined, { message: 'must be a time such as "30 seconds"' }),
    example: 'timeout: 30 seconds',
    text: 'Wait longer than usual for this step',
  },
  {
    name: 'note',
    check: z.string(),
    example: 'note: Mock only accepts this payee',
    text: 'A remark for people. Shown in reports',
  },
];

/** The line of a `snapshot` that lists targets to leave out of the picture. */
export const IGNORE_LINE = 'ignore';

/** Every detail line `command` may carry, for "did you mean". */
export function linesFor(command: CommandDef): string[] {
  const own = Object.keys(command.details);
  const shared = stepLines.map((line) => line.name).filter((name) => name !== 'target' || command.target !== 'none');
  return [...own, ...shared, ...(command.name === 'snapshot' ? [IGNORE_LINE] : [])];
}
