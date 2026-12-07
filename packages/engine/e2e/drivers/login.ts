// Plays a person logging in, starting on the login page. Used to record the flow common/login.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.see('form input[type="password"]');
  await me.type('form input[type="text"]', 'demo.user');
  await me.type('form input[type="password"]', 'Demo@1234');
  await me.click('form button[type="submit"]');
  await me.arrive('/accountsDashboard');
  await me.see('[data-testid="account-card"]');
}
