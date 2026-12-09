// Which addresses the browser may reach (DECISIONS B-42): the app's own host, this computer,
// and the hosts in `allow sites`. Everything else is stopped inside the browser.
import { describe, expect, it } from 'vitest';
import { isLocalHost, siteAllowed } from '../src/runner/sites.js';

const allowed = (address: string, allow: string[] = []): boolean => siteAllowed(new URL(address), 'localhost', allow);

describe('the sites the browser may reach', () => {
  it('lets the app and this computer through', () => {
    expect(allowed('http://localhost:3000/accountsDashboard')).toBe(true);
    expect(allowed('http://127.0.0.1:4000/api')).toBe(true);
    expect(allowed('http://[::1]:3000/')).toBe(true);
    expect(allowed('http://mfe.localhost:3001/remote.js')).toBe(true);
    expect(siteAllowed(new URL('https://uat.bank.test/x'), 'uat.bank.test', [])).toBe(true);
    expect(isLocalHost('127.10.0.1')).toBe(true);
  });

  it('stops every other site unless it is allowed by name or by a star', () => {
    expect(allowed('https://www.google-analytics.com/collect')).toBe(false);
    expect(allowed('https://fonts.example.com/font.woff2')).toBe(false);
    expect(allowed('https://fonts.example.com/font.woff2', ['fonts.example.com'])).toBe(true);
    expect(allowed('https://cdn.example.com/a.js', ['*.example.com'])).toBe(true);
    expect(allowed('https://example.com/a.js', ['*.example.com'])).toBe(true);
    expect(allowed('https://notexample.com/a.js', ['*.example.com'])).toBe(false);
    expect(allowed('https://localhost.evil.com/')).toBe(false);
  });

  it('leaves addresses that are not web requests alone', () => {
    expect(allowed('data:image/png;base64,AAAA')).toBe(true);
    expect(allowed('blob:http://localhost:3000/1234')).toBe(true);
  });
});
