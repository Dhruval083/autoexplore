// Regression checks for B-64: an area whose top menu item leads to the page after login. Run with
//   cd packages/engine && xvfb-run -a npx tsx e2e/habits/area-is-home.ts
// A tiny app on 127.0.0.1:3305 with a top menu of Accounts (to /home, the page after login) and
// Payments (to /pay), and Log out. The home page holds two role=tab buttons that change the cards
// and a button to /details. /pay has its own button to /paid.
// Checks, area Accounts: more than one click; the tabs and the /details button are clicked;
// Payments is never clicked and /pay never reached; the crawl notes that home is the area's start
// page; the journeys are written under accounts/ and replay clean. Area Payments: home stays
// outside the area and /pay is explored.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadDataRules, loadSeed, loadWorkspace } from '../../src/core/index.js';
import { crawlApp, crawlFiles, emptyCrawl, makeVerifier, planJourneys, writeJourneys, type CrawlState } from '../../src/explorer/index.js';
import { JourneyRunner, launchBrowser, Session } from '../../src/runner/index.js';
import { LocalScreenshots } from '../../src/visual/index.js';

const PORT = 3305;

const header = `<header><nav><a data-testid="nav-accounts" href="/home">Accounts</a> <a data-testid="nav-payments" href="/pay">Payments</a> <button data-testid="nav-logout" onclick="location.href='/auth/'">Log out</button></nav></header>`;
const frame = (title: string, inside: string): string => `<!doctype html><html><head><title>${title}</title></head><body style="margin:0">${header}<main>${inside}</main></body></html>`;

const home = frame(
  'Accounts',
  `<h1>Accounts</h1>
<div role="tablist"><button data-testid="tab-savings" role="tab" aria-selected="true" tabindex="0" onclick="choose(0)">Savings</button><button data-testid="tab-deposits" role="tab" aria-selected="false" tabindex="-1" onclick="choose(1)">Deposits</button></div>
<div id="cards"></div>
<button data-testid="open-details" onclick="location.href='/details'">Account details</button>
<script>
const cards = ['<p>Savings account</p>', '<p>Fixed deposit</p>'];
const tabs = document.querySelectorAll('[role=tab]');
function choose(at) {
  tabs.forEach((tab, index) => { tab.setAttribute('aria-selected', String(index === at)); tab.tabIndex = index === at ? 0 : -1; });
  document.getElementById('cards').innerHTML = cards[at];
}
choose(0);
</script>`,
);

const pages: Record<string, string> = {
  '/home': home,
  '/details': frame('Details', `<h1>Account details</h1>`),
  '/pay': frame('Payments', `<h1>Payments</h1><button data-testid="pay-someone" onclick="location.href='/paid'">Pay someone</button>`),
  '/paid': frame('Paid', `<h1>Payment sent</h1>`),
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/auth/' || url.pathname === '/auth') {
    response
      .writeHead(200, { 'content-type': 'text/html' })
      .end(`<!doctype html><html><head><title>Login</title></head><body><main><input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="location.href='/home'">Log in</button></main></body></html>`);
    return;
  }
  const page = pages[url.pathname];
  if (page === undefined) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html' }).end(page);
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));

function workspaceFolder(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'b64-area-'));
  mkdirSync(path.join(root, 'journeys', 'common'), { recursive: true });
  writeFileSync(
    path.join(root, 'autoexplore.config.yaml'),
    `app:
  base url: http://localhost:${PORT}
  login page: /auth/
  home page: /home
browser:
  use: chrome
  show window: no
timeouts:
  step: 3 seconds
  first visit to an area: 4 seconds
  settle quiet time: 200 ms
`,
  );
  writeFileSync(path.join(root, 'secrets.local.yaml'), 'login:\n  username: demo.user\n  password: Demo@1234\n');
  writeFileSync(path.join(root, 'explore.seed.yaml'), `entry points: [Accounts, Payments]\ndo not click:\n  - Log out\nwhen stuck: park\nverify new journeys: yes\notp: "123456"\nrandom seed: 7\n`);
  writeFileSync(
    path.join(root, 'journeys', 'common', 'login.yaml'),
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
  writeFileSync(
    path.join(root, 'journeys', 'common', 'go-home.yaml'),
    `flow: Go to the home screen
steps:
  - click: Accounts
    target: testid=nav-accounts
  - on screen: Home
    route: /home
`,
  );
  return root;
}

const lines: string[] = [];
const checks: Array<[string, boolean, string]> = [];

function filesUnder(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    return statSync(full).isDirectory() ? filesUnder(full) : [full];
  });
}

