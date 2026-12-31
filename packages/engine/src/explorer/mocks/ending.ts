// Where a mock leads when a journey's next step cannot be done with it: the screen is read and
// a journey of its own is planned that ends there (docs/ARCHITECTURE.md, 18.5).
import { asPageScript, isBlankPage, type WrittenStep } from '../../core/index.js';
import type { Session } from '../../runner/index.js';
import { discoverMain, type PageLook } from '../actions/inpage.js';
import { routePattern } from '../graph/fingerprint.js';
import { isFilledSnapshot, routeForStep } from '../journeys/plan.js';

const DISCOVER = asPageScript(discoverMain);

export type Ending =
  | { ok: true; overlay: PageLook['overlay']; route: string; name: string }
  /** Nothing to picture: a white page, or the development overlay of an app that crashed. */
  | { ok: false; why: string };

/** The screen the page shows now. */
export async function readEnding(session: Session, homeRoute: string): Promise<Ending> {
  const { page, inpage } = session.current;
  if (await isBlankPage(inpage)) return { ok: false, why: 'the page turns white' };
  type Discover = { __autoexploreDiscover?: () => PageLook | null };
  const read = (): PageLook | null => (window as unknown as Discover).__autoexploreDiscover?.() ?? null;
  let look = await page.evaluate(read);
  if (look === null) {
    await page.evaluate(DISCOVER);
    look = await page.evaluate(read);
  }
  if (look === null) return { ok: false, why: 'the page could not be read' };
  if (look.error?.kind === 'crash') return { ok: false, why: 'the app crashes' };
  const { title } = await inpage.call('screen');
  const route = routePattern(look.path);
  const name = look.overlay === null && route === homeRoute ? 'Home' : title !== '' ? title : look.overlay === 'dialog' ? `Dialog on ${route}` : route;
  return { ok: true, overlay: look.overlay, route, name };
}

const sameCheck = (a: WrittenStep | undefined, b: WrittenStep): boolean =>
  a !== undefined && a.command === 'on screen' && (b.targets.length > 0 ? a.targets.includes('dialog') : a.targets.length === 0 && a.details['route'] === b.details['route']);

/**
 * The steps of the journey that ends where the mock leads: those that worked, a check of the
 * screen unless the last of them is that check, and a snapshot.
 */
export function stepsToEnding(steps: readonly WrittenStep[], stoppedAt: number, ending: Extract<Ending, { ok: true }>): WrittenStep[] {
  const kept = steps.slice(0, stoppedAt);
  let ignore: string[] = [];
  const last = kept[kept.length - 1];
  if (last?.command === 'snapshot' && !isFilledSnapshot(last)) {
    // It pictures the screen the journey ends on, so it moves behind the check of that screen.
    ignore = last.ignore ?? [];
    kept.pop();
  }
  const check: WrittenStep =
    ending.overlay === 'dialog'
      ? { command: 'on screen', name: ending.name, targets: ['dialog'], details: {} }
      : { command: 'on screen', name: ending.name, targets: [], details: { route: routeForStep(ending.route) } };
  if (!sameCheck(kept[kept.length - 1], check)) kept.push(check);
  kept.push({ command: 'snapshot', name: '', targets: [], details: {}, ...(ignore.length > 0 ? { ignore } : {}) });
  return kept;
}
