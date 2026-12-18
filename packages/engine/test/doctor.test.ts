// B-62: doctor gives a slow login page time. A real local server on 127.0.0.1, no browser.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseJourneyText } from '../src/core/index.js';
import type { FailureInfo } from '../src/report/index.js';
import { askTheApp, mayTryLoginAgain } from '../src/runner/index.js';

const servers: http.Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

async function serve(handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/auth/`;
}

describe('B-62 askTheApp', () => {
  it('B-62 asks again after a 503 and returns both statuses', async () => {
    let count = 0;
    const url = await serve((_request, response) => {
      count += 1;
      response.writeHead(count === 1 ? 503 : 200).end('x');
    });
    expect(await askTheApp(url, 5000, 100)).toEqual([503, 200]);
  });

  it('B-62 asks once when the app answers 200 at once', async () => {
    let count = 0;
    const url = await serve((_request, response) => {
      count += 1;
      response.writeHead(200).end('x');
    });
    expect(await askTheApp(url, 5000, 100)).toEqual([200]);
    expect(count).toBe(1);
  });

  it('B-62 a refused connection gives two nulls quickly', async () => {
    const url = await serve((_request, response) => response.end());
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
    const started = Date.now();
    expect(await askTheApp(url, 5000, 100)).toEqual([null, null]);
    expect(Date.now() - started).toBeLessThan(2500);
  });

  it('B-62 a server that never answers gives one null within about the limit', async () => {
    const url = await serve(() => undefined);
    const started = Date.now();
    expect(await askTheApp(url, 1500, 100)).toEqual([null]);
    const took = Date.now() - started;
    expect(took).toBeGreaterThanOrEqual(1300);
    expect(took).toBeLessThan(2500);
  });

  it('B-62 waits for a slow first answer instead of giving up', async () => {
    const url = await serve((_request, response) => {
      setTimeout(() => response.writeHead(200).end('x'), 1200);
    });
    expect(await askTheApp(url, 3000, 100)).toEqual([200]);
  });
});

const FILE = path.resolve('/tmp/b62-flows/login.yaml');
const flow = (text: string) => {
  const parsed = parseJourneyText(text, FILE);
  if (!('journey' in parsed) || !parsed.journey) throw new Error('flow did not parse');
  return parsed.journey;
};
const LOGIN = flow(`flow: Log in
steps:
  - open: /auth/
  - on screen: Sign in
    route: /auth/
  - fill: Username
    target: id=username
    with: \${login.username}
  - fill: Password
    target: id=password
    with: \${login.password}
  - click: Log in
    target: id=loginButton
  - on screen: Home
    route: /home
`);
const NO_SECRET = flow(`flow: Open home
steps:
  - open: /auth/
  - click: Home
    target: id=home
  - on screen: Home
    route: /home
`);
// Like the sample bank: the password is a secret, the user name is not.
const usesSecret = (text: string): boolean => text.includes('${login.password}');
const lineOf = (login: typeof LOGIN, command: string, name?: string): number => {
  const step = login.steps.find((entry) => entry.command === command && (name === undefined || entry.name === name));
  if (!step) throw new Error(`no ${command} step`);
  return step.line;
};
const failure = (line: number, extra: Partial<FailureInfo> = {}, file = FILE): FailureInfo => ({
  reason: 'Element not found',
  message: 'x',
  detail: [],
  step: { file, line, label: 'x', command: 'fill' },
  ...extra,
});

describe('B-62 mayTryLoginAgain', () => {
  it('B-62 true at the open step', () => {
    expect(mayTryLoginAgain(failure(lineOf(LOGIN, 'open')), LOGIN, usesSecret)).toBe(true);
  });
  it('B-62 true at the username fill', () => {
    expect(mayTryLoginAgain(failure(lineOf(LOGIN, 'fill', 'Username')), LOGIN, usesSecret)).toBe(true);
  });
  it('B-62 true at the password fill itself', () => {
    expect(mayTryLoginAgain(failure(lineOf(LOGIN, 'fill', 'Password')), LOGIN, usesSecret)).toBe(true);
  });
  it('B-62 false at the click after the password', () => {
    expect(mayTryLoginAgain(failure(lineOf(LOGIN, 'click')), LOGIN, usesSecret)).toBe(false);
  });
  it('B-62 false at the last on screen step', () => {
    const last = LOGIN.steps.at(-1);
    expect(last).toBeDefined();
    expect(mayTryLoginAgain(failure(last?.line ?? 0), LOGIN, usesSecret)).toBe(false);
  });
  it('B-62 false for a step of a different file', () => {
    expect(mayTryLoginAgain(failure(lineOf(LOGIN, 'open'), {}, path.resolve('/tmp/b62-flows/other.yaml')), LOGIN, usesSecret)).toBe(false);
  });
  it('B-62 false for line 0', () => {
    expect(mayTryLoginAgain(failure(0), LOGIN, usesSecret)).toBe(false);
  });
  it('B-62 false for a Journey file error', () => {
    expect(mayTryLoginAgain(failure(lineOf(LOGIN, 'open'), { reason: 'Journey file error' }), LOGIN, usesSecret)).toBe(false);
  });
  it('B-62 false when the shared flow failed with an Unexpected validation error', () => {
    expect(mayTryLoginAgain(failure(lineOf(LOGIN, 'open'), { reason: 'Shared flow failed', cause: 'Unexpected validation error' }), LOGIN, usesSecret)).toBe(false);
  });
  it('B-62 true when the shared flow failed with an Element not found cause', () => {
    expect(mayTryLoginAgain(failure(lineOf(LOGIN, 'open'), { reason: 'Shared flow failed', cause: 'Element not found' }), LOGIN, usesSecret)).toBe(true);
  });
  it('B-62 a flow with no secret step: true at its first step, false at a later one', () => {
    expect(mayTryLoginAgain(failure(lineOf(NO_SECRET, 'open')), NO_SECRET, usesSecret)).toBe(true);
    expect(mayTryLoginAgain(failure(lineOf(NO_SECRET, 'click')), NO_SECRET, usesSecret)).toBe(false);
  });
});
