// Plays a person moving money between their own accounts, dated tomorrow, with the calendar
// and its month dropdown.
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
  // A person may click one day and then change their mind: only the last pick counts. The days
  // carry no date attribute, like the bank's (B-35), so the person finds them by their number.
  await me.click('.DsInput-end');
  await me.click(`.DsDatePicker-day:text-is("${today.getDate()}")`);
  await me.click('.DsInput-end');
  // The second time through the month dropdown: choosing a month is part of picking the date, not a step.
  await me.click('.DsDatePicker-month');
  await me.click('.DsDatePicker-monthOption', tomorrow.getMonth());
  if (tomorrow.getFullYear() !== today.getFullYear()) {
    await me.click('.DsDatePicker-year');
    await me.click('.DsDatePicker-yearOption', 1);
  }
  await me.click(`.DsDatePicker-day:text-is("${tomorrow.getDate()}")`);
  await me.click('[data-testid="own-next"]');
  await me.arrive('/reviewAndConfirm/own');
  await me.click('[data-testid="review-confirm"]');
  await me.arrive('/transferResult/own');
}
