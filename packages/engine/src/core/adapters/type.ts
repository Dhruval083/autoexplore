// Typing: text boxes, password fields, one-time password boxes, and the text part of an
// autocomplete or a date field.
import type { FoundElement } from '../commands/types.js';
import { asStepFailure, StepFailure } from '../failure.js';
import { waitUntilEnabled, type ActionContext } from './shared.js';

/** Clears the field and types the text. An empty text only clears it. */
export async function typeInto(context: ActionContext, found: FoundElement, text: string): Promise<void> {
  await waitUntilEnabled(context, found);
  try {
    if (found.info.kind === 'otp') {
      const boxes = await context.inpage.call('otpBoxes', found.ref);
      if (boxes.length > 1) {
        if (text.length > boxes.length) {
          throw new StepFailure('action failed', `The one-time password has ${text.length} characters but there are only ${boxes.length} boxes.`);
        }
        for (let index = 0; index < boxes.length; index += 1) {
          const box = await context.inpage.handle(boxes[index] as number);
          await box.fill(text[index] ?? '', { timeout: context.timeoutMs });
          await box.dispose();
        }
        return;
      }
    }
    await found.handle.fill(text, { timeout: context.timeoutMs });
    // Leaving the field is what makes most forms check the value.
    if (found.info.kind === 'textbox' || found.info.kind === 'password') {
      await found.handle.evaluate((element) => (element as HTMLElement).blur());
    }
  } catch (error) {
    throw asStepFailure(error);
  }
}
