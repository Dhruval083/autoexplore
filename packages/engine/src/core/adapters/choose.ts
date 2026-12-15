// Picking an option: dropdowns (Material UI Select, the bank's own, native <select>),
// autocompletes and radio groups, and dropdowns that open a dialog to pick from (B-56).
// Options are picked by position or by their untranslated value, never by their words. The
// one exception is `search:` in a dialog to pick from: its words are typed into the dialog's
// search box, like the text of a `fill`, and the option that reads exactly that is picked.
import type { FoundElement } from '../commands/types.js';
import { asStepFailure, StepFailure } from '../failure.js';
import type { OptionInfo, PickerInfo, PickerOption } from '../inpage/types.js';
import { describeKind, poll, sleep, waitUntilEnabled, type ActionContext } from './shared.js';

export type OptionSpec =
  | { by: 'position'; position: number | 'last' }
  | { by: 'value'; value: string }
  | { by: 'random' };

/** Reads the `option:` line: `1`, `first`, `last`, `value=OTH`, `random`. */
export function parseOption(text: string): OptionSpec | undefined {
  const value = text.trim();
  if (/^\d+$/.test(value)) return Number(value) >= 1 ? { by: 'position', position: Number(value) } : undefined;
  if (value === 'first') return { by: 'position', position: 1 };
  if (value === 'last') return { by: 'position', position: 'last' };
  if (value === 'random') return { by: 'random' };
  if (value.startsWith('value=') && value.length > 'value='.length) return { by: 'value', value: value.slice('value='.length).trim() };
  return undefined;
}

function pickIndex(total: number, values: Array<string | null>, enabled: boolean[], spec: OptionSpec): number {
  if (total === 0) throw new StepFailure('action failed', 'The list has no options.');
  let index: number;
  if (spec.by === 'position') {
    index = spec.position === 'last' ? total - 1 : spec.position - 1;
    if (index >= total) throw new StepFailure('action failed', `Option ${spec.position} was asked for, but the list has only ${total}.`);
  } else if (spec.by === 'value') {
    index = values.indexOf(spec.value);
    if (index < 0) {
      const known = values.filter((value): value is string => value !== null && value !== '');
      throw new StepFailure('action failed', `No option has the value "${spec.value}".`, known.length > 0 ? [`Values in the list: ${known.slice(0, 12).join(', ')}`] : []);
    }
  } else {
    const usable = enabled.map((ok, position) => (ok ? position : -1)).filter((position) => position >= 0);
    if (usable.length === 0) throw new StepFailure('action failed', 'Every option in the list is disabled.');
    index = usable[Math.floor(Math.random() * usable.length)] as number;
  }
  if (!enabled[index]) throw new StepFailure('action failed', `Option ${index + 1} is disabled and cannot be picked.`);
  return index;
}

async function clickOption(context: ActionContext, options: OptionInfo[], spec: OptionSpec): Promise<number> {
  const index = pickIndex(options.length, options.map((option) => option.value), options.map((option) => option.enabled), spec);
  const handle = await context.inpage.handle((options[index] as OptionInfo).ref);
  await handle.click({ timeout: context.timeoutMs });
  await handle.dispose();
  return index;
}

/** Words compared the way a person reads them: case and spaces aside. */
const plainWords = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Reads the dialog to pick from until what it shows has not changed for a moment, so a list that
 * the app filters a little after the typing is read once it has. The last reading when the time
 * runs out. Null when the dialog closed.
 */
async function settledPicker(context: ActionContext, ref: number, maxMs: number): Promise<PickerInfo | null> {
  const QUIET_MS = 500;
  const end = Date.now() + maxMs;
  let last = '';
  let since = Date.now();
  for (;;) {
    const now = await context.inpage.call('pickerOptions', ref);
    const key = now ? now.options.map((option) => `${option.shown ? '+' : '-'}${option.text}`).join('\n') : '';
    if (key !== last) {
      last = key;
      since = Date.now();
    } else if (Date.now() - since >= QUIET_MS || now === null) {
      return now;
    }
    if (Date.now() >= end) return now;
    await sleep(100);
  }
}

