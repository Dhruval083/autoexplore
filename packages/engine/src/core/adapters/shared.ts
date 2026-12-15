// Helpers shared by the adapters. An adapter knows how to drive one kind of component
// (docs/ARCHITECTURE.md, section 6.2). Adapters are small on purpose: the bank's own
// design-system layer may need a different one, and it must be easy to swap.
import type { Page } from 'playwright';
import type { FoundElement } from '../commands/types.js';
import { StepFailure } from '../failure.js';
import type { InPage } from '../inpage/bridge.js';

export interface ActionContext {
  page: Page;
  inpage: InPage;
  /** Time left for the action, in milliseconds. */
  timeoutMs: number;
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks again and again until the answer is not null, or the time runs out. */
export async function poll<T>(ask: () => Promise<T | null | undefined>, timeoutMs: number, everyMs = 100): Promise<T | null> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const answer = await ask();
    if (answer !== null && answer !== undefined) return answer;
    if (Date.now() >= end) return null;
    await sleep(everyMs);
  }
}

/** Waits until the element can be used. Fails with "disabled" when it stays greyed out. */
export async function waitUntilEnabled(context: ActionContext, found: FoundElement): Promise<void> {
  if (!found.info.visible) throw new StepFailure('action failed', 'The element is on the page but is not shown, so it cannot be used.');
  if (found.info.enabled) return;
  const enabled = await poll(async () => ((await context.inpage.call('info', found.ref))?.enabled ? true : null), context.timeoutMs);
  if (enabled) return;
  // A button that waits for a box of text to be read to its end, such as terms and conditions (B-55).
  const unread = await context.inpage.call('unread', null, false).catch(() => 0);
  const hint = unread > 0 ? ['A box on this screen is not scrolled to its end. If the element turns on only after that, add "- scroll to the bottom" before this step.'] : [];
  throw new StepFailure('disabled', 'The element was found but stayed disabled.', hint);
}

export function describeKind(found: FoundElement): string {
  return found.info.kind ?? `<${found.info.tag}>`;
}
