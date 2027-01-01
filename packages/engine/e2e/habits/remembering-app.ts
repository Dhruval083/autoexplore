// App habits seen at Checkpoint B (DECISIONS B-42), part 2: a crawl. Run with "npm run e2e:habits".
// A tiny app on 127.0.0.1:3298 behaves like the bank app seen at Checkpoint B:
//  - after login it opens the page that was open last, not the home page;
//  - it remembers the last tab of "Pay & transfer" (Transfer or Pay bills), and every new
//    login flips it, so a way that relies on the remembered tab fails half the time;
//  - "Pay to cards" has a From list with group headings, a card number, and an amount marked
//    only by "S$" beside it; its Next stays disabled until all three are right;
//  - its review screen has Go back before Confirm, and Confirm opens the one-time password
//    dialog only 1.2 seconds later;
//  - every page asks another site for a picture and an analytics call.
// The crawl must reach the end of the payment, pick no heading, and write journeys that all
// pass their replay from a fresh login, although the remembered tab flips on every login.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadDataRules, loadSeed, loadWorkspace } from '../../src/core/index.js';
import { crawlApp, crawlFiles, emptyCrawl, makeVerifier, planJourneys, writeJourneys } from '../../src/explorer/index.js';
import { JourneyRunner, launchBrowser, Session } from '../../src/runner/index.js';
import { LocalScreenshots } from '../../src/visual/index.js';

const PORT = 3298;
const memory = { lastPage: '/pay', tab: 'bills' as 'bills' | 'transfer', logins: 0 };
const outside = `<img src="https://tracker.example.invalid/pixel.gif" alt="" style="width:1px;height:1px"><script>fetch('http://analytics.example.invalid/collect').catch(() => {});</script>`;
const header = `<header><nav><a data-testid="nav-home" href="/home">Home</a> <a data-testid="nav-pay" href="/pay">Pay &amp; transfer</a> <button data-testid="nav-logout" onclick="location.href='/auth/'">Log out</button></nav></header>`;
const page = (title: string, body: string, script = ''): string =>
  `<!doctype html><html><head><title>${title}</title></head><body>${header}<main>${body}</main>${outside}<script>${script}</script></body></html>`;