/** The option of the dialog to pick, by the `search:` words alone, or by `option:` among those the search left. */
function pickInPicker(picker: PickerInfo, spec: OptionSpec | null, search: string | null): PickerOption {
  const { options } = picker;
  if (spec === null) {
    const wanted = plainWords(search ?? '');
    const shown = options.filter((option) => option.shown);
    // An option that reads exactly the words; else the only one a search box left on show.
    const exact = options.find((option) => plainWords(option.text) === wanted) ?? (picker.search !== null && shown.length === 1 ? shown[0] : undefined);
    if (!exact) {
      throw new StepFailure(
        'action failed',
        `No option in the dialog reads "${search ?? ''}".`,
        shown.length > 0 ? [`Options it shows: ${shown.slice(0, 12).map((option) => option.text).join(', ')}`] : ['It shows no options.'],
      );
    }
    if (!exact.enabled) throw new StepFailure('action failed', `The option "${exact.text}" is disabled and cannot be picked.`);
    return exact;
  }
  // With a search, `option:` counts among the options it left: those on show after typing in
  // the search box, or those whose words hold the search when there is no box.
  const pool =
    search === null
      ? options
      : picker.search !== null
        ? options.filter((option) => option.shown)
        : options.filter((option) => plainWords(option.text).includes(plainWords(search)));
  const index = pickIndex(pool.length, pool.map((option) => option.value), pool.map((option) => option.enabled), spec);
  return pool[index] as PickerOption;
}

/**
 * Picks in a dialog that the dropdown opened instead of a list (B-56): types the search, opens
 * the shut group that holds the option, clicks it, and waits for the dialog to close.
 */
async function pickFromDialog(context: ActionContext, found: FoundElement, opened: PickerInfo, spec: OptionSpec | null, search: string | null): Promise<number> {
  try {
    return await pickInDialog(context, found, opened, spec, search);
  } catch (error) {
    // A dialog left open covers the page: the steps after this one would fail for that alone.
    if ((await context.inpage.call('pickerOptions', found.ref).catch(() => null)) !== null) await context.page.keyboard.press('Escape').catch(() => undefined);
    throw error;
  }
}

async function pickInDialog(context: ActionContext, found: FoundElement, opened: PickerInfo, spec: OptionSpec | null, search: string | null): Promise<number> {
  const waitMs = Math.min(context.timeoutMs, 5000);
  let picker = opened;
  if (search !== null && picker.search !== null) {
    const box = await context.inpage.handle(picker.search);
    try {
      await box.fill(search, { timeout: context.timeoutMs });
    } finally {
      await box.dispose();
    }
    const after = await settledPicker(context, found.ref, waitMs);
    if (!after) throw new StepFailure('action failed', 'The dialog to pick from closed while its search box was being filled.');
    picker = after;
  }
  if (picker.options.length === 0) {
    throw new StepFailure('action failed', search !== null && picker.search !== null ? `The dialog shows no options after "${search}" was typed in its search box.` : 'The dialog to pick from shows no options.');
  }
  const chosen = pickInPicker(picker, spec, search);
  const position = picker.options.indexOf(chosen) + 1;
  const option = await context.inpage.handle(chosen.ref);
  try {
    if (!chosen.shown) {
      const opener = await context.inpage.call('groupOpener', chosen.ref);
      if (opener === null) throw new StepFailure('action failed', `Option ${position} is hidden, and no shut group around it was found to open.`);
      const group = await context.inpage.handle(opener);
      try {
        await group.click({ timeout: context.timeoutMs });
      } finally {
        await group.dispose();
      }
      await option.waitForElementState('visible', { timeout: waitMs }).catch(() => {
        throw new StepFailure('action failed', `Option ${position} stayed hidden after its group was opened.`);
      });
    }
    await option.click({ timeout: context.timeoutMs });
  } finally {
    await option.dispose();
  }
  const closed = await poll(async () => ((await context.inpage.call('pickerOptions', found.ref)) === null ? true : null), waitMs);
  if (!closed) throw new StepFailure('action failed', 'The option was clicked, but the dialog to pick from stayed open.');
  return position;
}

