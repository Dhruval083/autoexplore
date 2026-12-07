// Settle: waiting until the page is quiet, without fixed sleeps.
// The rules are in docs/ARCHITECTURE.md, section 6.5.
import { isNavigationNoise, type InPage } from '../inpage/bridge.js';
import type { PageState } from '../inpage/types.js';
import type { NetworkWatch } from './network.js';

export interface PageMark {
  /** The address when the mark was made. */
  url: string;
  /** The mark kept inside the page, or null when the page could not be asked. */
  id: string | null;
}

export interface SettleOptions {
  /** How long everything must stay unchanged, in milliseconds. */
  quietMs: number;
  /** The normal limit for the wait. */
  limitMs: number;
  /** The longer limit for an address this session has not shown before. */
  firstVisitLimitMs: number;
  /** The page as it was before the action. Without it the address is not expected to change. */
  before?: PageMark;
  /** True when this session has already shown the address (path only). */
  seenBefore: (path: string) => boolean;
}

export interface SettleResult {
  settled: boolean;
  waitedMs: number;
  /** True when the action changed the address. */
  addressChanged: boolean;
  /** False when the address changed but the page itself never did (B-04). */
  contentChanged: boolean;
  /** What was still going on when the wait ran out, in plain words. */
  stillBusy: string[];
  path: string;
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Remembers the page as it is now, so a later settle can tell whether it really changed. */
export async function markPage(inpage: InPage): Promise<PageMark> {
  const url = inpage.page.url();
  try {
    return { url, id: await inpage.call('mark') };
  } catch (error) {
    if (!isNavigationNoise(error)) throw error;
    return { url, id: null };
  }
}

export async function settle(inpage: InPage, network: NetworkWatch, options: SettleOptions): Promise<SettleResult> {
  const { page } = inpage;
  const started = Date.now();
  const startPath = options.before ? pathOf(options.before.url) : pathOf(page.url());
  // After an action the page gets at least one quiet time to react, even when nothing seems to
  // move at first. A plain check (no `before`) may answer at once when the page is already quiet.
  let lastUrl = options.before?.url ?? page.url();
  let urlStableSince = options.before ? started : 0;
  let contentChanged = false;
  let limit = options.limitMs;

  for (;;) {
    const url = page.url();
    if (url !== lastUrl) {
      lastUrl = url;
      urlStableSince = Date.now();
    }
    const path = pathOf(url);
    const addressChanged = path !== startPath;
    // The first visit to a part of the app may load a whole bundle: give it the longer limit.
    if (addressChanged && !options.seenBefore(path)) limit = Math.max(limit, options.firstVisitLimitMs);

    let state: PageState | null = null;
    try {
      state = await inpage.call('state', options.before?.id ?? null);
    } catch (error) {
      if (!isNavigationNoise(error)) throw error;
    }
    if (state?.changed) contentChanged = true;

    const stillBusy: string[] = [];
    if (Date.now() - urlStableSince < options.quietMs) stillBusy.push('the address was still changing');
    if (network.pending() > 0 || network.quietMs() < options.quietMs) stillBusy.push('requests were still being answered');
    if (!state || !state.loaded) stillBusy.push('the document was still loading');
    else {
      if (state.quietMs < options.quietMs) stillBusy.push('the page was still changing');
      if (state.busy) stillBusy.push('a loading indicator was still showing');
    }
    const waitingForContent = addressChanged && options.before !== undefined && !contentChanged;
    if (waitingForContent) stillBusy.push('the address had changed but the page had not');

    const waitedMs = Date.now() - started;
    if (stillBusy.length === 0) return { settled: true, waitedMs, addressChanged, contentChanged: contentChanged || !addressChanged, stillBusy, path };
    if (waitedMs >= limit) return { settled: false, waitedMs, addressChanged, contentChanged: !waitingForContent, stillBusy, path };
    await sleep(50);
  }
}

/**
 * Blank page check (docs/ARCHITECTURE.md, section 6.6): the page shows nothing outside the
 * shell, and still shows nothing after one extra wait.
 */
export async function isBlankPage(inpage: InPage, extraWaitMs = 1000): Promise<boolean> {
  const ask = async (): Promise<boolean> => {
    try {
      return await inpage.call('isBlank');
    } catch (error) {
      if (!isNavigationNoise(error)) throw error;
      return false;
    }
  };
  if (!(await ask())) return false;
  await sleep(extraWaitMs);
  return ask();
}
