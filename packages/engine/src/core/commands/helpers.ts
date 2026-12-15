// Pieces shared by the command files: value checks and small run helpers.
import { z } from 'zod';
import { parseOption } from '../adapters/choose.js';
import { resolveDate } from '../adapters/date.js';
import { sleep, type ActionContext } from '../adapters/shared.js';
import { StepFailure } from '../failure.js';
import type { ElementInfo, Purpose } from '../inpage/types.js';
import { parseDuration } from '../text.js';
import type { Step } from '../yaml/model.js';
import type { StepContext } from './types.js';

/** Any text, typed exactly as written. */
export const anyText = z.string();

export const optionCheck = z.string().refine((text) => parseOption(text) !== undefined, {
  message: 'must be a position such as 1, 2 or 3, or first, last, random, or value=... with the option\'s internal value',
});

export const wordsCheck = z.string().refine((text) => text.trim() !== '', {
  message: 'must be the words of the option, such as "Big TV Prepaid"',
});

export const dateCheck =z.string().refine((text) => resolveDate(text) !== undefined, {
  message: 'must be today, tomorrow, "in 7 days", "in 1 month", or a day written as 2027-01-15',
});

export const routeCheck = z.string().refine((text) => text.trim().startsWith('/'), {
  message: 'must be an address inside the app that starts with "/", such as /payNow',
});

export const fileCheck = z.string().refine((text) => text.trim() !== '' && !text.trim().startsWith('/') && !text.includes('..'), {
  message: 'must be a path inside the workspace, such as fixtures/statement.pdf',
});

export const durationCheck = z.string().refine((text) => parseDuration(text) !== undefined, {
  message: 'must be a time such as "2 seconds" or "500 ms"',
});

export const flowNameCheck = z.string().refine((text) => /^[\w-]+(\/[\w-]+)*$/.test(text.trim()), {
  message: 'must be the name of a shared flow, such as common/login',
});

export const KEYS = ['Enter', 'Escape', 'Tab', 'Space', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'];

export const keyCheck = z.string().refine((text) => KEYS.includes(text.trim()), {
  message: `must be one of these keys: ${KEYS.join(', ')}`,
});

export function action(context: StepContext, step: Step): ActionContext {
  return { page: context.page, inpage: context.inpage, timeoutMs: context.timeoutFor(step) };
}

/** True when an address matches a `route:` line. `*` stands for any one part. */
export function routeMatches(route: string, path: string): boolean {
  const clean = (text: string): string[] => (text.split(/[?#]/)[0] ?? '').replace(/\/+$/, '').split('/');
  const wanted = clean(route.trim());
  const actual = clean(path);
  if (wanted.length !== actual.length) return false;
  return wanted.every((part, index) => part === '*' || part === actual[index]);
}

/**
 * Waits until the step's element is in the wanted state. Used by the `expect ...` commands.
 * The element is looked up again when it disappears, because React may redraw it.
 */
export async function expectState(
  context: StepContext,
  step: Step,
  purpose: Purpose,
  isRight: (info: ElementInfo) => boolean,
  whenWrong: (info: ElementInfo | null) => string,
): Promise<void> {
  const deadline = Date.now() + context.timeoutFor(step);
  let found = await context.find(step, purpose);
  for (;;) {
    const info = await context.inpage.call('info', found.ref).catch(() => null);
    if (info && isRight(info)) return;
    if (Date.now() >= deadline) throw new StepFailure('check failed', whenWrong(info));
    await sleep(100);
    if (!info || !info.visible) found = (await context.look(step, purpose, 0)) ?? found;
  }
}
