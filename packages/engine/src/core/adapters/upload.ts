// Uploads: attach a file to a file input, which is often hidden behind a button.
import { existsSync } from 'node:fs';
import type { FoundElement } from '../commands/types.js';
import { asStepFailure, StepFailure } from '../failure.js';
import type { ActionContext } from './shared.js';

export async function attachFile(context: ActionContext, found: FoundElement, file: string): Promise<void> {
  if (!existsSync(file)) throw new StepFailure('action failed', `The file to upload does not exist: ${file}`);
  try {
    const input = await context.inpage.call('fileInput', found.ref);
    if (input !== null) {
      const handle = await context.inpage.handle(input);
      await (handle as unknown as { setInputFiles(files: string, options: { timeout: number }): Promise<void> }).setInputFiles(file, { timeout: context.timeoutMs });
      await handle.dispose();
      return;
    }
    // No file input nearby: the element should open the browser's file chooser when clicked.
    const [chooser] = await Promise.all([
      context.page.waitForEvent('filechooser', { timeout: Math.min(context.timeoutMs, 5000) }),
      found.handle.click({ timeout: context.timeoutMs }),
    ]);
    await chooser.setFiles(file);
  } catch (error) {
    if (error instanceof StepFailure) throw error;
    const failure = asStepFailure(error);
    throw failure.code === 'timeout'
      ? new StepFailure('action failed', 'No file input was found at the target, and clicking it did not open a file chooser.')
      : failure;
  }
}
