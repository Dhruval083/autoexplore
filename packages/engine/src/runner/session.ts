// One browser, and inside it one session at a time: a browser context with a single page.
// A "fresh login" (docs/ARCHITECTURE.md, section 6.7) closes the context and opens a new one,
// which is the only way the tool ever leaves a page it cannot click its way out of.
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { InPage, installInPage, NetworkWatch, SetupError, type Config } from '../core/index.js';
import { siteAllowed } from './sites.js';

export interface BrowserChoice {
  browser: Browser;
  /** `chromium` (bundled with Playwright) or `chrome` (the installed one). */
  name: 'chromium' | 'chrome';
  /** Set when the browser named in the config could not be started and the other one was used. */
  note?: string;
}

function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split('\n')[0] ?? message;
}

/**
 * Starts the browser named in the config. When that one is not on the machine the other is
 * tried, so a locked-down machine without the bundled Chromium can still use its own Chrome.
 * The bundled Chromium is started through its "chromium" channel, which gives the same
 * browser with and without a window, so screenshots match in both modes.
 */
export async function launchBrowser(config: Config, headless: boolean): Promise<BrowserChoice> {
  const order: Array<'chromium' | 'chrome'> = config.browser.use === 'chrome' ? ['chrome', 'chromium'] : ['chromium', 'chrome'];
  const failures: string[] = [];
  for (const name of order) {
    try {
      // Ctrl+C belongs to the run: one press pauses after the journey in progress. Playwright
      // would otherwise close the browser and end the process on the first press.
      const browser = await chromium.launch({ headless, channel: name, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
      const note = name === order[0] ? undefined : `The config asks for "${order[0]}", which could not be started. Using "${name}" instead.`;
      return { browser, name, ...(note ? { note } : {}) };
    } catch (error) {
      failures.push(`${name}: ${firstLine(error)}`);
    }
  }
  throw new SetupError(
    `No browser could be started. Install the bundled one with "npx playwright install chromium", or install Google Chrome and set "browser: use: chrome" in the config.\n  ${failures.join('\n  ')}`,
  );
}

export interface AppError {
  /** `error`: an uncaught error in the page. `server`: a reply with status 500 or above. */
  kind: 'error' | 'server';
  text: string;
}

/** The live parts of a session. They are replaced together on every fresh login. */
export interface LivePage {
  context: BrowserContext;
  page: Page;
  inpage: InPage;
  network: NetworkWatch;
}

export class Session {
  readonly config: Config;
  readonly browser: Browser;
  readonly browserName: string;
  private live: LivePage | undefined;
  /** True after the login flow has passed in the current context. */
  loggedIn = false;
  /** True once tracing has been started in the current context. */
  tracing = false;
  /** Addresses (path only) this session has shown. The first visit to one gets the longer limit. */
  private readonly seen = new Set<string>();
  readonly appErrors: AppError[] = [];
  /** Tabs or windows the app opened by itself, such as a document a link opens. They are closed at once. */
  extraPagesClosed = 0;
  /**
   * While a person records, a tab the app opens stays open for them to look at, behind the
   * app's tab, which comes back to the front; nothing done in it is recorded (B-61).
   */
  keepOtherTabs = false;
  /** Requests to other sites stopped in the browser (`block other sites`). Only a count is kept. */
  blockedRequests = 0;
  /** Set once the app opened another page than home after a login: later logins check briefly (B-42). */
  loginOpensElsewhere = false;

  constructor(config: Config, choice: BrowserChoice) {
    this.config = config;
    this.browser = choice.browser;
    this.browserName = choice.name;
  }

  get current(): LivePage {
    if (!this.live) throw new Error('The session has no page yet.');
    return this.live;
  }

  get hasPage(): boolean {
    return this.live !== undefined;
  }

  hasSeen(path: string): boolean {
    return this.seen.has(path);
  }

  remember(path: string): void {
    this.seen.add(path);
  }

  /** Closes the current context, if any, and opens an empty new one. Nothing is logged in afterwards. */
  async fresh(): Promise<LivePage> {
    await this.end();
    const { width, height } = this.config.browser.windowSize;
    const context = await this.browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
    if (this.config.browser.blockOtherSites) {
      // Stopped before they leave the browser: an office proxy never asks for a password (B-42).
      const appHost = new URL(this.config.app.baseUrl).hostname;
      const allow = this.config.browser.allowSites;
      await context.route(
        (address) => !siteAllowed(address, appHost, allow),
        (route) => {
          this.blockedRequests += 1;
          void route.abort('blockedbyclient').catch(() => undefined);
        },
      );
    }
    const script = await installInPage(context, {
      testIdAttributes: this.config.testIdAttributes,
      busyIndicators: this.config.busyIndicators.map((target) => target.segments),
    });
    const page = await context.newPage();
    context.on('page', (other) => {
      if (other === page) return;
      if (this.keepOtherTabs) {
        // The browser may bring the new tab forward only after it says it opened it: once more later.
        void page.bringToFront().catch(() => undefined);
        setTimeout(() => void page.bringToFront().catch(() => undefined), 500);
        return;
      }
      // Closed the moment it opens: nothing waits for it to load, and the steps go on in the first tab.
      this.extraPagesClosed += 1;
      void other.close().catch(() => undefined);
    });
    const network = new NetworkWatch(page);
    page.on('pageerror', (error) => {
      this.appErrors.push({ kind: 'error', text: firstLine(error) });
    });
    page.on('response', (response) => {
      if (response.status() < 500) return;
      let where = response.url();
      try {
        where = new URL(response.url()).pathname;
      } catch {
        // Keep the raw address when it cannot be read.
      }
      this.appErrors.push({ kind: 'server', text: `${response.request().method()} ${where} answered ${response.status()}` });
    });
    this.live = { context, page, inpage: new InPage(page, script), network };
    return this.live;
  }

  /** Closes the current context. The next journey that needs a login gets a fresh one. */
  async end(): Promise<void> {
    const live = this.live;
    this.live = undefined;
    this.loggedIn = false;
    this.tracing = false;
    this.seen.clear();
    if (live) await live.context.close().catch(() => undefined);
  }

  async close(): Promise<void> {
    await this.end();
    await this.browser.close().catch(() => undefined);
  }
}
