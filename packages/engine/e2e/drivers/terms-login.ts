// Plays a person logging in as the user who is shown the updated terms (B-55): types the login,
// reads the terms by turning the mouse wheel over their box until its end, and accepts.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.see('form input[type="password"]');
  await me.type('form input[type="text"]', 'terms.user');
  await me.type('form input[type="password"]', 'Demo@1234');
  await me.click('form button[type="submit"]');
  await me.arrive('/termsAndConditions');
  await me.see('[data-testid="terms-accept"]');
  await me.scroll('.MuiPaper-outlined');
  await me.click('[data-testid="terms-accept"]');
  await me.arrive('/accountsDashboard');
  await me.see('[data-testid="account-card"]');
}
