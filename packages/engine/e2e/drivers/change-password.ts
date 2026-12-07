// Plays a person changing their password. The new password is in no secrets file.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.click('header a[href="/servicesHome"]');
  await me.arrive('/servicesHome');
  await me.see('[data-testid="services-change-password"]');
  await me.click('[data-testid="services-change-password"]');
  await me.arrive('/servicesChangePassword');
  await me.type('[data-testid="password-current"]', 'Demo@1234');
  await me.type('input[name="newPassword"]', 'Fresh#2026');
  await me.type('form [data-uds-component="TextField"] input', 'Fresh#2026', 2);
  await me.click('[data-testid="password-save"]');
  await me.see('[data-testid="password-saved"]');
}
