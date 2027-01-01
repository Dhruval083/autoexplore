// Browser checks for B-66: exploring what a mock brings (docs/ARCHITECTURE.md, section 18.6).
// Run with
//   cd packages/engine && xvfb-run -a npx tsx e2e/habits/mock-new-things.ts
// A tiny app on 127.0.0.1:3307: a login, a home page and three areas (Cards, Alerts, Help) whose
// pages call /api/... for JSON in the envelope of the team's services. The mock files say their
// own name as `source`, the server says `server`. A page that once got a mocked answer keeps the
// name, and every click tells the server which button it was and under which mock. So a check can
// say what was clicked while a mock was in use. Each workspace logs in under its own name, so the
// real `autoexplore` command can run in several temp folders side by side.
//
// The card page has "Block card" (Confirm, Cancel, a result), which `card-blocked` turns into
// "Unblock card" on the same test id. In most workspaces that is the only way through the page, so
// the journey under the mock has to stop before the button. In the "zq-small" ones the page also
// has "Card details", a shorter journey that works with the mock.
// AUTOEXPLORE_BIN names another copy of the command, to see that a check fails when a rule of
// the tool is broken there.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 3307;
const BIN = process.env['AUTOEXPLORE_BIN'] ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'autoexplore.js');

// ---------------------------------------------------------------- the app

/** A call the server answered, or what a page says it got, in order. */
interface Entry {
  who: string;
  kind: 'served' | 'seen';
  api: string;
  source: string;
}
interface Click {
  who: string;
  /** The mock the page had got an answer of, or '' for the app's own data. */
  mock: string;
  id: string;
  label: string;
}
const traffic: Entry[] = [];
const clicks: Click[] = [];

const envelope = (body: object, code = '00000'): object => ({ serviceResponse: { responseHeader: { responseContext: { responseCode: code, responseDescription: code === '00000' ? 'Success' : 'The service is not available' } }, responseBody: body } });

const APIS: Record<string, [string, object]> = {
  '/api/login/session.json': ['LOGIN_SESSION', {}],
  '/api/home/summary.json': ['HOME_SUMMARY', { balance: '100' }],
  '/api/cards/state.json': ['CARD_STATE', { state: 'active' }],
  '/api/alerts/list.json': ['ALERT_LIST', { total: '30.00', alerts: ['Paid 10.00 on 01/01/2026', 'Paid 20.00 on 02/01/2026'] }],
};

const script = `<script>
const note = (path, fields) => navigator.sendBeacon(path + '?' + new URLSearchParams({ who: sessionStorage.who || '', ...fields }));
document.addEventListener('click', (event) => {
  const thing = event.target.closest('button, a');
  if (thing) note('/click', { mock: sessionStorage.mock || '', id: thing.dataset.testid || thing.id, label: thing.textContent });
}, true);
async function api(name, address) {
  const data = (await (await fetch(address, { headers: { 'x-who': sessionStorage.who || '' } })).json()).serviceResponse;
  const source = data.responseBody.source;
  if (source !== 'server') sessionStorage.mock = source;
  note('/seen', { api: name, source });
  return { code: data.responseHeader.responseContext.responseCode, body: data.responseBody };
}
const show = (html) => { document.getElementById('content').innerHTML = html; };
const button = (id, label, run) => '<button data-testid="' + id + '" onclick="' + run + '">' + label + '</button> ';
const go = (to) => 'location.href=\\'' + to + '\\'';
const popup = () => document.body.insertAdjacentHTML('beforeend', '<div role="dialog" aria-modal="true" aria-label="Error" style="position:fixed;inset:0;background:#eee;z-index:10"><h2>Something went wrong</h2>' + button('popup-ok', 'OK', go('/home')) + button('popup-retry', 'Try again', 'location.reload()') + '</div>');
// "Block card?" and every dialog like it: a heading, Confirm and Cancel.
const ask = (heading, to) => document.body.insertAdjacentHTML('beforeend', '<div role="dialog" aria-modal="true" aria-label="' + heading + '" style="position:fixed;inset:60px;background:#eee"><h2>' + heading + '</h2>' + button('dialog-confirm', 'Confirm', go(to)) + button('dialog-cancel', 'Cancel', 'this.parentElement.remove()') + '</div>');
</script>`;

