// Plays a person looking after saved payees: a menu behind an icon button, a dialog that is
// closed with Escape, a dialog that is saved, and a delete that is confirmed.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  const rowButton = '[data-testid="payee-table"] tbody tr >> nth=0 >> button';
  await me.click('[data-testid="nav-pay"]');
  await me.arrive('/paymentTransfer');
  await me.see('[data-testid="payee-table"]');
  // Open the menu and change one's mind.
  await me.click(rowButton);
  await me.press('Escape');
  // Edit, and give up with Escape.
  await me.click(rowButton);
  await me.click('[role="menu"] [role="menuitem"]', 0);
  await me.see('[data-testid="payee-edit-name"]');
  await me.press('Escape');
  await me.pause(500);
  // Edit for real.
  await me.click(rowButton);
  await me.click('[role="menu"] [role="menuitem"]', 0);
  await me.see('[data-testid="payee-edit-name"]');
  await me.retype('[data-testid="payee-edit-name"]', 'Renamed Payee');
  await me.click('[data-testid="payee-edit-save"]');
  await page.locator('[data-testid="payee-edit-save"]').waitFor({ state: 'detached' });
  await me.pause(500);
  // Delete.
  await me.click(rowButton);
  await me.click('[role="menu"] [role="menuitem"]', 1);
  await me.see('[data-testid="payee-delete-confirm"]');
  await me.click('[data-testid="payee-delete-confirm"]');
  await page.locator('[data-testid="payee-delete-confirm"]').waitFor({ state: 'detached' });
  await me.pause(500);
}
