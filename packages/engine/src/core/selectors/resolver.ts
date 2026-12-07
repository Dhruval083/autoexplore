// The resolver: finds a step's element by trying its targets in order
// (docs/ARCHITECTURE.md, section 6.3). A pass on a later target is a "healed" step.
import type { FoundElement } from '../commands/types.js';
import { StepFailure } from '../failure.js';
import { isNavigationNoise, type InPage } from '../inpage/bridge.js';
import type { Purpose, ResolveResult } from '../inpage/types.js';
import { isTextTarget, type Target } from './grammar.js';

export interface FindOptions {
  purpose: Purpose;
  /** How long to keep looking, in milliseconds. */
  timeoutMs: number;
  /**
   * How long the first target is tried alone before the fallbacks get a turn. Without it a
   * fallback could match something else while the page is still drawing the real element.
   */
  graceMs: number;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function ask(inpage: InPage, target: Target, purpose: Purpose): Promise<ResolveResult> {
  try {
    return await inpage.call('resolve', target.segments, purpose);
  } catch (error) {
    if (!isNavigationNoise(error)) throw error;
    return { status: 'none', at: 0, count: 0 };
  }
}

/** Looks for the element until it is found or the time runs out. Answers null when it is not found. */
export async function lookForElement(
  inpage: InPage,
  targets: readonly Target[],
  options: FindOptions,
): Promise<{ found: FoundElement | null; last: Array<ResolveResult | undefined> }> {
  const started = Date.now();
  const last: Array<ResolveResult | undefined> = targets.map(() => undefined);
  for (;;) {
    const elapsed = Date.now() - started;
    for (let index = 0; index < targets.length; index += 1) {
      if (index > 0 && elapsed < options.graceMs) break;
      const target = targets[index] as Target;
      const result = await ask(inpage, target, options.purpose);
      last[index] = result;
      if (result.status === 'one') {
        const handle = await inpage.handle(result.ref).catch(() => null);
        if (handle) return { found: { ref: result.ref, handle, info: result.info, targetIndex: index, target }, last };
      }
    }
    if (Date.now() - started >= options.timeoutMs) return { found: null, last };
    await sleep(100);
  }
}

/** Explains, target by target, why nothing was found. Text-free: it never quotes the page. */
export async function explainMiss(inpage: InPage, targets: readonly Target[], last: Array<ResolveResult | undefined>): Promise<string[]> {
  const lines: string[] = [];
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index] as Target;
    const result = last[index];
    let why = 'was not tried.';
    if (result?.status === 'none' || result?.status === 'many') {
      why = await inpage.call('explain', target.segments, result.at).catch(() => (result.status === 'none' ? 'Matched nothing.' : `Matched ${result.count} elements.`));
    } else if (result?.status === 'wrong kind') {
      why = `Finds a ${result.kind ?? `<${result.tag}>`}, which this command cannot be used on.`;
    } else if (result?.status === 'invalid') {
      why = result.message;
    }
    lines.push(`${target.raw}: ${why}`);
  }
  const lastTarget = targets[targets.length - 1];
  if (lastTarget && isTextTarget(lastTarget)) {
    lines.push('A text target works only in the language it was recorded in. The app may be showing a different language.');
  }
  return lines;
}

/** Finds the element or throws a StepFailure that says why not. */
export async function findElement(inpage: InPage, targets: readonly Target[], options: FindOptions): Promise<FoundElement> {
  if (targets.length === 0) throw new StepFailure('file error', 'The step has no target.');
  const { found, last } = await lookForElement(inpage, targets, options);
  if (found) return found;
  const detail = await explainMiss(inpage, targets, last);
  const wrongKind = last.find((result) => result?.status === 'wrong kind');
  if (wrongKind && last.every((result) => result?.status === 'wrong kind' || result === undefined)) {
    throw new StepFailure('action failed', 'The target finds an element, but not one this command can be used on.', detail);
  }
  const many = last.some((result) => result?.status === 'many');
  const message = targets.length === 1
    ? (many ? 'The target matches more than one element.' : 'The target matched nothing on the page.')
    : 'None of the step\'s targets matched exactly one element.';
  throw new StepFailure('not found', message, detail);
}