const header = `<header><nav><a data-testid="nav-home" href="/home">Home</a> <a data-testid="nav-cards" href="/cards">Cards</a> <a data-testid="nav-alerts" href="/alerts">Alerts</a> <a data-testid="nav-help" href="/help">Help</a> <button data-testid="nav-logout" onclick="location.href='/auth/'">Log out</button></nav></header>`;
const frame = (title: string, run = ''): string =>
  `<!doctype html><html><head><title>${title}</title></head><body style="margin:0">${script}${header}<main><h1>${title}</h1><div id="content"></div></main><script>${run}</script></body></html>`;

/** A page with one input and its main button, as Material UI draws them. */
const formPage = (title: string, id: string, label: string, run: string): string =>
  frame(
    title,
    `show('<div class="MuiFormControl-root"><label for="${id}">${label}</label><input id="${id}" name="${id}"></div><button class="MuiButton-contained" data-testid="${id}-send" id="send">Send</button><div id="answer"></div>');
document.getElementById('send').onclick = () => { ${run} };`,
  );

const pages: Record<string, string> = {
  '/auth/': `<!doctype html><html><head><title>Login</title></head><body>${script}<main><input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="login()">Log in</button></main><script>
async function login() {
  sessionStorage.who = document.getElementById('username').value;
  if ((await api('LOGIN_SESSION', '/api/login/session.json')).code === '00000') location.href = '/home';
}
</script></body></html>`,
  '/home': frame('Home', `api('HOME_SUMMARY', '/api/home/summary.json').then((a) => show('<p>Balance ' + a.body.balance + '</p>'));`),
  '/help': frame('Help', `show(button('help-limits', 'Card limits', go('/cards/limits')));`),
  '/cards': frame(
    'Cards',
    `api('CARD_STATE', '/api/cards/state.json').then((a) => {
  if (a.code !== '00000') return popup();
  const blocked = a.body.state === 'blocked';
  const word = blocked ? 'Unblock card' : 'Block card';
  show('<p data-testid="card-note">Your card</p>'
    + button('card-toggle', word, "ask('" + word + "?', '" + (blocked ? '/cards/unblocked' : '/cards/blocked') + "')")
    + ((sessionStorage.who || '').startsWith('zq-small') ? button('card-details', 'Card details', go('/cards/details')) : '')
    + (blocked
      ? button('card-see', 'See limits', go('/cards/limits'))
        + button('card-why', 'Why blocked?', "document.querySelector('[data-testid=card-note]').textContent='Because of a report'")
        + button('card-close', 'Close card', "ask('Close card?', '/cards/closed')")
        // Heading and build as the app's own "Block card?".
        + button('card-freeze', 'Freeze card', "ask('Block card?', '/cards/frozen')")
        + button('card-replace', 'Report replacement', go('/cards/replace'))
        + button('card-code', 'Add code', go('/cards/code'))
        + button('card-order', 'Order new card', 'popup()')
      : ''));
});`,
  ),
  '/cards/details': frame('Card details'),
  '/cards/limits': frame('Card limits', `show(button('limit-raise', 'Raise limit', "this.insertAdjacentHTML('afterend', '<p>Asked</p>')"));`),
  '/cards/blocked': frame('Card blocked'),
  '/cards/unblocked': frame('Card unblocked'),
  '/cards/closed': frame('Card closed'),
  '/cards/frozen': frame('Card frozen'),
  '/cards/replace': formPage('Replace card', 'reason', 'Reason', `if (document.getElementById('reason').value) location.href = '/cards/sent';`),
  '/cards/sent': frame('Replacement sent'),
  '/cards/code': formPage('Card code', 'code', 'Code', `document.getElementById('answer').innerHTML = '<div class="MuiAlert-root MuiAlert-standardError" role="alert">This code is not accepted.</div>';`),
  '/alerts': frame(
    'Alerts',
    `api('ALERT_LIST', '/api/alerts/list.json').then((a) => show('<p data-testid="alert-total">Total ' + a.body.total + '</p><ul>' + a.body.alerts.map((text) => '<li>' + button('alert-row', text, go('/alerts/detail')) + '</li>').join('') + '</ul>'));`,
  ),
  '/alerts/detail': frame('Alert'),
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
  const field = (name: string): string => url.searchParams.get(name) ?? '';
  if (url.pathname === '/seen') traffic.push({ who: field('who'), kind: 'seen', api: field('api'), source: field('source') });
  if (url.pathname === '/click') clicks.push({ who: field('who'), mock: field('mock'), id: field('id'), label: field('label') });
  if (url.pathname === '/seen' || url.pathname === '/click') {
    response.writeHead(204).end();
    return;
  }
  const api = APIS[url.pathname];
  if (api) {
    traffic.push({ who: String(request.headers['x-who'] ?? ''), kind: 'served', api: api[0], source: 'server' });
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

const top = mkdtempSync(path.join(tmpdir(), 'b66-new-things-'));

function put(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const MOCKS: Record<string, string> = {
  'card-blocked': 'card-blocked:\n  CARD_STATE: mocks/card-blocked.json\n',
  'cards-error': 'cards-error:\n  CARD_STATE:\n    file: mocks/cards-error.json\n    response code: "99999"\n',
  'alerts-more': 'alerts-more:\n  ALERT_LIST: mocks/alerts-more.json\n',
};
const allMocks = Object.values(MOCKS).join('');

/** The user name of a workspace says whose calls and clicks are whose. */
const whoOf = (ws: string): string => path.basename(path.dirname(ws));
const secrets = (who: string): string => `login:\n  username: ${who}\n  password: Demo@1234\n`;

function newProject(name: string, mocks: string): string {
  const base = path.join(top, name);
  const ws = path.join(base, 'ws');
  const e2e = path.join(base, 'e2e');
  put(path.join(e2e, 'constant.ts'), `export const API_ROUTE = {\n${Object.entries(APIS).map(([address, [api]]) => `  ${api}: '**${address}',`).join('\n')}\n};\n`);
  const answers: Record<string, object> = {
    'card-blocked': { state: 'blocked' },
    'cards-error': { state: 'active' },
    'alerts-more': { total: '1,234.50', alerts: ['Paid 99.90 on 05/03/2026', 'Paid 1.00 on 06/03/2026', 'Paid 7.00 on 07/03/2026', 'Paid 8.00 on 08/03/2026'] },
  };
  for (const [mock, body] of Object.entries(answers)) put(path.join(e2e, 'mocks', `${mock}.json`), JSON.stringify(envelope({ ...body, source: mock }), null, 2));
  put(path.join(ws, 'mocks.yaml'), mocks);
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
  explore new things: yes
`,
  );
  put(path.join(ws, 'secrets.local.yaml'), secrets(name));
  put(path.join(ws, 'explore.seed.yaml'), `entry points: [Cards, Alerts, Help]\ndo not click:\n  - Log out\nwhen stuck: ask\nask timeout: 5 seconds\nverify new journeys: yes\notp: "123456"\nrandom seed: 7\nerror words:\n  - Something went wrong\n`);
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
  return ws;
}

/** A copy of a workspace under its own name, so that one crawl serves several checks. */
function copyOf(ws: string, name: string): string {
  cpSync(path.dirname(ws), path.join(top, name), { recursive: true });
  const copy = path.join(top, name, 'ws');
  put(path.join(copy, 'secrets.local.yaml'), secrets(name));
  return copy;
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

/** The journey files under journeys/generated, by their path relative to it. */
function journeys(ws: string): Record<string, string> {
  const folder = path.join(ws, 'journeys', 'generated');
  return Object.fromEntries(
    filesUnder(folder)
      .filter((file) => file.endsWith('.yaml'))
      .map((file) => [path.relative(folder, file).split(path.sep).join('/'), readFileSync(file, 'utf8')]),
  );
}

/** The one journey whose file ends like this, those in _errors/ and the like only when asked for. */
function journey(ws: string, ending: string, folder = ''): { file: string; text: string } {
  const found = Object.entries(journeys(ws)).filter(([file]) => file.endsWith(ending) && (folder === '' ? !file.startsWith('_') : file.startsWith(`${folder}/`)));
  return found.length === 1 ? { file: found[0]![0], text: found[0]![1] } : { file: '', text: '' };
}
const all = (ws: string): string => Object.keys(journeys(ws)).join(' ');
/** `click: Confirm`, `on screen: Card unblocked`, `snapshot` and so on, one for each step. */
const stepsOf = (text: string): string[] => (text.split(/^steps:$/m)[1] ?? '').split('\n').flatMap((line) => /^ {2}- (.*)$/.exec(line)?.[1] ?? []);
const clicked = (text: string): string => stepsOf(text).filter((step) => step.startsWith('click: ')).map((step) => step.slice('click: '.length)).join(' > ');
const titleOf = (text: string): string => /^journey: (.*)$/m.exec(text)?.[1]?.replace(/^"|"$/g, '') ?? '';
const lastRoute = (text: string): string => [...text.matchAll(/^\s+route: (\S+)$/gm)].at(-1)?.[1] ?? '';
const runWith = (text: string): string => /run with:\s*\[([^\]]*)\]/.exec(text)?.[1] ?? '';

// ---------------------------------------------------------------- the command

interface Result {
  code: number;
  out: string;
  /** What happened at the server for this workspace while the command ran. */
  traffic: Entry[];
  clicks: Click[];
  /** How much of the traffic had happened when the mock pass began. */
  beforeMocks: number;
}

function cli(ws: string, ...args: string[]): Promise<Result> {
  return new Promise((resolve, reject) => {
    const who = whoOf(ws);
    const start = traffic.length;
    const firstClick = clicks.length;
    const mine = (): Entry[] => traffic.slice(start).filter((entry) => entry.who === who);
    let beforeMocks: number | null = null;
    const child = spawn(process.execPath, [BIN, ...args], { cwd: ws, env: { ...process.env, AUTOEXPLORE_NO_OPEN: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const more = (chunk: Buffer): void => {
      out += chunk.toString();
      if (beforeMocks === null && /Trying \d+ mocks? on/.test(out)) beforeMocks = mine().length;
    };
    child.stdout.on('data', more);
    child.stderr.on('data', more);
    child.on('error', reject);
    const limit = setTimeout(() => child.kill('SIGKILL'), 3 * 60_000);
    child.on('close', (code) => {
      clearTimeout(limit);
      // A beacon can arrive after the browser has closed.
      setTimeout(() => {
        console.log(`--- ${who}: autoexplore ${args.join(' ')} -> ${code ?? 'killed'}\n${out}`);
        resolve({ code: code ?? 137, out, traffic: mine(), clicks: clicks.slice(firstClick).filter((click) => click.who === who), beforeMocks: beforeMocks ?? mine().length });
      }, 300);
    });
  });
}

const count = (entries: Entry[], kind: Entry['kind']): string =>
  JSON.stringify(Object.entries(entries.filter((entry) => entry.kind === kind).reduce<Record<string, number>>((sum, entry) => ({ ...sum, [entry.api]: (sum[entry.api] ?? 0) + 1 }), {})).sort());
/** Every call reached the server, and no page got an answer of the tool. */
function allFromServer(entries: Entry[]): { ok: boolean; detail: string } {
  const seen = entries.filter((entry) => entry.kind === 'seen');
  const tool = seen.filter((entry) => entry.source !== 'server').length;
  const ok = seen.length > 0 && tool === 0 && count(entries, 'served') === count(entries, 'seen');
  return { ok, detail: `${seen.length} answers seen by pages, ${tool} of them from the tool; server counted ${count(entries, 'served')}` };
}

/** The clicks made while a mock was in use, as `id "label"`, each once. */
const under = (result: Result, mock: string): string[] => Array.from(new Set(result.clicks.filter((click) => click.mock === mock).map((click) => `${click.id} "${click.label}"`))).sort();

interface Play {
  id: string;
  mock?: string;
  status: string;
  failure?: { reason: string; message: string };
}
function playsOf(ws: string, out: string): Play[] {
  const id = /Run (\S+) finished/.exec(out)?.[1];
  if (!id) return [];
  const run = JSON.parse(readFileSync(path.join(ws, 'reports', id, 'results.json'), 'utf8')) as { plan: Array<{ id: string }>; results: Record<string, Play> };
  return run.plan.map((entry) => run.results[entry.id] as Play);
}

/** The "Mocks" section of the coverage report, and the lines of it about one mock. */
function mocksPart(ws: string): string {
  const file = path.join(ws, 'reports', 'coverage.md');
  return existsSync(file) ? (readFileSync(file, 'utf8').split('\n## Mocks')[1]?.split('\n## ')[0] ?? '') : '';
}
const rows = (ws: string, mock: string): string => mocksPart(ws).split('\n').filter((line) => line.startsWith(`| ${mock} `)).join(' ');

// ---------------------------------------------------------------- the checks

const checks: Array<[string, boolean, string]> = [];
const check = (name: string, passed: boolean, detail: string): void => {
  checks.push([`B-66 ${name}`, passed, detail]);
  console.log(`${passed ? 'PASS' : 'FAIL'}  B-66 ${name}: ${detail}`);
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
const full = newProject('zq-full', allMocks);
// Its crawl alone, for the checks about "explore new things" and the budget: one mock only.
const small = newProject('zq-small', MOCKS['card-blocked']!);

// ---- the full explore: the crawl, the mocks, and what they bring
const explore = part('explore', async () => {
  const result = await cli(full, 'explore', '--headless');
  const { out } = result;
  check('explore ends well and explores what is new', result.code === 0 && /Exploring what is new with card-blocked/.test(out), `exit ${result.code}; ${all(full)}`);

  // a. The same test id with another word, and a dialog built the same. The only journey through
  // the card page clicks that button.
  const through = Object.entries(journeys(full)).filter(([file, text]) => !file.includes('-with-') && clicked(text).includes('Block card'));
  const stopped = journey(full, '-with-card-blocked.yaml');
  check(
    'the journey stops before a button that has other words with the mock: it ends with a picture of that page',
    through.length === 1 && stopped.file !== '' && runWith(stopped.text) === 'card-blocked' && clicked(stopped.text) === 'Cards' && lastRoute(stopped.text) === '/cards' && stepsOf(stopped.text).at(-1) === 'snapshot' && !stopped.text.includes('card-toggle'),
    `journeys through the page: ${through.map(([file]) => file).join(' ') || 'none'}; ${stopped.file || 'no journey of its own'}: ${stepsOf(stopped.text).join(', ')}`,
  );
  check('a journey that stops before a renamed button is titled after the screen it ends on', titleOf(stopped.text) === 'Cards', `${stopped.file || 'no journey'}: "${titleOf(stopped.text)}"`);
  const unblock = journey(full, '-with-card-blocked-unblock-card.yaml');
  const steps = stepsOf(unblock.text);
  const at = steps.indexOf('click: Unblock card');
  check(
    'a new word on a known test id gives <base>-with-<mock>-unblock-card.yaml: Unblock card, its dialog, Confirm, the result',
    unblock.file !== '' && runWith(unblock.text) === 'card-blocked' && clicked(unblock.text) === 'Cards > Unblock card > Confirm' && steps.includes('on screen: Unblock card?') && lastRoute(unblock.text) === '/cards/unblocked' && steps.at(-1) === 'snapshot',
    `${unblock.file || 'no journey'} [${runWith(unblock.text)}]: ${steps.join(', ')}; ends on ${lastRoute(unblock.text)}`,
  );
  const stale = Object.entries(journeys(full)).filter(([, text]) => runWith(text).includes('card-blocked') && stepsOf(text).includes('click: Block card')).map(([file]) => file);
  check('no journey under the mock has "Block card" as a step', stale.length === 0, stale.join(' ') || 'none');
  check('the first picture comes after the new button: what is before it has its picture', at > 0 && steps.findIndex((step) => step.startsWith('snapshot')) > at, steps.join(', ') || 'no steps');
  const cancel = Object.entries(journeys(full)).filter(([, text]) => clicked(text).includes('Cancel')).map(([file]) => file);
  check('Cancel is tried, gives no journey and no note', under(result, 'card-blocked').includes('dialog-cancel "Cancel"') && cancel.length === 0 && !mocksPart(full).includes('"Cancel"'), cancel.join(' ') || (mocksPart(full).split('\n').find((line) => line.includes('"Cancel"')) ?? 'no journey clicks Cancel and the report does not name it'));
  const close = journey(full, '-with-card-blocked-close-card.yaml');
  check('two dialogs built alike under one mock: the second Confirm is clicked too and gets its journey', clicked(close.text) === 'Cards > Close card > Confirm' && lastRoute(close.text) === '/cards/closed', `${close.file || 'no journey'}: ${clicked(close.text)} ends on ${lastRoute(close.text)}`);
  const freeze = journey(full, '-with-card-blocked-freeze-card.yaml');
  check('a dialog that a new button opens is new although the app shows one just like it', clicked(freeze.text) === 'Cards > Freeze card > Confirm' && lastRoute(freeze.text) === '/cards/frozen', `${freeze.file || 'no journey'}: ${clicked(freeze.text)} ends on ${lastRoute(freeze.text)}`);
  const titles = [unblock, close].map((one) => titleOf(one.text));
  check('the title of a found journey is the screen and the button', titles.join(' | ') === 'Cards, Unblock card | Cards, Close card', titles.join(' | '));

  // b. Nothing the app shows by itself is clicked.
  const blocked = under(result, 'card-blocked');
  // Cards and Home are the way there.
  const way = ['nav-cards "Cards"', 'nav-home "Home"'];
  const expected = ['card-toggle "Unblock card"', 'dialog-confirm "Confirm"', 'dialog-cancel "Cancel"', 'card-see "See limits"', 'card-why "Why blocked?"', 'card-close "Close card"', 'card-freeze "Freeze card"', 'card-replace "Report replacement"', 'card-code "Add code"', 'card-order "Order new card"', 'reason-send "Send"', 'code-send "Send"'];
  const extra = blocked.filter((one) => !way.includes(one) && !expected.includes(one));
  check('under a mock only what is new is clicked, the top menu included', blocked.length > 0 && extra.length === 0, extra.join(', ') || `clicked under card-blocked: ${blocked.join(', ')}`);
  const missed = expected.filter((one) => !blocked.includes(one));
  check('every new thing is clicked', missed.length === 0, missed.join(', ') || `${expected.length} things`);

  // c. The fixed rule.
  const early = allFromServer(result.traffic.slice(0, result.beforeMocks));
  check('fixed rule: the crawl of an explore that explores mocks afterwards gets every answer from the server', early.ok && result.beforeMocks < result.traffic.length, `before the mock pass: ${early.detail}`);
  const served = count(result.traffic, 'served');
  const own = count(result.traffic.filter((entry) => entry.source === 'server'), 'seen');
  check('fixed rule: in the whole explore every call the server did not answer is one a mock answered', served === own && result.traffic.some((entry) => entry.source !== 'server'), `server ${served}; pages got from it ${own}`);

  // d. A new button to a page the app shows anyway.
  const see = journey(full, '-with-card-blocked-see-limits.yaml');
  check('a new button to a page the app shows anyway: the journey ends there', clicked(see.text) === 'Cards > See limits' && lastRoute(see.text) === '/cards/limits' && !blocked.some((one) => one.startsWith('limit-raise')), `${see.file || 'no journey'}: ${clicked(see.text)} ends on ${lastRoute(see.text)}`);

  // e. Forms.
  const replace = journey(full, '-with-card-blocked-report-replacement.yaml');
  check('a new page with a form: the form is filled and passed, and the journey ends after it', clicked(replace.text) === 'Cards > Report replacement > Send' && /^\s*- fill: Reason$/m.test(replace.text) && lastRoute(replace.text) === '/cards/sent', `${replace.file || 'no journey'}: ${stepsOf(replace.text).join(', ')}`);
  const code = journey(full, '-with-card-blocked-add-code.yaml');
  check('a new page whose form cannot be passed gets a journey that ends on that page', clicked(code.text) === 'Cards > Add code' && lastRoute(code.text) === '/cards/code' && stepsOf(code.text).at(-1) === 'snapshot', `${code.file || 'no journey'}: ${stepsOf(code.text).join(', ')}`);
  const falseNote = mocksPart(full).split('\n').filter((line) => line.includes('leads back to a screen'));
  check('the report does not say that a new button leads back to a screen with a picture when none has it', !falseNote.some((line) => line.includes('Add code')), falseNote.join(' ') || 'no such note');
  check('a form that cannot be passed is named under "Mocks" in the coverage report', /form with "Send" .*could not be passed/.test(rows(full, 'card-blocked')), rows(full, 'card-blocked') || 'no row');
  check('nobody is asked to fill a form under a mock', !out.includes('A person is asked'), out.split('\n').find((line) => line.includes('person is asked')) ?? 'not asked');

  // f. An error popup the mock shows itself.
  const popup = journey(full, '-with-cards-error.yaml');
  const onPopup = under(result, 'cards-error').filter((one) => one.startsWith('popup-'));
  const popupSteps = stepsOf(popup.text);
  check(
    'the buttons of the error popup a mock shows are not clicked, and its journey ends on the popup',
    popup.file !== '' && onPopup.length === 0 && !rows(full, 'cards-error').includes('New with it') && popupSteps.at(-1) === 'snapshot' && /target: dialog\n\s+- snapshot\n?$/.test(popup.text) && !Object.keys(journeys(full)).some((file) => file.includes('-with-cards-error-')),
    `${popup.file || 'no journey'}: ${popupSteps.join(', ')}; clicked ${onPopup.join(', ') || 'no button of the popup'}; ${rows(full, 'cards-error')}`,
  );

  // g. A new button that runs into an error popup.
  const order = journey(full, '-with-card-blocked-order-new-card.yaml', '_errors');
  check('a new button that runs into an error popup: its journey is in _errors/', order.file !== '' && journey(full, '-with-card-blocked-order-new-card.yaml').file === '' && !blocked.some((one) => one.startsWith('popup-')), order.file || all(full));

  // h. A new button that only changes a text.
  const why = journey(full, '-with-card-blocked-why-blocked.yaml');
  const ignored = [...why.text.matchAll(/^\s+ignore:.*(\n\s+- .*)*/gm)].map((match) => match[0].trim()).join(' ');
  check('a new button that only changes a text has a journey, and its picture keeps that text', why.file !== '' && stepsOf(why.text).at(-1) === 'snapshot' && !ignored.includes('card-note'), `${why.file || 'no journey'}; ignore: ${ignored || 'nothing'}`);

  // i. More rows, other amounts and dates.
  const more = Object.keys(journeys(full)).filter((file) => file.includes('-with-alerts-more'));
  const alerts = Object.values(journeys(full)).filter((text) => runWith(text).includes('alerts-more')).length;
  check('more rows and other amounts and dates are nothing new: no exploring and no journey of their own', alerts === 1 && more.length === 0 && !out.includes('new with alerts-more') && !rows(full, 'alerts-more').includes('New with it'), `alerts-more on ${alerts} journey(s); ${more.join(' ') || 'no journey of its own'}; ${rows(full, 'alerts-more')}`);
});

// ---- k and j on a crawl of their own, side by side with the full one
const switches = part('switch and budget', async () => {
  const crawled = await cli(small, 'explore', '--headless', '--no-mocks');
  const config = path.join(small, 'autoexplore.config.yaml');
  const setting = (value: 'yes' | 'no'): void => writeFileSync(config, readFileSync(config, 'utf8').replace(/explore new things: \w+/, `explore new things: ${value}`));

  // k.
  setting('no');
  const off = await cli(small, 'explore', '--only-mocks', '--headless');
  const offClicks = under(off, 'card-blocked').filter((one) => !['nav-cards "Cards"', 'card-details "Card details"'].includes(one));
  const shorter = journeys(small)['cards/card-details/main.yaml'] ?? '';
  check('a shorter journey through the page works with the mock: the same steps, and no journey of its own', runWith(shorter) === 'default, card-blocked' && !Object.keys(journeys(small)).some((file) => file.endsWith('-with-card-blocked.yaml')), `card-details [${runWith(shorter)}]; ${all(small)}`);
  check('"explore new things: no": no new thing is clicked and no journey is written for one', crawled.code === 0 && off.code === 0 && under(off, 'card-blocked').length > 0 && offClicks.length === 0 && !all(small).includes('-with-card-blocked-'), `clicked under the mock: ${under(off, 'card-blocked').join(', ') || 'nothing'}`);

  // j.
  setting('yes');
  const cut = await cli(small, 'explore', '--only-mocks', '--headless', '--budget', '1 second');
  const listed = mocksPart(small);
  const early = under(cut, 'card-blocked').filter((one) => !['nav-cards "Cards"', 'card-details "Card details"'].includes(one));
  check('a budget that is too short leaves the exploring, and the report says it goes on', cut.code === 0 && early.length === 0 && /Not explored to the end.*goes on/.test(listed) && !all(small).includes('-unblock-card'), listed.split('\n').filter((line) => line.includes('goes on')).join(' ') || `no "goes on"; clicked: ${early.join(', ') || 'nothing new'}`);
  const rest = await cli(small, 'explore', '--only-mocks', '--headless');
  check('the next --only-mocks finishes the exploring without trying the mocks again', rest.code === 0 && !/Trying card-blocked on/.test(rest.out) && journey(small, '-with-card-blocked-unblock-card.yaml').file !== '' && !mocksPart(small).includes('goes on'), `${rest.out.split('\n').filter((line) => /Trying \S+ on/.test(line)).join(' ') || 'no mock tried'}; ${all(small)}`);
  const before = JSON.stringify(journeys(small));
  const nothing = await cli(small, 'explore', '--only-mocks', '--headless');
  check('one more --only-mocks does nothing: no login and no file changed', nothing.code === 0 && nothing.traffic.length === 0 && nothing.clicks.length === 0 && JSON.stringify(journeys(small)) === before, `${nothing.traffic.length} calls, ${nothing.clicks.length} clicks`);
});

await Promise.all([explore, switches]);

const foundFiles = (ws: string): string[] => Object.keys(journeys(ws)).filter((file) => !file.startsWith('_') && file.includes('-with-card-blocked-'));

// ---- m, l and n, each on a copy of the full explore
const running = copyOf(full, 'zq-run');
const removing = copyOf(full, 'zq-gone');
const freshly = copyOf(full, 'zq-new');
const every = copyOf(small, 'zq-small-every');

await Promise.all([
  part('run', async () => {
    const found = foundFiles(running);
    const without = await cli(running, 'run', '--all', '--headless', '--no-mocks');
    const run = await cli(running, 'run', '--all', '--headless');
    const plays = playsOf(running, run.out);
    const played = found.filter((file) => plays.some((play) => play.id === `${file.replace(/\.yaml$/, '')}@card-blocked` && play.status === 'passed'));
    const failed = plays.filter((play) => play.status !== 'passed').map((play) => `${play.id} ${play.failure?.message ?? play.status}`);
    check('run plays each found journey with its mock, and all pass', run.code === 0 && found.length >= 4 && played.length === found.length && failed.length === 0, `${played.length} of ${found.length} found journeys passed with the mock; ${failed.join('; ') || `${plays.length} plays passed`}`);
    check('run --all skips the journey in _errors/', plays.length > 0 && !plays.some((play) => play.id.includes('order-new-card')), plays.map((play) => play.id).filter((id) => id.includes('order')).join(' ') || 'not played');
    const first = plays.findIndex((play) => play.mock !== undefined);
    const seenOf = (result: Result): string => JSON.stringify(result.traffic.filter((entry) => entry.kind === 'seen').map((entry) => `${entry.api}=${entry.source}`));
    const plain = allFromServer(without.traffic);
    const defaults = plays.filter((play) => play.mock === undefined).length;
    check(
      'fixed rule: run plays the default data first, and every answer of those plays is the server\'s',
      plain.ok && first === defaults && defaults === playsOf(running, without.out).length && seenOf(run).startsWith(seenOf(without).slice(0, -1)),
      `${defaults} default plays, first mock play at ${first + 1}; --no-mocks: ${plain.detail}`,
    );
  }),
  part('mock removed', async () => {
    const found = foundFiles(removing);
    writeFileSync(path.join(removing, 'mocks.yaml'), allMocks.replace(MOCKS['card-blocked']!, ''));
    const result = await cli(removing, 'explore', '--only-mocks', '--headless');
    const after = journeys(removing);
    const retired = found.filter((file) => after[file] === undefined && after[`_retired/${file}`] !== undefined);
    check('a mock taken out of mocks.yaml: its found journeys go to _retired/', result.code === 0 && found.length >= 4 && retired.length === found.length, `${retired.length} of ${found.length} retired; left: ${foundFiles(removing).join(' ') || 'none'}`);
  }),
  part('every journey', async () => {
    writeFileSync(path.join(every, 'mocks.yaml'), `${MOCKS['card-blocked']}  try on: every journey\n`);
    const first = await cli(every, 'explore', '--only-mocks', '--headless');
    const found = (): string[] => Object.keys(journeys(every)).filter((file) => !file.startsWith('_') && file.endsWith('-unblock-card.yaml'));
    const before = found();
    // The journey it was explored on is deleted.
    const explored = before[0]?.replace(/-with-card-blocked-unblock-card\.yaml$/, '.yaml') ?? '';
    rmSync(path.join(every, 'journeys/generated', explored), { force: true });
    const second = await cli(every, 'explore', '--only-mocks', '--headless');
    const after = found();
    check(
      'every journey: when the journey that explored a new thing is deleted, the next --only-mocks explores it on the other',
      first.code === 0 && second.code === 0 && before.length === 1 && explored === 'cards/card-details/main.yaml' && after.length === 1 && after[0]!.startsWith('cards/block-card/'),
      `before: ${before.join(' ') || 'none'}; deleted ${explored || 'nothing'}; after: ${after.join(' ') || 'none'}`,
    );
  }),
  part('fresh', async () => {
    const files = (): string => Object.keys(journeys(freshly)).sort().join(' ');
    const before = files();
    const result = await cli(freshly, 'explore', '--only-mocks', '--fresh', '--headless');
    const untried = Object.keys(MOCKS).filter((mock) => !result.out.includes(`Trying ${mock} on`));
    check('--only-mocks --fresh tries every mock again and keeps the file names', result.code === 0 && untried.length === 0 && /Exploring what is new with card-blocked/.test(result.out) && files() === before, `not tried: ${untried.join(' ') || 'none'}; ${files() === before ? 'the same files' : `before: ${before}; after: ${files()}`}`);
  }),
]);

server.close();

console.log('\n--- checks');
let ok = true;
for (const [name, passed, detail] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
  if (!passed) ok = false;
}
console.log(`${checks.filter((entry) => entry[1]).length} of ${checks.length} checks passed in ${Math.round((Date.now() - started) / 1000)} s.`);
console.log(ok ? 'MOCK NEW THINGS CHECK PASSED' : 'MOCK NEW THINGS CHECK FAILED');
if (ok) rmSync(top, { recursive: true, force: true });
else console.log(`The folders were kept: ${top}`);
process.exit(ok ? 0 : 1);
