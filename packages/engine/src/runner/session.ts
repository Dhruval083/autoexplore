// One browser, and inside it one session at a time: a browser context with a single page.
// A "fresh login" (docs/ARCHITECTURE.md, section 6.7) closes the context and opens a new one,
// which is the only way the tool ever leaves a page it cannot click its way out of.
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { InPage, installInPage, NetworkWatch, SetupError, type Config } from '../core/index.js';
import { answerFor, matchesButForQuery, type SessionMock } from '../mocks/index.js';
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
  /** The mock that answers chosen API calls in the current context (18.3). Undefined: every call goes to the app's own server. */
  mock: SessionMock | undefined;
  /** How often the current context made a call the mock answers, by API. */
  private readonly mockCalls = new Map<string, number>();
  /** A call that would have been the mock's main one without its `?...` part, as its path. */
  mockMissedByQuery: string | undefined;
  /** When true, the addresses of the page's API calls are kept in `calls`, for the explorer (18.5). */
  recordCalls = false;
  /** The API calls of the current context, in order, while `recordCalls` is on. */
  calls: string[] = [];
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

  /** How often the mock's main call was made in the current context. 0 without a mock. */
  get mockUsed(): number {
    return this.mock ? (this.mockCalls.get(this.mock.main.api) ?? 0) : 0;
  }

  /**
   * Closes the current context, if any, and opens an empty new one. Nothing is logged in
   * afterwards. Only with a mock are calls answered by the tool, until the context ends: without
   * one, no route for them exists and everything reaches the app's own server (D-49).
   */
  async fresh(mock?: SessionMock): Promise<LivePage> {
    await this.end();
    const { width, height } = this.config.browser.windowSize;
    // A call answered by a service worker never reaches a route, so a mock's session has none.
    const context = await this.browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, ...(mock ? { serviceWorkers: 'block' as const } : {}) });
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
    if (mock) await this.answerWith(context, mock);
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
    page.on('request', (request) => {
      const kind = request.resourceType();
      if (kind !== 'xhr' && kind !== 'fetch') return;
      if (this.recordCalls) this.calls.push(request.url());
      if (mock && matchesButForQuery(mock.main.matches, request.url())) this.mockMissedByQuery ??= new URL(request.url()).pathname;
    });
    page.on('response', (response) => {
      if (response.status() < 500) return;
      // An error the mock gives on purpose is not the app's.
      if (mock && answerFor(mock, response.url())) return;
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

  /** Answers the mock's calls in the browser. Asked before the route that stops other sites, because it is added later. */
  private async answerWith(context: BrowserContext, mock: SessionMock): Promise<void> {
    this.mock = mock;
    await context.route(
      (address) => answerFor(mock, address.href) !== undefined,
      (route) => {
        const address = route.request().url();
        const answer = answerFor(mock, address);
        if (answer) this.mockCalls.set(answer.api, (this.mockCalls.get(answer.api) ?? 0) + 1);
        const done = answer ? route.fulfill({ status: answer.status, contentType: 'application/json', body: answer.body }) : route.fallback();
        void done.catch(() => undefined);
      },
    );
  }

  /** Closes the current context. The next journey that needs a login gets a fresh one. */
  async end(): Promise<void> {
    const live = this.live;
    this.live = undefined;
    this.loggedIn = false;
    this.tracing = false;
    this.mock = undefined;
    this.mockCalls.clear();
    this.mockMissedByQuery = undefined;
    this.calls = [];
    this.seen.clear();
    if (live) await live.context.close().catch(() => undefined);
  }

  async close(): Promise<void> {
    await this.end();
    await this.browser.close().catch(() => undefined);
  }
}
