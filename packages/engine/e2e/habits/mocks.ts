// Browser checks for B-65: mocks, other answers for chosen API calls (docs/ARCHITECTURE.md,
// section 18). Run with
//   cd packages/engine && xvfb-run -a npx tsx e2e/habits/mocks.ts
// A tiny app on 127.0.0.1:3306: a login, a home page and three areas (Cards, Alerts, Profile)
// whose pages call /api/... for JSON in the envelope of the team's services. The server counts
// every call it answers and marks its answers `source: server`; the mock files say
// `source: mock`. Each page tells the server which of the two it got (a beacon to /seen), so a
// check can compare what the pages saw with what the server answered. The real `autoexplore`
// command does the work, in temp folders.
// AUTOEXPLORE_BIN names another copy of the command, to see that a check fails when a rule of
// the tool is broken there.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const PORT = 3306;
const BIN = process.env['AUTOEXPLORE_BIN'] ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'autoexplore.js');
const PASSWORD = 'Demo@1234';
const KEY = 'sentinel-applitools-key-b65';
const QUERY = 'sentinel-query-b65';

// ---------------------------------------------------------------- the app

/** What happened at the server, in order: a call it answered, or what a page says it got. */
interface Entry {
  kind: 'served' | 'seen';
  api: string;
  source: string;
}
const traffic: Entry[] = [];

const envelope = (body: object, code = '00000'): object => ({ serviceResponse: { responseHeader: { responseContext: { responseCode: code, responseDescription: code === '00000' ? 'Success' : 'The service is not available' } }, responseBody: body } });

const APIS: Record<string, [string, object]> = {
  '/api/login/session.json': ['LOGIN_SESSION', {}],
  '/api/home/summary.json': ['HOME_SUMMARY', { balance: '100' }],
  '/api/cards/list.json': ['CARD_LIST', { cards: ['Blue card'] }],
  '/api/cards/limits.json': ['CARD_LIMITS', { limit: '500' }],
  '/api/alerts/list.json': ['ALERT_LIST', { alerts: ['Salary paid'] }],
  '/api/profile/info.json': ['PROFILE_INFO', { user: { name: 'Demo person' } }],
  '/api/profile/prefs.json': ['PROFILE_PREFS', { theme: 'light' }],
};

const script = `<script>
async function api(name, address) {
  const data = (await (await fetch(address)).json()).serviceResponse;
  navigator.sendBeacon('/seen?api=' + name + '&source=' + data.responseBody.source);
  return { code: data.responseHeader.responseContext.responseCode, body: data.responseBody };
}
const show = (html) => { document.getElementById('content').innerHTML = html; };
const button = (id, label, to) => '<button data-testid="' + id + '" onclick="location.href=\\'' + to + '\\'">' + label + '</button>';
const dialog = () => show('<div role="dialog" aria-modal="true" aria-label="Error" style="position:fixed;inset:100px;background:#eee"><p>Something went wrong</p><button data-testid="close" onclick="location.href=\\'/home\\'">Close</button></div>');
</script>`;

const header = `<header><nav><a data-testid="nav-home" href="/home">Home</a> <a data-testid="nav-cards" href="/cards">Cards</a> <a data-testid="nav-alerts" href="/alerts">Alerts</a> <a data-testid="nav-profile" href="/profile">Profile</a> <button data-testid="nav-logout" onclick="location.href='/auth/'">Log out</button></nav></header>`;
const frame = (title: string, run = ''): string =>
  `<!doctype html><html><head><title>${title}</title></head><body style="margin:0">${header}<main><h1>${title}</h1><div id="content"></div></main>${script}<script>${run}</script></body></html>`;

const pages: Record<string, string> = {
  '/auth/': `<!doctype html><html><head><title>Login</title></head><body><main><input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="login()">Log in</button><p id="refused"></p></main>${script}<script>
async function login() {
  const answer = await api('LOGIN_SESSION', '/api/login/session.json');
  if (answer.code === '00000') location.href = '/home';
  else document.getElementById('refused').textContent = 'Login refused';
}
</script></body></html>`,
  '/home': frame('Home', `api('HOME_SUMMARY', '/api/home/summary.json').then((a) => show('<p>Balance ' + a.body.balance + '</p>'));`),
  '/cards': frame(
    'Cards',
    `Promise.all([api('CARD_LIST', '/api/cards/list.json'), api('CARD_LIMITS', '/api/cards/limits.json')]).then(([list, limits]) => {
  if (list.code !== '00000') return dialog();
  if (list.body.cards.length === 0) return show('<p>No cards yet</p>');
  show('<p>' + list.body.cards.join(', ') + '</p><p>Daily limit ' + limits.body.limit + '</p>' + button('card-details', 'Card details', '/cards/detail') + button('card-offers', 'Card offers', '/cards/offers'));
});`,
  ),
  '/cards/detail': frame('Card details'),
  '/cards/offers': frame('Card offers'),
  '/alerts': frame('Alerts', `api('ALERT_LIST', '/api/alerts/list.json').then((a) => show('<p>' + a.body.alerts.join(', ') + '</p>' + button('add-alert', 'Add alert', '/alerts/add')));`),
  '/alerts/add': frame('New alert'),
  '/profile': frame(
    'Profile',
    `Promise.all([api('PROFILE_INFO', '/api/profile/info.json'), api('PROFILE_PREFS', '/api/profile/prefs.json?session=${QUERY}')]).then(([info]) => {
  if (!info.body.user) { document.body.innerHTML = ''; return; }
  show('<p>' + info.body.user.name + '</p>' + button('change-address', 'Change address', '/profile/address'));
});`,
  ),
  '/profile/address': frame('Address'),
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/seen') {
    traffic.push({ kind: 'seen', api: url.searchParams.get('api') ?? '', source: url.searchParams.get('source') ?? '' });
    response.writeHead(204).end();
    return;
  }
  const api = APIS[url.pathname];
  if (api) {
    traffic.push({ kind: 'served', api: api[0], source: 'server' });
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(envelope({ ...api[1], source: 'server' })));
    return;
  }
  const page = pages[url.pathname === '/auth' ? '/auth/' : url.pathname];
  if (page === undefined) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end(page);
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));

