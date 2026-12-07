// Checkboxes, switches and radios: set to the wanted state.
import type { FoundElement } from '../commands/types.js';
import { asStepFailure, StepFailure } from '../failure.js';
import { poll, waitUntilEnabled, type ActionContext } from './shared.js';

/** Turns the element on or off. Does nothing when it already is. */
export async function setChecked(context: ActionContext, found: FoundElement, on: boolean): Promise<void> {
  await waitUntilEnabled(context, found);
  if (found.info.checked === on) return;
  if (!on && found.info.kind === 'radio') {
    throw new StepFailure('action failed', 'A radio cannot be switched off. Pick another option of its group instead.');
  }
  try {
    await found.handle.click({ timeout: context.timeoutMs });
  } catch (error) {
    throw asStepFailure(error);
  }
  const changed = await poll(async () => ((await context.inpage.call('info', found.ref))?.checked === on ? true : null), 2000);
  if (!changed) throw new StepFailure('action failed', `The element was clicked but did not turn ${on ? 'on' : 'off'}.`);
}
