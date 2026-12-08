// Plays a person who knows the promo code the rules cannot guess: used when `explore` asks for
// help with a form (ask mode and --resolve, check AC). The tool has already typed its own value.
import type { Page } from 'playwright';
import { personOn } from './person.js';

export default async function person(page: Page): Promise<void> {
  const me = personOn(page);
  await me.see('[data-testid="promo-code"]');
  await me.retype('[data-testid="promo-code"]', 'DEMO-2026');
  await me.click('[data-testid="promo-apply"]');
  await me.see('[data-testid="promo-applied"]');
}
