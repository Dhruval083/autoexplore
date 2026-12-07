// Plays a person who uses the keyboard: suggestions picked with the arrow keys and Enter, a
// form sent with Enter, and a dialog closed by clicking beside it.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.click('[data-testid="nav-pay"]');
  await me.arrive('/paymentTransfer');
  await me.click('[data-testid="payee-add"]');
  await me.arrive('/payeeAdd');
  await me.type('[data-testid="payee-name"]', 'Keyboard Payee');
  // Type the first letters of the bank, then take the first suggestion with the keyboard.
  await me.type('form .MuiAutocomplete-root input', 'Lion');
  await me.press('ArrowDown');
  await me.press('Enter');
  await me.type('input[name="accountNumber"]', '1234567');
  await me.press('Enter');
  await me.arrive('/paymentTransfer');
  await me.see('[data-testid="payee-table"]');
  // Open the edit dialog and close it by clicking beside it.
  await me.click('[data-testid="payee-table"] tbody tr >> nth=0 >> button');
  await me.click('[role="menu"] [role="menuitem"]', 0);
  await me.see('[data-testid="payee-edit-name"]');
  await page.mouse.click(20, 400);
  await page.locator('[data-testid="payee-edit-name"]').waitFor({ state: 'detached' });
  await me.pause(500);
}