const routesOf = (crawl: CrawlState): string[] => Array.from(new Set(Object.values(crawl.states).map((state) => crawl.screens[state.screen]?.route ?? ''))).sort();
const actionsAt = (crawl: CrawlState, route: string) => Object.values(Object.values(crawl.screens).find((screen) => screen.route === route)?.actions ?? {});
const menuItem = (crawl: CrawlState, label: string) => Object.values(crawl.screens).filter((screen) => screen.kind === 'shell').flatMap((screen) => Object.values(screen.actions)).find((action) => action.label === label);
const show = (actions: Array<{ label: string; status: string }>): string => actions.map((action) => `${action.label}=${action.status}`).join(' ') || '(none)';
const content = ['Savings', 'Deposits', 'Account details'];

/** Crawls one area; writes its journeys and replays them when asked to. */
async function crawlArea(area: string, check: (crawl: CrawlState, log: string[], journeys: string[], replays: string[]) => void): Promise<void> {
  const root = workspaceFolder();
  const workspace = loadWorkspace(root);
  const choice = await launchBrowser(workspace.config, true);
  const session = new Session(workspace.config, choice);
  const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(root, 'report'), log: () => undefined });
  const log: string[] = [];
  lines.push(`--- area ${area}`);
  try {
    const seed = loadSeed(workspace.paths.seedFile);
    const rules = loadDataRules(workspace.paths.dataRulesFile);
    const files = crawlFiles(workspace.paths.state);
    const crawl = emptyCrawl(area);
    await crawlApp({ workspace, seed, rules, session, runner, files, crawl, budgetMs: 3 * 60_000, maxJourneys: null, whenStuck: 'park', helper: null, log: (line) => log.push(line), stopRequested: () => false });
    crawl.journeys = await writeJourneys({ workspace, crawl, journeys: planJourneys(crawl), verify: makeVerifier({ workspace, seed, session, runner, crawl }), retire: false, log: (line) => log.push(line) });
    const written = filesUnder(workspace.paths.generated)
      .filter((file) => file.endsWith('.yaml'))
      .map((file) => path.relative(root, file).split(path.sep).join('/'));
    const replays: string[] = [];
    for (const file of written) {
      const result = await runner.runJourney({ id: file, file: path.join(root, file) });
      if (result.status !== 'passed') replays.push(`${file}: ${result.status} ${result.failure?.message ?? ''}`);
    }
    lines.push(...log, '--- journeys', ...written);
    check(crawl, log, written, replays);
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
  }
}

try {
  await crawlArea('Accounts', (crawl, log, journeys, replays) => {
    const atHome = actionsAt(crawl, '/home');
    const routes = routesOf(crawl);
    const payments = menuItem(crawl, 'Payments');
    checks.push(['B-64 area Accounts: more than one click', crawl.counters.actions > 1, `${crawl.counters.actions} clicks`]);
    checks.push(['B-64 area Accounts: the home tabs and the details button are clicked', content.every((label) => atHome.some((action) => action.label === label && action.status === 'done')) && routes.includes('/details'), `${show(atHome)}; routes ${routes.join(' ')}`]);
    checks.push(['B-64 area Accounts: Payments stays outside the area and /pay is never reached', payments?.status === 'outside area' && !routes.includes('/pay'), `Payments=${payments?.status}; routes ${routes.join(' ')}`]);
    checks.push(['B-64 area Accounts: the crawl notes that home is the area start page, and says so', crawl.areaAtHome === true && log.some((line) => line.includes('leads to the home page, so the home page is part of the area')), `areaAtHome ${String(crawl.areaAtHome)}`]);
    checks.push(['B-64 area Accounts: the journeys are under accounts/', journeys.length > 0 && journeys.every((file) => file.startsWith('journeys/generated/accounts/')), journeys.join(' ') || 'none']);
    checks.push(['B-64 area Accounts: the journeys replay clean', journeys.length > 0 && replays.length === 0, replays.length === 0 ? `${journeys.length} journeys` : replays.join('; ')]);
  });
  await crawlArea('Payments', (crawl) => {
    const atHome = actionsAt(crawl, '/home');
    const routes = routesOf(crawl);
    checks.push(['B-64 area Payments: home is not taken into the area', crawl.areaAtHome === undefined && content.every((label) => atHome.some((action) => action.label === label && action.status === 'outside area')), `areaAtHome ${String(crawl.areaAtHome)}; ${show(atHome)}`]);
    checks.push(['B-64 area Payments: /pay is explored', routes.includes('/paid') && !routes.includes('/details'), `routes ${routes.join(' ')}`]);
  });
} catch (error) {
  checks.push(['B-64 area is home: the check ran', false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
}

server.close();

console.log('--- log');
for (const line of lines) console.log(line);
console.log('--- checks');
let ok = true;
for (const [name, passed, detail] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
  if (!passed) ok = false;
}
console.log(`${checks.filter((check) => check[1]).length} of ${checks.length} checks passed.`);
console.log(ok ? 'AREA IS HOME CHECK PASSED' : 'AREA IS HOME CHECK FAILED');
process.exit(ok ? 0 : 1);
