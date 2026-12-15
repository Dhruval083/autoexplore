// Plays a person paying a bill (B-56): the Biller field opens a dialog with a search box and
// groups, so the person presses the field, types a part of a biller's name, and clicks the biller.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.click('[data-testid="nav-pay"]');
  await me.arrive('/paymentTransfer');
  await me.click('[data-testid="payhub-tab-bills"]');
  await me.click('[data-testid="card-pay-bill"]');
  await me.arrive('/payBills');
  await me.click('[data-testid="bills-biller"]');
  await me.see('[role="dialog"] input[type="text"]');
  await me.type('[role="dialog"] input[type="text"]', 'Water');
  await me.click('[role="dialog"] [role="menuitem"]:has-text("Island Water")');
  await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
  await me.pause(500);
  await me.type('input[name="billReference"]', '12345678');
  await me.choose('.DsSelect-trigger', 'acc-1', 0);
  await me.type('[data-testid="bills-amount"]', '80');
  await me.click('[data-testid="bills-next"]');
  await me.arrive('/reviewAndConfirm/bills');
}
