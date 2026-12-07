// Plays a person sending money to someone else's account: a field with suggestions, used once
// with the mouse and once with the keyboard, and a dropdown that adds a field.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  const fields = 'form [data-uds-component="TextField"] input';
  await me.click('[data-testid="nav-pay"]');
  await me.arrive('/paymentTransfer');
  await me.click('[data-testid="card-transfer-other"]');
  await me.arrive('/transferToOtherAccount');
  await me.type(fields, 'Jamie Lee', 0);
  await me.click('[data-testid="other-bank"]');
  await me.click('.MuiAutocomplete-popper [role="option"]', 1);
  await me.type('input[name="accountNumber"]', '0012345678');
  await me.choose('.DsSelect-trigger', 'acc-1', 0);
  await me.type('[data-testid="other-amount"]', '50');
  await me.choose('[data-testid="other-purpose"]', 'OTH');
  await page.locator(fields).last().click();
  await page.keyboard.type('Shared dinner', { delay: 25 });
  await me.pause();
  await me.click('form button[type="submit"]');
  await me.arrive('/reviewAndConfirm/other');
  await me.click('[data-testid="review-confirm"]');
  await me.see('[role="dialog"] input');
  await me.click('[role="dialog"] input');
  await page.keyboard.type('123456', { delay: 40 });
  await me.pause();
  await me.click('[data-testid="otp-submit"]');
  await me.arrive('/transferResult/other');
}
