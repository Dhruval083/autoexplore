// Plays a person moving money between their own accounts, dated tomorrow, with the calendar.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.click('[data-testid="nav-pay"]');
  await me.arrive('/paymentTransfer');
  await me.click('.DemoCard', 1);
  await me.arrive('/transferToOwnAccount');
  await me.choose('[data-testid="own-from"]', 'acc-1');
  await me.choose('[data-name="toAccount"]', 'acc-2');
  await me.type('[data-testid="own-amount"]', '100');
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  // A person may click one day and then change their mind: only the last pick counts.
  await me.click('.DsDatePicker-button');
  await me.click(`.DsDatePicker-day[data-timestamp="${today.getTime()}"]`);
  await me.click('.DsDatePicker-button');
  if (tomorrow.getMonth() !== today.getMonth()) await me.click('.DsDatePicker-next');
  await me.click(`.DsDatePicker-day[data-timestamp="${tomorrow.getTime()}"]`);
  await me.click('[data-testid="own-next"]');
  await me.arrive('/reviewAndConfirm/own');
  await me.click('[data-testid="review-confirm"]');
  await me.arrive('/transferResult/own');
}
