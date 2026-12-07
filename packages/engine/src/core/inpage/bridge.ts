// Calls the in-page script (script.ts) from Node.
import type { BrowserContext, ElementHandle, Page } from 'playwright';
import { ladderMain } from './ladder.js';
import { probeMain } from './probe.js';
import { inpageMain } from './script.js';
import type { InPageApi, InPageOptions } from './types.js';

/**
 * A function of the engine as text that a page can run. The engine runs through tsx, which
 * may wrap functions in a `__name(...)` helper to keep their names. That helper does not
 * exist in the page, so a stand-in is defined first.
 */
export function asPageScript(main: (...args: never[]) => void, argument?: unknown): string {
  return `(() => { const __name = (fn) => fn; (${main.toString()})(${argument === undefined ? '' : JSON.stringify(argument)}); })();`;
}

/** The page scripts of the core as one text: the base script, then the ones that build on it. */
export function buildInitScript(options: InPageOptions): string {
  return [asPageScript(inpageMain, options), asPageScript(ladderMain), asPageScript(probeMain)].join('\n');
}

/** Makes every page of the context load the script before any of the app's own code runs. */
export async function installInPage(context: BrowserContext, options: InPageOptions): Promise<string> {
  const script = buildInitScript(options);
  await context.addInitScript({ content: script });
  return script;
}

type Api = { [K in keyof InPageApi]: InPageApi[K] };

/** True for the errors Playwright throws while a page is being replaced by another document. */
export function isNavigationNoise(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /Execution context was destroyed|Cannot find context|Target page, context or browser has been closed|frame was detached|navigation/i.test(message);
}

export class InPage {
  readonly page: Page;
  private readonly script: string;

  constructor(page: Page, script: string) {
    this.page = page;
    this.script = script;
  }

  /** Calls one function of the in-page API and returns its (plain data) result. */
  async call<K extends keyof Api>(name: K, ...args: Parameters<Api[K]>): Promise<Awaited<ReturnType<Api[K]>>> {
    const run = () =>
      this.page.evaluate(
        ([method, parameters]) => {
          const api = (window as unknown as { __autoexplore?: Record<string, (...values: unknown[]) => unknown> }).__autoexplore;
          if (!api) return { missing: true as const };
          return { missing: false as const, value: api[method as string]?.(...(parameters as unknown[])) };
        },
        [name, args] as const,
      );
    let answer = await run();
    if (answer.missing) {
      // The page was opened before the script could be installed (for example about:blank).
      await this.page.evaluate(this.script);
      answer = await run();
    }
    if (answer.missing) throw new Error('The AutoExplore page script could not be loaded into the page.');
    return answer.value as Awaited<ReturnType<Api[K]>>;
  }

  /** The element behind a reference returned by `resolve`. */
  async handle(ref: number): Promise<ElementHandle<Element>> {
    const handle = await this.page.evaluateHandle(
      (wanted) => (window as unknown as { __autoexplore: InPageApi }).__autoexplore.element(wanted),
      ref,
    );
    const element = handle.asElement();
    if (!element) {
      await handle.dispose();
      throw new Error('The element disappeared from the page before it could be used.');
    }
    return element as ElementHandle<Element>;
  }
}
