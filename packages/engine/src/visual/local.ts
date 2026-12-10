// The local provider: saves a picture to disk and compares nothing.
// It is what `snapshot` does while Applitools is switched off, and what `screenshot` always does.
// The Applitools provider uses it too, for the local copy of every picture.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { VisualRecord } from '../core/index.js';
import type { CaptureRequest, VisualProvider } from './provider.js';

export class LocalScreenshots implements VisualProvider {
  readonly name = 'local screenshots';

  async capture(request: CaptureRequest): Promise<void> {
    const { inpage } = request;
    mkdirSync(path.dirname(request.file), { recursive: true });
    if (request.ignore.length > 0) await inpage.call('maskOn', request.ignore);
    try {
      // Animations are frozen and the text cursor hidden, so the same page always gives the same picture.
      await inpage.page.screenshot({ path: request.file, fullPage: true, animations: 'disabled', caret: 'hide', scale: 'css' });
    } finally {
      if (request.ignore.length > 0) await inpage.call('maskOff').catch(() => undefined);
    }
  }

  async finish(): Promise<VisualRecord> {
    return { provider: this.name, results: [] };
  }
}
