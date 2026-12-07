// Keeps count of the requests a page is still waiting for, so settle can tell when the
// network has gone quiet.
import type { Page, Request } from 'playwright';

/** Requests that stay open for good and never mean "still loading". */
const ENDLESS = new Set(['websocket', 'eventsource', 'media', 'ping']);
/** A request still open after this long is treated as endless too (long polling, streams). */
const GIVE_UP_AFTER_MS = 10_000;

export class NetworkWatch {
  private readonly open = new Map<Request, number>();
  private last = Date.now();

  constructor(page: Page) {
    page.on('request', (request) => {
      if (ENDLESS.has(request.resourceType()) || request.url().startsWith('data:')) return;
      this.open.set(request, Date.now());
      this.last = Date.now();
    });
    const done = (request: Request): void => {
      if (this.open.delete(request)) this.last = Date.now();
    };
    page.on('requestfinished', done);
    page.on('requestfailed', done);
  }

  /** Number of requests the page is still waiting for. */
  pending(): number {
    const now = Date.now();
    let count = 0;
    for (const [request, since] of this.open) {
      if (now - since > GIVE_UP_AFTER_MS) this.open.delete(request);
      else count += 1;
    }
    return count;
  }

  /** Milliseconds since a request last started or ended. */
  quietMs(): number {
    return Date.now() - this.last;
  }
}
