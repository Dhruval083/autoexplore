// Plays a person changing how they are told about bills: an accordion, a radio group and
// a stock Material UI dropdown. On the way, a footer link that opens a new tab, which is not a step.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.click('header a[href="/servicesHome"]');
  await me.arrive('/servicesHome');
  await me.see('[data-testid="services-change-password"]');
  // A footer link that opens a new tab: the recorder leaves it out (B-34).
  await me.click('footer a', 0);
  await me.click('.DemoCard', 4);
  await me.arrive('/notificationManage');
  await me.click('.MuiAccordionSummary-root', 0);
  await me.pause(400);
  await me.click('.MuiAccordionDetails-root >> nth=0 >> input[type="radio"][value="EMAIL"]');
  await me.click('.MuiAccordionSummary-root', 1);
  await me.pause(400);
  await me.choose('.MuiAccordionDetails-root >> nth=1 >> .MuiSelect-select', '1000');
  await me.click('[data-testid="notify-save"]');
  await me.see('[data-testid="notify-saved"]');
}