// ---------------------------------------------------------------- folders

const top = mkdtempSync(path.join(tmpdir(), 'b65-mocks-'));

function put(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const json = (body: object): string => `${JSON.stringify(envelope({ ...body, source: 'mock' }), null, 2)}\n`;

const spec = (title: string, imports: string, inside: string): string =>
  `import { test } from '@playwright/test';\nimport { API_ROUTE, RESPONSE_MAPPING, RESPONSE_MESSAGE } from '../constant';\nimport { overrideResponseCodeAndMessage } from '../test.utils';\nimport { setup } from '../setup';\n${imports}\ntest('${title}', async ({ page }) => {\n${inside}\n});\n`;

/** A folder with `ws` (the workspace) and `e2e` (the front end's tests), and no mocks.yaml yet. */
function newProject(): { base: string; ws: string } {
  const base = path.join(top, 'fresh');
  const ws = path.join(base, 'ws');
  const e2e = path.join(base, 'e2e');
  put(
    path.join(e2e, 'constant.ts'),
    `export const RESPONSE_MAPPING = { SUCCESS: '00000', GENERAL_EXCEPTION: '99999' };
export const RESPONSE_MESSAGE = { SUCCESS: 'Success', GENERIC_ERROR: 'The service is not available' };
export const API_ROUTE = {
  LOGIN_SESSION: '**/api/login/session.json',
  HOME_SUMMARY: '**/api/home/summary.json',
  CARD_LIST: '**/api/cards/list.json',
  CARD_LIMITS: '**/api/cards/limits.json',
  ALERT_LIST: '**/api/alerts/list.json',
  PROFILE_INFO: '**/api/profile/info.json',
  PROFILE_PREFS: '**/api/profile/prefs.json',
  NEVER_CALLED: '**/api/never/called.json',
};
`,
  );
  const files: Record<string, object> = {
    'home/mocks/home-zero.json': { balance: '0' },
    'home/mocks/home-other.json': { balance: '777' },
    'cards/mocks/cards.json': { cards: ['Blue card'] },
    'cards/mocks/cards-empty.json': { cards: [] },
    'cards/mocks/cards-more.json': { cards: ['Blue card', 'Gold card'] },
    'cards/mocks/limits-other.json': { limit: '900' },
    'alerts/mocks/alerts-more.json': { alerts: ['Salary paid', 'Bill due'] },
    'alerts/mocks/alerts-other.json': { alerts: ['Card used'] },
    'login/mocks/login.json': {},
    'profile/mocks/profile-broken.json': {},
    'profile/mocks/prefs-other.json': { theme: 'dark' },
  };
  for (const [name, body] of Object.entries(files)) put(path.join(e2e, name), json(body));
  const one = (file: string, title: string, api: string, mock: string): void =>
    put(path.join(e2e, file), spec(title, `import answer from './mocks/${mock}.json';`, `  await setup(page, { override: { [API_ROUTE.${api}]: answer } });`));
  one('home/home.spec.ts', 'shows a zero balance', 'HOME_SUMMARY', 'home-zero');
  one('alerts/alerts.spec.ts', 'shows more alerts', 'ALERT_LIST', 'alerts-more');
  one('cards/empty.spec.ts', 'shows a text without cards', 'CARD_LIST', 'cards-empty');
  put(
    path.join(e2e, 'cards/error.spec.ts'),
    spec(
      'shows an error dialog',
      `import cards from './mocks/cards.json';`,
      `  await setup(page, { override: { [API_ROUTE.CARD_LIST]: overrideResponseCodeAndMessage({ mock: cards, responseCode: RESPONSE_MAPPING.GENERAL_EXCEPTION, responseDescription: RESPONSE_MESSAGE.GENERIC_ERROR }) } });`,
    ),
  );
  put(
    path.join(e2e, 'cards/coded.spec.ts'),
    spec(
      'shows only gold cards',
      `import cards from './mocks/cards.json';`,
      `  const gold = structuredClone(cards);\n  gold.serviceResponse.responseBody.cards = ['Gold card'];\n  await setup(page, { override: { [API_ROUTE.CARD_LIST]: gold } });`,
    ),
  );

  put(
    path.join(ws, 'autoexplore.config.yaml'),
    `app:
  base url: http://localhost:${PORT}
  login page: /auth/
  home page: /home
browser:
  use: chrome
  show window: no
timeouts:
  step: 2 seconds
  first visit to an area: 3 seconds
  settle quiet time: 200 ms
mocks:
  e2e folder: ../e2e
`,
  );
  put(path.join(ws, 'secrets.local.yaml'), `login:\n  username: demo.user\n  password: ${PASSWORD}\n`);
  put(path.join(ws, 'explore.seed.yaml'), `entry points: [Cards, Alerts, Profile]\ndo not click:\n  - Log out\nwhen stuck: park\nverify new journeys: yes\notp: "123456"\nrandom seed: 7\nerror words:\n  - Something went wrong\n`);
  put(
    path.join(ws, 'journeys/common/login.yaml'),
    `flow: Log in
steps:
  - open: /auth/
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
`,
  );
  put(path.join(ws, 'journeys/common/go-home.yaml'), `flow: Go to the home screen\nsteps:\n  - click: Home\n    target: testid=nav-home\n  - on screen: Home\n    route: /home\n`);
  return { base, ws };
}

/** The mocks a person adds by hand to what was drafted. */
const BY_HAND = `
cards-full:
  HOME_SUMMARY: home/mocks/home-other.json
  CARD_LIMITS: cards/mocks/limits-other.json
  CARD_LIST: cards/mocks/cards-more.json
  main api: CARD_LIST
alerts-other:
  ALERT_LIST: alerts/mocks/alerts-other.json
login-refused:
  LOGIN_SESSION:
    file: login/mocks/login.json
    response code: "90001"
profile-broken:
  PROFILE_INFO: profile/mocks/profile-broken.json
prefs-other:
  PROFILE_PREFS: profile/mocks/prefs-other.json
never-called:
  NEVER_CALLED: login/mocks/login.json
switched-off:
  ALERT_LIST: alerts/mocks/alerts-other.json
  skip: yes
`;

/** A copy of a project, so that one crawl serves several checks. */
function copyOf(from: { base: string }, name: string): { base: string; ws: string } {
  const base = path.join(top, name);
  cpSync(from.base, base, { recursive: true });
  return { base, ws: path.join(base, 'ws') };
}

function filesUnder(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .sort()
    .flatMap((name) => {
      const full = path.join(folder, name);
      return statSync(full).isDirectory() ? filesUnder(full) : [full];
    });
}

/** The journey files under journeys/<part>, by their path relative to it. */
function journeys(ws: string, part = 'generated'): Record<string, string> {
  const folder = path.join(ws, 'journeys', part);
  return Object.fromEntries(
    filesUnder(folder)
      .filter((file) => file.endsWith('.yaml'))
      .map((file) => [path.relative(folder, file).split(path.sep).join('/'), readFileSync(file, 'utf8')]),
  );
}

const runWith = (text: string): string[] => /run with:\s*\[([^\]]*)\]/.exec(text)?.[1]?.split(',').map((name) => name.trim()) ?? [];
/** The generated journeys that are played with a mock, retired ones left out. */
const users = (ws: string, mock: string): string[] => Object.entries(journeys(ws)).filter(([file, text]) => !file.startsWith('_retired/') && runWith(text).includes(mock)).map(([file]) => file);

