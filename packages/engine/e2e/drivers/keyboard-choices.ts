// Plays a person who chooses with the keyboard where most people use the mouse: a menu item
// and the options of two dropdowns are taken with the arrow keys and Enter. The browser
// makes no click for those, so the recorder has to hear the key.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.click('[data-testid="nav-pay"]');
  await me.arrive('/paymentTransfer');
  await me.see('[data-testid="payee-table"]');
  // The menu opens with its first item in focus: Enter takes it.
  await me.click('[data-testid="payee-table"] tbody tr >> nth=0 >> button');
  await me.pause(300);
  await me.press('Enter');
  await me.see('[data-testid="payee-edit-name"]');
  await me.press('Escape');
  await me.pause(500);
  // The bank's own dropdown: open it with the mouse, choose with the keys.
  await me.click('[data-testid="card-paynow"]');
  await me.arrive('/payNow');
  await me.click('[data-testid="paynow-from-account"]');
  await me.pause(300);
  await me.press('ArrowDown');
  await me.press('Enter');
  await me.pause(300);
  // A stock Material UI dropdown, opened and chosen with the keys alone.
  await me.click('header a[href="/servicesHome"]');
  await me.arrive('/servicesHome');
  await me.see('[data-testid="services-change-password"]');
  await me.click('.DemoCard', 4);
  await me.arrive('/notificationManage');
  await me.click('.MuiAccordionSummary-root', 0);
  await me.pause(400);
  await page.locator('.MuiAccordionDetails-root >> nth=0 >> .MuiSelect-select').focus();
  await me.press('Enter');
  await me.pause(300);
  await me.press('ArrowDown');
  await me.press('Enter');
  await me.pause(300);
  await me.click('[data-testid="notify-save"]');
  await me.see('[data-testid="notify-saved"]');
}
