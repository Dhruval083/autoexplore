// Plays a person applying for a card: three steps, a radio group, a dropdown, a wrong value
// that is corrected, and a terms checkbox.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.click('header a[href="/servicesHome"]');
  await me.arrive('/servicesHome');
  await me.see('[data-testid="services-card-apply"]');
  await me.click('[data-testid="services-card-apply"]');
  await me.arrive('/cardApply');
  await me.click('input[type="radio"][value="GOLD"]');
  await me.click('[data-testid="card-next-1"]');
  await me.pause(500);
  await me.choose('[data-testid="card-employment"]', 'EMP');
  await me.type('input[name="annualIncome"]', '40000');
  await me.retype('input[name="annualIncome"]', '60000');
  await me.click('main .MuiButton-contained');
  await me.pause(500);
  await me.click('[data-testid="card-terms"]');
  await me.click('[data-testid="card-submit"]');
  await me.arrive('/cardApplyResult');
}