// ---------------------------------------------------------------- the command

interface Result {
  code: number;
  out: string;
  /** What happened at the server while the command ran. */
  traffic: Entry[];
  /** How much of it had happened when the mock pass began. */
  beforeMocks: number;
}

const everyOutput: string[] = [];

function cli(ws: string, ...args: string[]): Promise<Result> {
  return new Promise((resolve, reject) => {
    const start = traffic.length;
    let beforeMocks: number | null = null;
    const child = spawn(process.execPath, [BIN, ...args], { cwd: ws, env: { ...process.env, AUTOEXPLORE_NO_OPEN: '1', APPLITOOLS_API_KEY: KEY }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const more = (chunk: Buffer): void => {
      out += chunk.toString();
      if (beforeMocks === null && /Trying \d+ mocks? on/.test(out)) beforeMocks = traffic.length - start;
    };
    child.stdout.on('data', more);
    child.stderr.on('data', more);
    child.on('error', reject);
    const limit = setTimeout(() => child.kill('SIGKILL'), 4 * 60_000);
    child.on('close', (code) => {
      clearTimeout(limit);
      // A beacon can arrive after the browser has closed.
      setTimeout(() => {
        const mine = traffic.slice(start);
        everyOutput.push(out);
        console.log(`--- ${path.basename(path.dirname(ws))}: autoexplore ${args.join(' ')} -> ${code ?? 'killed'}\n${out}`);
        resolve({ code: code ?? 137, out, traffic: mine, beforeMocks: beforeMocks ?? mine.length });
      }, 300);
    });
  });
}

/** Calls by API: those the server answered, those the pages got from it, those they got from the tool. */
function tally(entries: Entry[]): { served: Record<string, number>; fromServer: Record<string, number>; fromTool: Record<string, number> } {
  const result = { served: {} as Record<string, number>, fromServer: {} as Record<string, number>, fromTool: {} as Record<string, number> };
  for (const entry of entries) {
    const into = entry.kind === 'served' ? result.served : entry.source === 'server' ? result.fromServer : result.fromTool;
    into[entry.api] = (into[entry.api] ?? 0) + 1;
  }
  return result;
}
const sorted = (counts: Record<string, number>): string => JSON.stringify(Object.fromEntries(Object.entries(counts).sort()));
const seenOf = (entries: Entry[]): string[] => entries.filter((entry) => entry.kind === 'seen').map((entry) => `${entry.api}=${entry.source}`);

/** Every call reached the server, and no page got an answer of the tool. */
function allFromServer(entries: Entry[]): { ok: boolean; detail: string } {
  const counts = tally(entries);
  const total = Object.values(counts.served).reduce((a, b) => a + b, 0);
  const ok = total > 0 && sorted(counts.served) === sorted(counts.fromServer) && Object.keys(counts.fromTool).length === 0;
  return { ok, detail: `${total} calls answered by the server; pages got from it ${sorted(counts.fromServer)}, from the tool ${sorted(counts.fromTool)}${ok ? '' : `; server counted ${sorted(counts.served)}`}` };
}

interface Play {
  id: string;
  mock?: string;
  status: string;
  login: string;
  failure?: { reason: string; message: string };
  warnings: string[];
}
function playsOf(ws: string, out: string): Play[] {
  const id = /Run (\S+) finished/.exec(out)?.[1];
  if (!id) return [];
  const run = JSON.parse(readFileSync(path.join(ws, 'reports', id, 'results.json'), 'utf8')) as { plan: Array<{ id: string }>; results: Record<string, Play> };
  return run.plan.map((entry) => run.results[entry.id] as Play);
}
const short = (play: Play): string => `${play.id}:${play.status}`;

// ---------------------------------------------------------------- the checks

const checks: Array<[string, boolean, string]> = [];
const check = (name: string, passed: boolean, detail: string): void => {
  checks.push([`B-65 ${name}`, passed, detail]);
  console.log(`${passed ? 'PASS' : 'FAIL'}  B-65 ${name}: ${detail}`);
};

async function part(name: string, run: () => Promise<void>): Promise<void> {
  const started = Date.now();
  try {
    await run();
  } catch (error) {
    check(`${name}: the check ran`, false, error instanceof Error ? (error.stack ?? error.message) : String(error));
  }
  console.log(`(${name}: ${Math.round((Date.now() - started) / 1000)} s)`);
}

const started = Date.now();
const fresh = newProject();
const mocksFile = (ws: string): string => path.join(ws, 'mocks.yaml');

// ---- 2. the draft command
await part('draft', async () => {
  const first = await cli(fresh.ws, 'mocks');
  const text = readFileSync(mocksFile(fresh.ws), 'utf8');
  const names = Object.keys(parse(text) as object).sort();
  check('draft: autoexplore mocks drafts the mocks of the specs', first.code === 0 && names.join(' ') === 'alerts-more cards-empty cards-general-exception home-zero', `exit ${first.code}; ${names.join(' ')}`);
  const listFile = path.join(fresh.ws, 'reports', 'mocks-not-drafted.md');
  const list = existsSync(listFile) ? readFileSync(listFile, 'utf8') : '';
  check('draft: the test that cannot be drafted is printed and listed', first.out.includes('shows only gold cards') && list.includes('cards/coded.spec.ts') && list.includes('shows only gold cards'), list.split('\n').filter((line) => line.includes('coded')).join(' ') || 'not listed');
  const second = await cli(fresh.ws, 'mocks');
  check('draft: a second time adds nothing', second.code === 0 && readFileSync(mocksFile(fresh.ws), 'utf8') === text && second.out.includes('0 new'), second.out.split('\n')[0] ?? '');
});
writeFileSync(mocksFile(fresh.ws), readFileSync(mocksFile(fresh.ws), 'utf8') + BY_HAND);

// ---- explore --no-mocks: the crawl and nothing else (also the ground for later checks)
const plain = copyOf(fresh, 'no-mocks');
await part('explore --no-mocks', async () => {
  const explored = await cli(plain.ws, 'explore', '--headless', '--no-mocks');
  const written = journeys(plain.ws);
  check(
    'explore --no-mocks tries no mock and writes no run with',
    explored.code === 0 && !/Trying/.test(explored.out) && Object.keys(written).length > 0 && Object.values(written).every((text) => !text.includes('run with')),
    `exit ${explored.code}; journeys ${Object.keys(written).join(' ')}`,
  );
  const fixed = allFromServer(explored.traffic);
  check('fixed rule: explore --no-mocks, with a mocks.yaml that matches, gets every answer from the server', fixed.ok, fixed.detail);
});

await part('run without run with', async () => {
  const run = await cli(plain.ws, 'run', '--all', '--headless');
  const fixed = allFromServer(run.traffic);
  check('fixed rule: run of journeys without run with gets every answer from the server', run.code === 0 && fixed.ok, `exit ${run.code}; ${fixed.detail}`);
});

// ---- the full explore
const full = copyOf(fresh, 'full');
let explored: Result | undefined;
await part('explore', async () => {
  explored = await cli(full.ws, 'explore', '--headless');
  const { out } = explored;
  const written = journeys(full.ws);
  const files = Object.keys(written).join(' ');
  check('explore ends well and tries the mocks', explored.code === 0 && /Trying \d+ mocks/.test(out), `exit ${explored.code}; journeys ${files}`);
  const early = allFromServer(explored.traffic.slice(0, explored.beforeMocks));
  check('fixed rule: the crawl and the journey writing of explore get every answer from the server', early.ok && explored.beforeMocks < explored.traffic.length, `before the mock pass: ${early.detail}`);
  const whole = tally(explored.traffic);
  check('fixed rule: in the whole explore every call the server did not answer is one a mock answered', sorted(whole.served) === sorted(whole.fromServer) && Object.keys(whole.fromTool).length > 0, `server ${sorted(whole.served)}; pages got from the tool ${sorted(whole.fromTool)}`);

  const [same] = users(full.ws, 'alerts-more');
  check('explore: same steps gives run with: [default, <mock>]', users(full.ws, 'alerts-more').length === 1 && runWith(written[same ?? ''] ?? '')[0] === 'default' && (same ?? '').startsWith('alerts/'), `alerts-more on ${users(full.ws, 'alerts-more').join(' ') || 'no journey'}: [${runWith(written[same ?? ''] ?? '').join(', ')}]`);

  const [empty] = users(full.ws, 'cards-empty');
  const emptyText = written[empty ?? ''] ?? '';
  const emptySteps = (parse(emptyText || 'steps: []') as { steps: Array<Record<string, unknown>> }).steps;
  const emptyKinds = emptySteps.map((step: Record<string, unknown> | string) => (typeof step === 'string' ? step : Object.keys(step)[0]));
  check(
    'explore: an empty answer that takes the next button away gives <name>-with-<mock>.yaml ending on that screen',
    (empty ?? '').endsWith('-with-cards-empty.yaml') && runWith(emptyText).join() === 'cards-empty' && emptyText.includes('route: /cards\n') && emptyKinds.at(-1) === 'snapshot' && emptyKinds.at(-2) === 'on screen' && !emptyText.includes('click: Card details') && !emptyText.includes('click: Card offers'),
    `${empty ?? 'no journey'}: ${emptyKinds.join(', ')}`,
  );

  const [error] = users(full.ws, 'cards-general-exception');
  const errorText = written[error ?? ''] ?? '';
  const inErrors = Object.keys(written).filter((file) => file.startsWith('_errors/'));
  check(
    'explore: an error code that opens a dialog gives a journey ending at the dialog, not in _errors/',
    (error ?? '').endsWith('-with-cards-general-exception.yaml') && !(error ?? '').startsWith('_') && /on screen:.*\n\s+target: dialog\n\s+- snapshot/.test(errorText) && inErrors.length === 0,
    `${error ?? 'no journey'}; _errors/: ${inErrors.join(' ') || 'none'}`,
  );

  const home = written['home/home-page.yaml'] ?? '';
  check('explore: a mock for the call of the home page gives home/home-page.yaml', users(full.ws, 'home-zero').join() === 'home/home-page.yaml' && !home.includes('click:'), `home-zero on ${users(full.ws, 'home-zero').join(' ') || 'no journey'}; run with [${runWith(home).join(', ')}]`);

  const combo = users(full.ws, 'cards-full');
  check('explore: a mock with several APIs is tried by its main API only', combo.length === 1 && (combo[0] ?? '').startsWith('cards/') && !runWith(home).includes('cards-full') && !out.includes('Trying cards-full on home/'), `cards-full on ${combo.join(' ') || 'no journey'}`);

  const coverage = readFileSync(path.join(full.ws, 'reports', 'coverage.md'), 'utf8');
  const mocksPart = coverage.split('\n## Mocks')[1]?.split('\n## ')[0] ?? '';
  const row = (mock: string): string => mocksPart.split('\n').find((line) => line.startsWith(`| ${mock} `)) ?? '';
  check('explore: a mock that breaks the login is listed as a login mock and gets no journey', users(full.ws, 'login-refused').length === 0 && /login/i.test(row('login-refused')) && row('login-refused').includes('not used') && !Object.keys(written).some((file) => file.includes('login-refused')), row('login-refused') || 'no row');
  check('explore: a mock that turns the page white is listed with the reason and gets no journey', users(full.ws, 'profile-broken').length === 0 && row('profile-broken').includes('turns white') && !Object.keys(written).some((file) => file.includes('profile-broken')), row('profile-broken') || 'no row');
  check('explore: the coverage report says why the other mocks are not used', row('never-called').includes('No journey') && row('switched-off').includes('skip: yes') && row('prefs-other').includes('?...'), [row('never-called'), row('switched-off'), row('prefs-other')].join('  '));
});

// ---- 6. run
const running = copyOf(full, 'run');
await part('run', async () => {
  const alerts = Object.keys(journeys(full.ws)).find((file) => users(full.ws, 'alerts-more').includes(file)) as string;
  const manual = (name: string, title: string, mocks: string, steps: string): void => put(path.join(running.ws, 'journeys/manual', name), `journey: ${title}\nuse:\n  - common/login\n  - run with: [${mocks}]\nsteps:\n${steps}`);
  // Written in the form of the journeys the tool wrote.
  const form = journeys(full.ws)[alerts] as string;
  const useBlock = /use:[\s\S]*?(?=\nsteps:)/.exec(form)?.[0] ?? '';
  const homeOnly = `  - on screen: Home\n    route: /home\n  - snapshot\n`;
  const openAlerts = `  - click: Alerts\n    target: testid=nav-alerts\n  - on screen: Alerts\n    route: /alerts\n  - snapshot\n`;
  if (useBlock.includes('- ')) {
    manual('extra/not-used.yaml', 'Mock never called', 'default, alerts-more', homeOnly);
    manual('extra/two-mocks.yaml', 'Alerts with two mocks', 'default, alerts-more, alerts-other, switched-off', openAlerts);
  } else {
    const written = (mocks: string, title: string, steps: string): string => `${form.slice(0, form.indexOf('use:')).replace(/^journey:.*$/m, `journey: ${title}`)}${useBlock.replace(/run with:.*/, `run with: [${mocks}]`)}\nsteps:\n${steps}`;
    put(path.join(running.ws, 'journeys/manual/extra/not-used.yaml'), written('default, alerts-more', 'Mock never called', homeOnly));
    put(path.join(running.ws, 'journeys/manual/extra/two-mocks.yaml'), written('default, alerts-more, alerts-other, switched-off', 'Alerts with two mocks', openAlerts));
  }

  // A mock that answers with status 500, on a journey of its own.
  writeFileSync(mocksFile(running.ws), `${readFileSync(mocksFile(running.ws), 'utf8')}alerts-500:\n  ALERT_LIST:\n    file: alerts/mocks/alerts-other.json\n    status: 500\n`);
  put(path.join(running.ws, 'journeys/manual/extra/status-500.yaml'), `journey: Alerts with a status 500\nuse: common/login\nrun with: [alerts-500]\nsteps:\n${openAlerts}`);

  const without = await cli(running.ws, 'run', '--all', '--headless', '--no-mocks');
  const withoutPlays = playsOf(running.ws, without.out);
  const fixed = allFromServer(without.traffic);
  check('run --no-mocks plays no mock', without.code === 0 && withoutPlays.length > 0 && withoutPlays.every((play) => play.mock === undefined && play.status === 'passed'), `exit ${without.code}; ${withoutPlays.map(short).join(' ')}`);
  check('fixed rule: the default plays of journeys with run with get every answer from the server', fixed.ok, fixed.detail);

  const all = await cli(running.ws, 'run', '--all', '--headless');
  const plays = playsOf(running.ws, all.out);
  const firstMock = plays.findIndex((play) => play.mock !== undefined);
  const defaults = plays.filter((play) => play.mock === undefined);
  const expected = seenOf(without.traffic);
  const actual = seenOf(all.traffic);
  check(
    'fixed rule: in run all default plays come before the first play with a mock',
    firstMock > 0 && firstMock === defaults.length && defaults.length === withoutPlays.length && JSON.stringify(actual.slice(0, expected.length)) === JSON.stringify(expected),
    `${defaults.length} default plays, first mock play at ${firstMock + 1} of ${plays.length}; the first ${expected.length} answers ${JSON.stringify(actual.slice(0, expected.length)) === JSON.stringify(expected) ? 'equal' : 'differ from'} those of --no-mocks (all from the server)`,
  );
  const own = plays.filter((play) => play.mock !== undefined && /-with-|home-page/.test(play.id));
  check('run: the journeys explore wrote for mocks pass', own.length >= 3 && own.every((play) => play.status === 'passed'), own.map(short).join(' '));
  const notUsed = plays.find((play) => play.id.includes('not-used') && play.mock === 'alerts-more');
  const notUsedDefault = plays.find((play) => play.id.includes('not-used') && play.mock === undefined);
  check('run: a journey whose mock is never called fails with "Mock not used"', all.code === 1 && notUsed?.status === 'failed' && notUsed.failure?.reason === 'Mock not used' && notUsedDefault?.status === 'passed', `exit ${all.code}; ${notUsed ? `${short(notUsed)} ${notUsed.failure?.reason ?? ''}` : 'no such play'}`);
  const others = plays.filter((play) => play !== notUsed && play.status !== 'passed');
  check('run: every other play passes', others.length === 0, others.map((play) => `${short(play)} ${play.failure?.message ?? ''}`).join('; ') || `${plays.length - 1} passed`);
  const two = plays.filter((play) => play.id.includes('two-mocks'));
  check('run: two mocks on one journey give two plays with fresh logins, and skip: yes gives none', two.map((play) => play.mock ?? 'default').join(' ') === 'default alerts-more alerts-other' && two.filter((play) => play.mock).every((play) => play.login === 'fresh' && play.status === 'passed'), two.map((play) => `${play.mock ?? 'default'}:${play.status}:${play.login}`).join(' '));

  const broken = plays.find((play) => play.mock === 'alerts-500');
  check('run: the status 500 of a mock is not reported as an app error', broken?.status === 'passed' && !broken.warnings.some((warning) => warning.includes('The app reported')), broken ? `${short(broken)}; warnings: ${broken.warnings.join(' ') || 'none'}` : 'no such play');

  // A wrong e2e folder: a setup mistake only when a journey of the run names a mock.
  const wrongFolder = (from: { base: string }, name: string): string => {
    const { ws } = copyOf(from, name);
    const config = path.join(ws, 'autoexplore.config.yaml');
    writeFileSync(config, readFileSync(config, 'utf8').replace('e2e folder: ../e2e', 'e2e folder: ../nowhere'));
    return ws;
  };
  const named = await cli(wrongFolder(running, 'wrong-folder'), 'run', '--all', '--headless');
  check('run: a wrong e2e folder is exit code 2 when a journey names a mock', named.code === 2 && named.out.includes('does not exist') && named.traffic.length === 0, `exit ${named.code}; ${named.traffic.length} calls; ${named.out.split('\n')[0] ?? ''}`);
  const unnamed = await cli(wrongFolder(plain, 'wrong-folder-unused'), 'run', 'journeys/generated/alerts', '--headless');
  check('run: a wrong e2e folder does not matter when no journey names a mock', unnamed.code === 0 && unnamed.traffic.length > 0, `exit ${unnamed.code}`);

  // Only the chosen calls: the plays of one journey with the mock that has three APIs.
  const [combo] = users(full.ws, 'cards-full');
  const only = copyOf(full, 'one-journey');
  const file = path.join(only.ws, 'journeys/generated', combo ?? '');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/run with:\s*\[[^\]]*\]/, 'run with: [cards-full]'));
  const one = await cli(only.ws, 'run', `journeys/generated/${combo}`, '--headless');
  const counts = tally(one.traffic);
  const tool = Object.keys(counts.fromTool).sort().join(' ');
  check(
    'run: only the calls of the chosen mock are answered by the tool, the others reach the server',
    one.code === 0 && tool === 'CARD_LIMITS CARD_LIST HOME_SUMMARY' && sorted(counts.served) === sorted(counts.fromServer) && (counts.served['LOGIN_SESSION'] ?? 0) === 1 && !('CARD_LIST' in counts.served),
    `exit ${one.code}; from the tool ${sorted(counts.fromTool)}; from the server ${sorted(counts.served)}`,
  );
  check('run: all APIs of a mock with several are answered', tool === 'CARD_LIMITS CARD_LIST HOME_SUMMARY', tool);
});

