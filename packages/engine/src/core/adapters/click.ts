// Click: buttons, icon buttons, links, cards, tabs, chips, radios, accordions, menu items.
import type { FoundElement } from '../commands/types.js';
import { asStepFailure, StepFailure } from '../failure.js';
import { waitUntilEnabled, type ActionContext } from './shared.js';

export async function clickElement(context: ActionContext, found: FoundElement): Promise<void> {
  await waitUntilEnabled(context, found);
  if (found.info.kind === 'link') {
    const outside = await found.handle.evaluate((element) => {
      const href = (element as HTMLAnchorElement).href;
      return Boolean(href) && new URL(href, location.href).origin !== location.origin;
    });
    if (outside) throw new StepFailure('action failed', 'The link leads outside the app. The tool only follows links inside the app.');
  }
  try {
    await found.handle.click({ timeout: context.timeoutMs });
  } catch (error) {
    throw asStepFailure(error);
  }
}

export async function hoverElement(context: ActionContext, found: FoundElement): Promise<void> {
  try {
    await found.handle.hover({ timeout: context.timeoutMs });
  } catch (error) {
    throw asStepFailure(error);
  }
}

export async function scrollToElement(context: ActionContext, found: FoundElement): Promise<void> {
  try {
    await found.handle.scrollIntoViewIfNeeded({ timeout: context.timeoutMs });
  } catch (error) {
    throw asStepFailure(error);
  }
}