const pages: Record<string, () => string> = {
  '/home': () => page('Home', '<h1>Home</h1><p>Welcome back.</p>'),
  '/pay': () => {
    const bills = memory.tab === 'bills';
    return page(
      'Pay & transfer',
      `<h1>Pay &amp; transfer</h1>
<div role="tablist"><button role="tab" data-testid="tab-transfer" aria-selected="${!bills}" onclick="choose('transfer')">Transfer</button><button role="tab" data-testid="tab-bills" aria-selected="${bills}" onclick="choose('bills')">Pay bills</button></div>
<div id="panel-transfer" ${bills ? 'hidden' : ''}><button data-testid="card-transfer-own" onclick="location.href='/transferOwn'">Transfer to my accounts</button></div>
<div id="panel-bills" ${bills ? '' : 'hidden'}><button data-testid="card-pay-cards" onclick="location.href='/payToCards'">Pay to cards</button></div>`,
      `function choose(tab) {
  fetch('/api/tab?t=' + tab);
  document.getElementById('panel-transfer').hidden = tab !== 'transfer';
  document.getElementById('panel-bills').hidden = tab !== 'bills';
  document.querySelector('[data-testid=tab-transfer]').setAttribute('aria-selected', String(tab === 'transfer'));
  document.querySelector('[data-testid=tab-bills]').setAttribute('aria-selected', String(tab === 'bills'));
}`,
    );
  },
  '/transferOwn': () => page('Transfer to my accounts', '<h1>Transfer to my accounts</h1><p>Nothing to fill here.</p>'),
  '/payToCards': () =>
    page(
      'Pay to cards',
      `<h1>Pay to cards</h1>
<div class="MuiFormControl-root"><label for="from">From</label><select id="from" name="fromAccount"><option value="" disabled selected>Choose</option><option disabled>Savings accounts</option><option value="s1">Savings 1</option><option value="s2">Savings 2</option><option disabled>Current accounts</option><option value="c1">Current 1</option></select></div>
<div class="MuiFormControl-root"><label for="card">Card number</label><input id="card" name="cardNumber" maxlength="16"></div>
<div class="MuiFormControl-root"><label for="amt">How much</label><div class="MuiInputBase-root"><span class="MuiInputAdornment-root">S$</span><input id="amt" name="payAmt"></div></div>
<button data-testid="pay-back" onclick="location.href='/pay'">Go back</button>
<button class="MuiButton-contained" data-testid="pay-next" disabled onclick="location.href='/review'">Next</button>`,
      `function check() {
  const ok = ['s1', 's2', 'c1'].includes(document.getElementById('from').value)
    && /^\\d{16}$/.test(document.getElementById('card').value)
    && /^\\d+\\.\\d{2}$/.test(document.getElementById('amt').value);
  document.querySelector('[data-testid=pay-next]').disabled = !ok;
}
for (const id of ['from', 'card', 'amt']) { document.getElementById(id).addEventListener('input', check); document.getElementById(id).addEventListener('change', check); }`,
    ),
  '/review': () =>
    page(
      'Review',
      `<h1>Review and confirm</h1><p>Pay S$25.00 to the card.</p>
<button data-testid="review-back" onclick="location.href='/payToCards'">Go back</button>
<button class="MuiButton-contained" data-testid="review-confirm" onclick="setTimeout(() => { document.getElementById('otp').hidden = false; }, 1200)">Confirm</button>
<div id="otp" class="MuiDialog-root" role="dialog" aria-modal="true" aria-label="One-time password" hidden>
  <h2>Enter the code</h2>
  <div class="MuiFormControl-root"><label for="code">Code</label><input id="code" name="otpCode" inputmode="numeric" maxlength="6"></div>
  <button data-testid="otp-cancel" onclick="document.getElementById('otp').hidden = true">Cancel</button>
  <button class="MuiButton-contained" data-testid="otp-verify" onclick="if (document.getElementById('code').value !== '') location.href = '/done'">Verify</button>
</div>`,
    ),
  '/done': () => page('Payment done', '<h1>Payment done</h1><div class="MuiAlert-root" role="alert">Paid.</div>'),
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/api/tab') {
    memory.tab = url.searchParams.get('t') === 'transfer' ? 'transfer' : 'bills';
    response.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    return;
  }
  if (url.pathname === '/afterLogin') {
    // A new login: the last page opens, and someone used the other tab in between.
    memory.logins += 1;
    memory.tab = memory.tab === 'bills' ? 'transfer' : 'bills';
    response.writeHead(302, { location: memory.lastPage }).end();
    return;
  }
  if (url.pathname === '/auth/' || url.pathname === '/auth') {
    response.writeHead(200, { 'content-type': 'text/html' }).end(
      `<!doctype html><html><head><title>Login</title></head><body><main><input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="location.href='/afterLogin'">Log in</button></main>${outside}</body></html>`,
    );
    return;
  }
  const make = pages[url.pathname];
  if (!make) {
    response.writeHead(404).end();
    return;
  }
  memory.lastPage = url.pathname;
  response.writeHead(200, { 'content-type': 'text/html' }).end(make());
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));

const root = mkdtempSync(path.join(tmpdir(), 'b42-crawl-'));
mkdirSync(path.join(root, 'journeys', 'common'), { recursive: true });
writeFileSync(path.join(root, 'autoexplore.config.yaml'), `app:
  base url: http://localhost:${PORT}
  login page: /auth/
  home page: /home
browser:
  use: chrome
  show window: no
timeouts:
  step: 3 seconds
  first visit to an area: 3 seconds
  settle quiet time: 200 ms
`);
writeFileSync(path.join(root, 'secrets.local.yaml'), 'login:\n  username: demo.user\n  password: Demo@1234\n');
writeFileSync(path.join(root, 'explore.seed.yaml'), `entry points: [Home, Pay & transfer]
do not click:
  - Log out
dropdowns:
  pick one at random: [From]
when stuck: park
verify new journeys: yes
otp: "123456"
random seed: 20261206
`);
writeFileSync(path.join(root, 'journeys', 'common', 'login.yaml'), `flow: Log in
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
`);
writeFileSync(path.join(root, 'journeys', 'common', 'go-home.yaml'), `flow: Go to the home screen
steps:
  - click: Home
    target: testid=nav-home
  - on screen: Home
    route: /home
`);