/**
 * Picks an option and returns its position, counted from 1, for the report. `spec` is the
 * `option:` line, `search` the `search:` line; at least one is given.
 */
export async function chooseOption(context: ActionContext, found: FoundElement, spec: OptionSpec | null, search: string | null = null): Promise<number> {
  await waitUntilEnabled(context, found);
  const plainListOnly = (): StepFailure =>
    new StepFailure('action failed', '"search:" works on a dropdown that opens a dialog to pick from, and this one opens a plain list. Use "option:" here.');
  try {
    if (found.info.kind === 'radio') {
      if (spec === null) throw plainListOnly();
      const radios = await context.inpage.call('radioGroup', found.ref);
      const index = pickIndex(radios.length, radios.map((radio) => radio.value), radios.map((radio) => radio.enabled), spec);
      const handle = await context.inpage.handle((radios[index] as OptionInfo).ref);
      await handle.click({ timeout: context.timeoutMs });
      await handle.dispose();
      return index + 1;
    }

    if (found.info.tag === 'select') {
      if (spec === null) throw plainListOnly();
      const options = await found.handle.evaluate((element) =>
        Array.from((element as HTMLSelectElement).options).map((option) => ({ value: option.value, enabled: !option.disabled })),
      );
      const index = pickIndex(options.length, options.map((option) => option.value), options.map((option) => option.enabled), spec);
      await found.handle.selectOption({ index }, { timeout: context.timeoutMs });
      return index + 1;
    }

    if (found.info.kind !== 'select' && found.info.kind !== 'autocomplete') {
      throw new StepFailure('action failed', `"select" works on a dropdown, an autocomplete or a radio group, and the target finds a ${describeKind(found)}.`);
    }

    // Open the list. A dropdown opens on a click; an autocomplete may need the arrow key. A
    // dropdown may open a dialog to pick from instead of a list (B-56).
    const canOpenDialog = found.info.kind === 'select';
    let options = await context.inpage.call('listboxOptions', found.ref);
    const asPicker = (info: PickerInfo | null): PickerInfo | null => (info && info.options.length > 0 ? info : null);
    let picker = canOpenDialog && (!options || options.length === 0) ? asPicker(await context.inpage.call('pickerOptions', found.ref)) : null;
    if ((!options || options.length === 0) && !picker) {
      await found.handle.click({ timeout: context.timeoutMs });
      const opened = await poll<{ list: OptionInfo[] | null; picker: PickerInfo | null }>(async () => {
        const list = await context.inpage.call('listboxOptions', found.ref);
        if (list && list.length > 0) return { list, picker: null };
        const dialog = canOpenDialog ? asPicker(await context.inpage.call('pickerOptions', found.ref)) : null;
        return dialog ? { list: null, picker: dialog } : null;
      }, found.info.kind === 'autocomplete' ? 1000 : Math.min(context.timeoutMs, 5000));
      options = opened?.list ?? null;
      picker = opened?.picker ?? null;
    }
    if (picker) return await pickFromDialog(context, found, picker, spec, search);
    if (spec === null) throw plainListOnly();
    if ((!options || options.length === 0) && found.info.kind === 'autocomplete') {
      await found.handle.press('ArrowDown');
      options = await poll(async () => {
        const list = await context.inpage.call('listboxOptions', found.ref);
        return list && list.length > 0 ? list : null;
      }, Math.min(context.timeoutMs, 5000));
    }
    if (!options || options.length === 0) {
      throw new StepFailure('action failed', 'The list of options did not open.', [
        'The tool looks for an element with role "listbox" that holds elements with role "option", or a dialog that holds options or menu items.',
      ]);
    }

    const index = await clickOption(context, options, spec);
    // Most lists close after a pick. One that allows several choices stays open: close it.
    const closed = await poll(async () => ((await context.inpage.call('listboxOptions', found.ref)) === null ? true : null), 2000);
    if (!closed) await context.page.keyboard.press('Escape');
    return index + 1;
  } catch (error) {
    throw asStepFailure(error);
  }
}
