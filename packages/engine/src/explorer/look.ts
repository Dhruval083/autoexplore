// What the page shows now, read by the page script (docs/ARCHITECTURE.md, 7.2): for the crawl,
// and for a replay that notes what a screen offers (18.6).
import { asPageScript, isNavigationNoise, type Seed } from '../core/index.js';
import type { Session } from '../runner/index.js';
import { discoverMain, type PageLook } from './actions/inpage.js';

const DISCOVER = asPageScript(discoverMain);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type Discover = { __autoexploreDiscover?: (rowsPerList?: number, errorWords?: readonly string[]) => PageLook | null };

export interface Seen {
  look: PageLook;
  title: string;
}

/** Reads the page. Retried while the page is still being replaced. */
export async function lookAt(session: Session, seed: Pick<Seed, 'limits' | 'errorWords'>): Promise<Seen> {
  for (let attempt = 0; ; attempt += 1) {
    const { page, inpage } = session.current;
    try {
      const screen = await inpage.call('screen');
      const discover = ({ rows, words }: { rows: number; words: string[] }): PageLook | null => (window as unknown as Discover).__autoexploreDiscover?.(rows, words) ?? null;
      const settings = { rows: seed.limits.rowsPerList, words: seed.errorWords };
      let look = await page.evaluate(discover, settings);
      if (look === null) {
        await page.evaluate(DISCOVER);
        look = await page.evaluate(discover, settings);
      }
      if (look === null) throw new Error('The explorer page script could not be loaded into the page.');
      return { look, title: screen.title };
    } catch (error) {
      if (attempt >= 4 || !isNavigationNoise(error)) throw error;
      await sleep(400);
    }
  }
}
