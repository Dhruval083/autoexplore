// Plays a person sending money with PayNow to a mobile number, from the home screen.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.click('[data-testid="nav-pay"]');
  await me.arrive('/paymentTransfer');
  await me.click('[data-testid="card-paynow"]');
  await me.arrive('/payNow');
  await me.click('[data-testid="paynow-tab-mobile"]');
  await me.type('input[name="mobileNumber"]', '+6581234567');
  await me.choose('[data-testid="paynow-from-account"]', 'acc-1');
  await me.type('[data-testid="paynow-amount"]', '25.00');
  await me.type('form [data-uds-component="TextField"] input', 'Test transfer', 2);
  await me.click('[data-testid="paynow-next"]');
  await me.arrive('/reviewAndConfirm/paynow');
  await me.click('[data-testid="review-confirm"]');
  await me.see('[role="dialog"] input');
  await me.click('[role="dialog"] input');
  await page.keyboard.type('123456', { delay: 40 });
  await me.pause();
  await me.click('[data-testid="otp-submit"]');
  await me.arrive('/transferResult/paynow');
}
