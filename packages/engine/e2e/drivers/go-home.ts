// Plays a person going back to the home screen. Used to record the flow common/go-home.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.click('[data-testid="nav-accounts"]');
  await me.arrive('/accountsDashboard');
}