interface Trial {
  mock: string;
  file: string;
  outcome: string;
}
/** What the mock pass remembers of its tries. */
function trialsOf(ws: string): Trial[] {
  const state = JSON.parse(readFileSync(path.join(ws, '.autoexplore/mocks.json'), 'utf8')) as { trials: Record<string, { on: Record<string, { outcome: string }> }> };
  return Object.entries(state.trials).flatMap(([mock, { on }]) => Object.entries(on).map(([file, { outcome }]) => ({ mock, file, outcome })));
}
const triedIn = (out: string): string[] => out.split('\n').map((line) => line.trim()).filter((line) => /^(Trying \S+ on |Replaying )/.test(line)).sort();

// ---- 7, 8, 9 and the normal explore do not count calls, each has its own copy: they run side by side.
// ---- 7. explore --only-mocks
const again = copyOf(full, 'only-mocks');
const onlyMocks = part('only-mocks', async () => {
  put(path.join(again.ws, 'journeys/manual/kept/names-a-mock.yaml'), `# A person wrote this.   \njourney: Kept by a person\nuse:\n  - common/login\n  - run with: [default, home-zero]\nsteps:\n  - on screen: Home\n    route: /home\n  - snapshot\n`);
  const manualBytes = (): string => JSON.stringify(journeys(again.ws, 'manual'));
  const manualBefore = manualBytes();
  const before = JSON.stringify(journeys(again.ws));
  const yamlBefore = readFileSync(mocksFile(again.ws), 'utf8');
  // Only what failed or was not called is tried again (18.5, point 4).
  const earlier = trialsOf(again.ws);
  const lineOf = (trial: Trial): string => `Trying ${trial.mock} on ${trial.file}`;
  const retried = earlier.filter((trial) => trial.outcome === 'failed' || trial.outcome === 'not called').map(lineOf).sort();
  const crawlFile = path.join(again.ws, '.autoexplore/explore/crawl.json');
  const actions = (): number => (JSON.parse(readFileSync(crawlFile, 'utf8')) as { counters: { actions: number } }).counters.actions;
  const actionsBefore = actions();

  const second = await cli(again.ws, 'explore', '--only-mocks', '--headless');
  check('only-mocks does not crawl', second.code === 0 && !second.out.includes('Crawling') && actions() === actionsBefore, `exit ${second.code}; ${actions()} clicks in the saved crawl, ${actionsBefore} before`);
  check('only-mocks changes no file the second time', JSON.stringify(journeys(again.ws)) === before && manualBytes() === manualBefore && readFileSync(mocksFile(again.ws), 'utf8') === yamlBefore, 'journeys and mocks.yaml compared byte for byte');
  const tried = triedIn(second.out);
  check(
    'only-mocks tries only what failed or was not called the second time: nothing used by a journey and no login mock (18.5, point 4)',
    retried.length > 0 && JSON.stringify(tried) === JSON.stringify(retried) && earlier.some((trial) => trial.outcome === 'login') && earlier.some((trial) => trial.outcome === 'same steps'),
    `tried ${tried.join('; ') || 'nothing'}; expected ${retried.join('; ') || 'nothing'}`,
  );

  // A JSON file changes: the empty list now holds cards, so the journey's steps work again.
  writeFileSync(path.join(again.base, 'e2e/cards/mocks/cards-empty.json'), json({ cards: ['Silver card'] }));
  // A new mock, for every journey that makes its call.
  // And one that changes no text, on a call of the home page: no journey is played with it.
  put(path.join(again.base, 'e2e/home/mocks/home-same.json'), json({ balance: '100' }));
  writeFileSync(mocksFile(again.ws), `${readFileSync(mocksFile(again.ws), 'utf8')}limits-high:\n  CARD_LIMITS: cards/mocks/limits-other.json\n  try on: every journey\nhome-same:\n  HOME_SUMMARY: home/mocks/home-same.json\n  try on: every journey\n`);
  const [oldTwin] = users(again.ws, 'cards-empty');
  const changed = await cli(again.ws, 'explore', '--only-mocks', '--headless');
  const nowOn = users(again.ws, 'cards-empty');
  check('only-mocks tries a mock again after its JSON changed, and retires the journey it wrote for it', /Trying cards-empty on /.test(changed.out) && oldTwin !== undefined && !existsSync(path.join(again.ws, 'journeys/generated', oldTwin)) && existsSync(path.join(again.ws, 'journeys/generated/_retired', oldTwin)) && nowOn.length === 1 && !(nowOn[0] ?? '').includes('-with-'), `was ${oldTwin ?? 'nowhere'}, now ${nowOn.join(' ') || 'nowhere'}`);
  const high = users(again.ws, 'limits-high');
  check('only-mocks tries a new mock; try on: every journey of a mock wins over the config', /Trying limits-high on /.test(changed.out) && high.length >= 2 && high.every((file) => file.startsWith('cards/')), high.join(' ') || 'nowhere');

  // Two mocks leave mocks.yaml.
  const text = readFileSync(mocksFile(again.ws), 'utf8')
    .replace(/(^#.*\n)?^alerts-more:\n(^ .*\n)+/m, '')
    .replace(/(^#.*\n)?^cards-general-exception:\n(^ .*\n)+/m, '');
  writeFileSync(mocksFile(again.ws), text);
  const [errorTwin] = users(again.ws, 'cards-general-exception');
  const [alerts] = users(again.ws, 'alerts-more');
  const unchanged = trialsOf(again.ws).filter((trial) => trial.mock === 'home-same');
  const removed = await cli(again.ws, 'explore', '--only-mocks', '--headless');
  const after = journeys(again.ws);
  const triedLast = triedIn(removed.out);
  check(
    'only-mocks does not try again a mock that changed no text',
    unchanged.length > 0 && unchanged.every((trial) => trial.outcome === 'no change') && triedLast.length > 0 && !triedLast.some((line) => /Trying (home-same|limits-high) /.test(line)),
    `home-same: ${unchanged.map((trial) => trial.outcome).join(', ')}; tried ${triedLast.join('; ') || 'nothing'}`,
  );
  check('only-mocks takes away names that mocks.yaml no longer has', removed.code === 0 && alerts !== undefined && users(again.ws, 'alerts-more').length === 0 && runWith(after[alerts] ?? '').includes('default'), `${alerts ?? 'no journey'}: [${runWith(after[alerts ?? ''] ?? '').join(', ')}]`);
  check('only-mocks retires its own journey when its mock is gone', errorTwin !== undefined && after[errorTwin] === undefined && after[`_retired/${errorTwin}`] !== undefined, errorTwin ?? 'there was none');
  check('a file under journeys/manual/ is never changed', manualBytes() === manualBefore, 'compared byte for byte after three runs of --only-mocks');
});

// ---- 8. every journey
const everyJourney = part('every journey', async () => {
  const every = copyOf(plain, 'every');
  const config = path.join(every.ws, 'autoexplore.config.yaml');
  writeFileSync(config, `${readFileSync(config, 'utf8')}  try mocks on: every journey\n`);
  writeFileSync(mocksFile(every.ws), `cards-full:\n  CARD_LIST: cards/mocks/cards-more.json\nalerts-other:\n  ALERT_LIST: alerts/mocks/alerts-other.json\nlimits-short:\n  CARD_LIMITS: cards/mocks/limits-other.json\n  try on: shortest journey\n`);
  const result = await cli(every.ws, 'explore', '--only-mocks', '--headless');
  const cardJourneys = Object.keys(journeys(every.ws)).filter((file) => file.startsWith('cards/'));
  const onAll = users(every.ws, 'cards-full');
  check('try mocks on: every journey uses a mock on every journey that makes its call', result.code === 0 && cardJourneys.length >= 2 && cardJourneys.every((file) => onAll.includes(file)), `card journeys ${cardJourneys.join(' ')}; cards-full on ${onAll.join(' ') || 'none'}`);
  check('the default, shortest journey, uses a mock on one journey, and try on: of a mock wins', users(every.ws, 'limits-short').length === 1 && users(full.ws, 'cards-full').length === 1, `limits-short on ${users(every.ws, 'limits-short').join(' ') || 'none'}; cards-full with the default on ${users(full.ws, 'cards-full').join(' ')}`);
});

// ---- 9. the budget
const budget = part('budget', async () => {
  const slow = copyOf(plain, 'budget');
  const cut = await cli(slow.ws, 'explore', '--only-mocks', '--headless', '--budget', '1 second');
  // Before the next run writes the report again.
  const listed = readFileSync(path.join(slow.ws, 'reports', 'coverage.md'), 'utf8');
  const notReached = listed.split('\n').filter((line) => line.includes('Not tried to the end'));
  check('a budget that is too short lists what was not reached', cut.code === 0 && /the time for mocks ran out/.test(cut.out) && notReached.length > 0, `${notReached.length} mocks listed in the coverage report; ${cut.out.split('\n').find((line) => line.startsWith('Mocks:')) ?? ''}`);
  const rest = await cli(slow.ws, 'explore', '--only-mocks', '--headless');
  const coverage = readFileSync(path.join(slow.ws, 'reports', 'coverage.md'), 'utf8');
  const used = ['alerts-more', 'cards-empty', 'cards-general-exception', 'home-zero', 'cards-full', 'alerts-other'].filter((mock) => users(slow.ws, mock).length > 0);
  check('the next --only-mocks goes on', rest.code === 0 && used.length === 6 && !coverage.includes('Not tried to the end'), `used now: ${used.join(' ')}`);
});

// ---- a normal explore, with a crawl, after one that tried the mocks: of one area, to keep it short
const normal = part('normal explore', async () => {
  const later = copyOf(full, 'normal');
  const failed = trialsOf(later.ws).filter((trial) => trial.outcome === 'failed');
  const result = await cli(later.ws, 'explore', '--area', 'Profile', '--headless');
  const tried = triedIn(result.out);
  check(
    'a normal explore does not try the failed ones again when nothing changed',
    result.code === 0 && /^Mocks: /m.test(result.out) && failed.some((trial) => trial.mock === 'profile-broken' && trial.file.startsWith('profile/')) && !tried.some((line) => line.startsWith('Trying profile-broken ')),
    `exit ${result.code}; failed before: ${failed.map((trial) => `${trial.mock} on ${trial.file}`).join(', ')}; tried ${tried.join('; ') || 'nothing'}`,
  );
});

await Promise.all([onlyMocks, everyJourney, budget, normal]);

// ---- 10. nothing secret in what is printed or reported
await part('secrets', async () => {
  const roots = readdirSync(top).map((name) => path.join(top, name, 'ws'));
  const reports = roots.flatMap((ws) => filesUnder(path.join(ws, 'reports')).filter((file) => /\.(md|html|json|txt|csv|yaml)$/.test(file)));
  const texts: Array<[string, string]> = [...everyOutput.map((out, index): [string, string] => [`output ${index + 1}`, out]), ...reports.map((file): [string, string] => [path.relative(top, file), readFileSync(file, 'utf8')])];
  const found = (needle: string): string => texts.filter(([, text]) => text.includes(needle)).map(([name]) => name).slice(0, 5).join(', ');
  check('the password is in nothing printed or reported', found(PASSWORD) === '', found(PASSWORD) || `${texts.length} texts read`);
  check('the Applitools key is in nothing printed or reported', found(KEY) === '', found(KEY) || `${texts.length} texts read`);
  check('the ?... part of an address is in nothing printed or reported', found(QUERY) === '', found(QUERY) || `${texts.length} texts read`);
  const address = `http://localhost:${PORT}/api/`;
  check('no full address of an API call is in what is printed or reported', found(address) === '', found(address) || `${texts.length} texts read`);
});

server.close();

console.log('\n--- checks');
let ok = true;
for (const [name, passed, detail] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
  if (!passed) ok = false;
}
console.log(`${checks.filter((entry) => entry[1]).length} of ${checks.length} checks passed in ${Math.round((Date.now() - started) / 1000)} s.`);
console.log(ok ? 'MOCKS CHECK PASSED' : 'MOCKS CHECK FAILED');
if (ok) rmSync(top, { recursive: true, force: true });
else console.log(`The folders were kept: ${top}`);
process.exit(ok ? 0 : 1);
