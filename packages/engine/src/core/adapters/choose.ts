// Picking an option: dropdowns (Material UI Select, the bank's own, native <select>),
// autocompletes and radio groups. Options are picked by position or by their untranslated
// value, never by their text.
import type { FoundElement } from '../commands/types.js';
import { asStepFailure, StepFailure } from '../failure.js';
import type { OptionInfo } from '../inpage/types.js';
import { describeKind, poll, waitUntilEnabled, type ActionContext } from './shared.js';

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

/** Picks an option and returns its position, counted from 1, for the report. */
export async function chooseOption(context: ActionContext, found: FoundElement, spec: OptionSpec): Promise<number> {
  await waitUntilEnabled(context, found);
  try {
    if (found.info.kind === 'radio') {
      const radios = await context.inpage.call('radioGroup', found.ref);
      const index = pickIndex(radios.length, radios.map((radio) => radio.value), radios.map((radio) => radio.enabled), spec);
      const handle = await context.inpage.handle((radios[index] as OptionInfo).ref);
      await handle.click({ timeout: context.timeoutMs });
      await handle.dispose();
      return index + 1;
    }

    if (found.info.tag === 'select') {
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

    // Open the list. A dropdown opens on a click; an autocomplete may need the arrow key.
    let options = await context.inpage.call('listboxOptions', found.ref);
    if (!options || options.length === 0) {
      await found.handle.click({ timeout: context.timeoutMs });
      options = await poll(async () => {
        const list = await context.inpage.call('listboxOptions', found.ref);
        return list && list.length > 0 ? list : null;
      }, found.info.kind === 'autocomplete' ? 1000 : Math.min(context.timeoutMs, 5000));
    }
    if ((!options || options.length === 0) && found.info.kind === 'autocomplete') {
      await found.handle.press('ArrowDown');
      options = await poll(async () => {
        const list = await context.inpage.call('listboxOptions', found.ref);
        return list && list.length > 0 ? list : null;
      }, Math.min(context.timeoutMs, 5000));
    }
    if (!options || options.length === 0) {
      throw new StepFailure('action failed', 'The list of options did not open.', ['The tool looks for an element with role "listbox" that holds elements with role "option".']);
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
