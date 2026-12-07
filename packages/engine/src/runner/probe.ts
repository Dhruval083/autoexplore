// `autoexplore probe`: describes how the page in front of it is built (docs/CLI_COMMANDS.md,
// section 3.3). It reads the page and, with `--popups`, opens each dropdown, autocomplete
// and date picker once and closes it with Escape. It never picks an option, types into a
// field or presses a button of the app.
import type { Page } from 'playwright';
import { lookForElement, parseTarget, poll, sleep, type InPage, type Kind, type ProbeFacts, type ProbeRequest } from '../core/index.js';
import type { PopupFinding } from './probe-report.js';

export interface ProbeOptions {
  /** Describe only this kind. */
  only: Kind | null;
  /** List the app's own class names too. */
  ownClasses: boolean;
  /** Open each dropdown, autocomplete and date picker once. */
  popups: boolean;
}

export interface ProbeResult {
  facts: ProbeFacts;
  /** Null when popups were not asked for. */
  popups: PopupFinding[] | null;
}

/** The kinds that open a popup, in the order they are tried. */
const POPUP_KINDS: Kind[] = ['select', 'autocomplete', 'date'];
/** How many of one kind are opened. A page with twenty dropdowns built the same way needs no twenty entries. */
const POPUPS_PER_KIND = 4;

async function openOne(page: Page, inpage: InPage, kind: Kind, position: number, total: number, request: ProbeRequest): Promise<PopupFinding> {
  const finding: PopupFinding = { kind, position, total, outcome: 'not opened' };
  const parsed = parseTarget(`${kind}[${position}]`);
  if (!parsed.ok) return { ...finding, outcome: 'not opened: could not be looked for' };
  const { found } = await lookForElement(inpage, [parsed.target], { purpose: 'any', timeoutMs: 0, graceMs: 0 });
  if (!found) return { ...finding, outcome: 'not opened: not found again' };
  try {
    if (!found.info.visible || !found.info.enabled) return { ...finding, outcome: 'not opened: it is disabled' };
    if (kind === 'select' && found.info.tag === 'select') return { ...finding, outcome: 'not opened: a native select, the browser draws its list' };
    if (kind === 'date' && found.info.inputType === 'date') return { ...finding, outcome: 'not opened: a native date input, the browser draws its calendar' };

    await inpage.call('probeMark');
    let handled: string;
    if (kind === 'date') {
      const button = await inpage.call('calendarButton', found.ref);
      if (button === null) return { ...finding, outcome: 'not opened: no calendar button found, the tool would type the date' };
      const opener = await inpage.handle(button);
      await opener.click({ timeout: 3000 });
      await opener.dispose();
      const calendar = await poll(() => inpage.call('calendar'), 2500);
      handled = calendar
        ? `tool found ${calendar.days.length} days, ${calendar.days.filter((day) => day.enabled).length} can be picked, next month button: ${calendar.next !== null ? 'yes' : 'no'}, previous: ${calendar.previous !== null ? 'yes' : 'no'}`
        : 'tool found no days (by data-timestamp or the date React gives each day)';
    } else {
      await found.handle.click({ timeout: 3000 });
      const listed = async () => {
        const list = await inpage.call('listboxOptions', found.ref);
        return list && list.length > 0 ? list : null;
      };
      let options = await poll(listed, kind === 'autocomplete' ? 1000 : 2500);
      if (!options && kind === 'autocomplete') {
        await found.handle.press('ArrowDown');
        options = await poll(listed, 2000);
      }
      handled = options
        ? `tool found ${options.length} options, ${options.filter((option) => option.value !== null && option.value !== '').length} with a value`
        : 'tool found no options (it looks for role listbox and role option)';
    }
    // Let the popup finish opening before it is described.
    await sleep(300);
    const popup = await inpage.call('probeNew', request);

    let closed = true;
    if (popup.roots.length > 0 || !handled.includes('found no')) {
      await page.keyboard.press('Escape');
      closed = (await poll(async () => ((await inpage.call('probeClosed')) ? true : null), 2000)) === true;
      await sleep(150);
    }
    return { ...finding, outcome: 'opened', found: handled, popup, closed };
  } catch (error) {
    const message = error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error);
    // Playwright's message may quote the page. Only say that it failed.
    return { ...finding, outcome: `not opened: the click failed (${/Timeout/i.test(message) ? 'timed out' : 'error'})` };
  } finally {
    await found.handle.dispose().catch(() => undefined);
  }
}

/** Describes the page as it is now. With `popups`, opens what can be opened, one after the other. */
export async function probePage(page: Page, inpage: InPage, options: ProbeOptions): Promise<ProbeResult> {
  const request: ProbeRequest = { only: options.only, ownClasses: options.ownClasses };
  const facts = await inpage.call('probe', request);
  if (!options.popups) return { facts, popups: null };

  const popups: PopupFinding[] = [];
  for (const kind of POPUP_KINDS) {
    if (options.only !== null && options.only !== kind) continue;
    const total = facts.page.kinds[kind] ?? 0;
    for (let position = 1; position <= Math.min(total, POPUPS_PER_KIND); position += 1) {
      const finding = await openOne(page, inpage, kind, position, total, request);
      popups.push(finding);
      // A popup that stays open would be in the way of the next one, and of the person.
      if (finding.closed === false) return { facts, popups };
    }
  }
  return { facts, popups };
}
