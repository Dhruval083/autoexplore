// Plays a person going from a result screen back to the home screen. Used to check a
// recording that carries on where another journey ends (`--after`).
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.click('[data-testid="result-home"]');
  await me.arrive('/accountsDashboard');
}
