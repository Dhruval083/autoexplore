// Plays a person uploading a document: the button opens the file window, a file is chosen.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import { personOn } from './person.js';

const sample = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'workspaces', 'mock-bank', 'fixtures', 'sample-upload.pdf');

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.click('header a[href="/servicesHome"]');
  await me.arrive('/servicesHome');
  await me.see('[data-testid="services-upload"]');
  await me.click('[data-testid="services-upload"]');
  await me.arrive('/documentUpload');
  await me.choose('[data-testid="upload-type"]', 'INCOME');
  const window = page.waitForEvent('filechooser');
  await me.click('form label.MuiButton-root');
  await (await window).setFiles(sample);
  await me.pause(400);
  await me.click('[data-testid="upload-submit"]');
  await me.see('[data-testid="upload-done"]');
}