const lines: string[] = [];
const checks: Array<[string, boolean, string]> = [];
let session: Session | undefined;
try {
  const workspace = loadWorkspace(root);
  const seed = loadSeed(workspace.paths.seedFile);
  const rules = loadDataRules(workspace.paths.dataRulesFile);
  const choice = await launchBrowser(workspace.config, true);
  session = new Session(workspace.config, choice);
  const files = crawlFiles(workspace.paths.state);
  const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(files.folder, 'runner'), log: () => undefined });
  const crawl = emptyCrawl(null);
  const started = Date.now();
  await crawlApp({ workspace, seed, rules, session, runner, files, crawl, budgetMs: 5 * 60_000, maxJourneys: null, whenStuck: 'park', helper: null, log: (line) => lines.push(line), stopRequested: () => false });

  const states = Object.values(crawl.states);
  const routeOf = (id: string): string => crawl.screens[crawl.states[id]?.screen ?? '']?.route ?? '';
  const actions = Object.values(crawl.screens).flatMap((screen) => Object.values(screen.actions).map((action) => ({ screen, action })));
  const payForm = actions.find(({ screen, action }) => screen.route === '/payToCards' && action.form && !action.form.variant);
  const steps = payForm?.action.form?.steps ?? [];
  const value = (label: string): string => steps.find((step) => step.label === label)?.details?.['with'] ?? steps.find((step) => step.label === label)?.details?.['option'] ?? '(none)';
  checks.push(['the crawl finished', crawl.status === 'finished', `${crawl.status}: ${crawl.reason}; ${crawl.counters.actions} clicks in ${Math.round((Date.now() - started) / 1000)} s`]);
  checks.push(['the payment reached its end', states.some((state) => routeOf(state.id) === '/done'), `routes seen: ${Array.from(new Set(states.map((state) => routeOf(state.id)))).sort().join(' ')}`]);
  checks.push(['Pay to cards passed by the tool', payForm?.action.status === 'done', `status ${payForm?.action.status ?? 'none'}${payForm?.action.note ? `, ${payForm.action.note}` : ''}`]);
  checks.push(['From is not a heading', ['3', '4', '6'].includes(value('From')), `From option ${value('From')}`]);
  checks.push(['the card number and the amount', value('Card number') === '4000000000000002' && value('How much') === '25.00', `card ${value('Card number')}, amount ${value('How much')}`]);
  const confirm = actions.find(({ action }) => action.label === 'Confirm');
  checks.push(['Confirm opened the code dialog', confirm !== undefined && crawl.screens[crawl.states[confirm.action.to ?? '']?.screen ?? '']?.kind === 'dialog', `Confirm led to ${confirm?.action.to ? `${crawl.screens[crawl.states[confirm.action.to]?.screen ?? '']?.kind} ${routeOf(confirm.action.to)}` : 'nothing'}`]);
  const unreachable = actions.filter(({ action }) => action.status === 'unreachable' || action.status === 'stuck');
  checks.push(['nothing unreachable or stuck', unreachable.length === 0, unreachable.map(({ screen, action }) => `${screen.name}: ${action.label} ${action.status}`).join('; ') || 'none']);
  checks.push(['no request left for another site', session.blockedRequests > 0, `${session.blockedRequests} stopped`]);

  const planned = planJourneys(crawl);
  const outcomes = await writeJourneys({ workspace, crawl, journeys: planned, verify: makeVerifier({ workspace, seed, session, runner, crawl }), retire: false, log: (line) => lines.push(line) });
  const failed = outcomes.filter((outcome) => outcome.status !== 'new');
  checks.push(['every journey passes its replay while the remembered tab flips', planned.length > 0 && failed.length === 0, `${planned.length} journeys; ${failed.map((outcome) => `${outcome.title}: ${outcome.status} ${outcome.reason ?? ''}`).join('; ') || 'all new and verified'}; ${memory.logins} logins`]);
  const written = readdirSync(workspace.paths.generated, { recursive: true }).filter((name) => String(name).endsWith('.yaml'));
  lines.push(`files: ${written.join(', ')}`);
} catch (error) {
  checks.push(['the check ran', false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
} finally {
  await session?.close();
  server.close();
}

console.log('--- crawl log');
for (const line of lines) console.log(line);
console.log('--- checks');
let ok = true;
for (const [name, passed, detail] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
  if (!passed) ok = false;
}
rmSync(root, { recursive: true, force: true });
console.log(ok ? 'B42 CRAWL CHECK PASSED' : 'B42 CRAWL CHECK FAILED');
process.exit(ok ? 0 : 1);
