// Date pickers: open the calendar and pick the day by its timestamp attribute, or by the date
// the app's React component holds for it (B-35), so no text is read. Falls back to typing
// into the field when there is no calendar button.
// This adapter is marked "confirm on the real app" in docs/ARCHITECTURE.md, section 6.2.
import type { FoundElement } from '../commands/types.js';
import { asStepFailure, StepFailure } from '../failure.js';
import type { CalendarInfo } from '../inpage/types.js';
import { poll, sleep, waitUntilEnabled, type ActionContext } from './shared.js';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Reads the `date:` line: `today`, `tomorrow`, `in 7 days`, `in 2 weeks`, `in 1 month`, or a
 * fixed day such as `2027-01-15`. Relative dates are counted from `now`.
 */
export function resolveDate(text: string, now: Date = new Date()): Date | undefined {
  const value = text.trim().toLowerCase();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (value === 'today') return today;
  if (value === 'tomorrow') return new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const relative = /^in (\d+) (day|days|week|weeks|month|months)$/.exec(value);
  if (relative) {
    const amount = Number(relative[1]);
    const unit = relative[2] ?? '';
    if (unit.startsWith('day')) return new Date(today.getFullYear(), today.getMonth(), today.getDate() + amount);
    if (unit.startsWith('week')) return new Date(today.getFullYear(), today.getMonth(), today.getDate() + amount * 7);
    // A month later on the same day, or on the last day of that month when it is shorter.
    const lastDay = new Date(today.getFullYear(), today.getMonth() + amount + 1, 0).getDate();
    return new Date(today.getFullYear(), today.getMonth() + amount, Math.min(today.getDate(), lastDay));
  }
  const fixed = DAY.exec(value);
  if (fixed) {
    const date = new Date(Number(fixed[1]), Number(fixed[2]) - 1, Number(fixed[3]));
    const real = date.getMonth() === Number(fixed[2]) - 1 && date.getDate() === Number(fixed[3]);
    return real ? date : undefined;
  }
  return undefined;
}

function sameDay(time: number, date: Date): boolean {
  const other = new Date(time);
  return other.getFullYear() === date.getFullYear() && other.getMonth() === date.getMonth() && other.getDate() === date.getDate();
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

export async function pickDate(context: ActionContext, found: FoundElement, date: Date): Promise<void> {
  await waitUntilEnabled(context, found);
  try {
    const iso = `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
    if (found.info.inputType === 'date') {
      await found.handle.fill(iso, { timeout: context.timeoutMs });
      return;
    }
    const button = await context.inpage.call('calendarButton', found.ref);
    if (button === null) {
      await found.handle.fill(`${twoDigits(date.getDate())}/${twoDigits(date.getMonth() + 1)}/${date.getFullYear()}`, { timeout: context.timeoutMs });
      return;
    }
    const opener = await context.inpage.handle(button);
    await opener.click({ timeout: context.timeoutMs });
    await opener.dispose();

    let calendar: CalendarInfo | null = await poll(() => context.inpage.call('calendar'), Math.min(context.timeoutMs, 5000));
    if (!calendar) {
      throw new StepFailure('action failed', 'The calendar did not open.', ['The tool looks for days that carry a "data-timestamp" attribute, or whose React component is given their date.']);
    }
    // At most three years of months, forward or back.
    for (let moves = 0; moves < 36; moves += 1) {
      const day = calendar.days.find((entry) => sameDay(entry.time, date));
      if (day) {
        if (!day.enabled) throw new StepFailure('action failed', `${iso} cannot be chosen: the calendar shows that day as disabled.`);
        const valueBefore = (await context.inpage.call('info', found.ref))?.value ?? null;
        const cell = await context.inpage.handle(day.ref);
        await cell.click({ timeout: context.timeoutMs });
        await cell.dispose();
        const closed = await poll(async () => ((await context.inpage.call('calendar')) === null ? true : null), 1500);
        if (!closed) {
          // A calendar that stays open may simply wait for more (a range, an OK button). If the
          // field did not change either, the day did not take: the bank greys out days it
          // refuses by colour only, without marking them disabled (SITE_NOTES 6a).
          const valueAfter = (await context.inpage.call('info', found.ref))?.value ?? null;
          if (valueAfter === valueBefore) {
            await context.page.keyboard.press('Escape');
            throw new StepFailure('action failed', `${iso} could not be picked: the calendar stayed open and the field did not change. That day may be greyed out.`);
          }
        }
        return;
      }
      const times = calendar.days.map((entry) => entry.time);
      const forward = date.getTime() > Math.max(...times);
      const mover = forward ? calendar.next : calendar.previous;
      if (mover === null) throw new StepFailure('action failed', `The calendar has no button to move ${forward ? 'forward' : 'back'} a month.`);
      const shownBefore = Math.min(...times);
      const arrow = await context.inpage.handle(mover);
      await arrow.click({ timeout: context.timeoutMs });
      await arrow.dispose();
      const moved: CalendarInfo | null = await poll(async () => {
        const next = await context.inpage.call('calendar');
        return next && next.days.length > 0 && Math.min(...next.days.map((entry) => entry.time)) !== shownBefore ? next : null;
      }, 3000);
      if (!moved) throw new StepFailure('action failed', 'The calendar did not move to another month.');
      calendar = moved;
      await sleep(50);
    }
    throw new StepFailure('action failed', `${iso} is more than three years away from the month the calendar opened on.`);
  } catch (error) {
    throw asStepFailure(error);
  }
}
