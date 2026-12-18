// Plays a person subscribing to savings bonds (B-61): opens Wealth and the Savings bonds card,
// opens the three documents by their titles (each opens a PDF in a new tab, which stays open
// while recording) and presses Continue once it is on.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.click('header a[href="/wealthHome"]');
  await me.arrive('/wealthHome');
  await me.click('[data-testid="wealth-bonds"]');
  await me.arrive('/savingsBonds');
  await me.see('[data-testid="bonds-continue"]');
  for (const title of ['General terms and conditions', 'Subscription terms and conditions', 'Product information memo']) {
    await me.click(`a:has-text("${title}")`);
    await me.pause(700);
    await page.bringToFront();
  }
  await page.waitForFunction(() => !(document.querySelector('[data-testid="bonds-continue"]') as HTMLButtonElement | null)?.disabled);
  await me.click('[data-testid="bonds-continue"]');
  await me.arrive('/savingsBondsReady');
}
