// Regression checks for B-63: explore reads the tabs above a page's `<main>`. Run with
//   cd packages/engine && xvfb-run -a npx tsx e2e/habits/tabs-above-main.ts
// A tiny app on 127.0.0.1:3304 with a site header (a nav), a footer, and on /bonds a page
// container that holds a breadcrumb nav, a title and three role=tab buttons (no test ids,
// unselected ones tabindex=-1) above `<main>`; inside `<main>` only the chosen tab's cards.
// Portfolio and Subscribe cards have the same shape (one button each, no test ids), so only the
// chosen tab tells them apart. Subscribe's button leads to /done. /plain has its `<main>` right
// beside the header and footer. A stray button sits at the app root next to the header on both.
// Checks: all three tabs are clicked; /done is reached; the journey to /done clicks the tab
// before the button and replays clean; /plain reads as before; the stray button is not read.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadDataRules, loadSeed, loadWorkspace } from '../../src/core/index.js';
import { crawlApp, crawlFiles, emptyCrawl, makeVerifier, planJourneys, writeJourneys } from '../../src/explorer/index.js';
import { JourneyRunner, launchBrowser, Session } from '../../src/runner/index.js';
import { LocalScreenshots } from '../../src/visual/index.js';

const PORT = 3304;

const header = `<header><nav><a data-testid="nav-home" href="/home">Home</a> <button data-testid="nav-logout" onclick="location.href='/auth/'">Log out</button></nav></header>`;
const footer = `<footer><button data-testid="footer-help">Footer help</button></footer>`;
const stray = `<button data-testid="stray">Stray outside</button>`;
const frame = (title: string, inside: string): string =>
  `<!doctype html><html><head><title>${title}</title></head><body style="margin:0"><div id="app-root">${stray}${header}${inside}${footer}</div></body></html>`;

const home = frame('Home', `<main><h1>Home</h1><button data-testid="open-bonds" onclick="location.href='/bonds'">Open bonds</button> <button data-testid="open-plain" onclick="location.href='/plain'">Open plain</button></main>`);
const plain = frame('Plain', `<main><h1>Plain page</h1><button class="MuiButton-contained" onclick="location.href='/details'">Plain action</button> <button onclick="location.href='/details'">Second plain action</button></main>`);
const done = frame('Done', `<main><h1>Subscription received</h1><p>Done.</p></main>`);
const bonds = frame(
  'Bonds',
  `<div class="page-container"><nav aria-label="breadcrumb"><a href="/home">Home</a> / <span>Bonds</span></nav><h1>Government bonds</h1>
<div role="tablist"><button role="tab" aria-selected="true" tabindex="0" onclick="choose(0)">Portfolio</button><button role="tab" aria-selected="false" tabindex="-1" onclick="choose(1)">Subscribe</button><button role="tab" aria-selected="false" tabindex="-1" onclick="choose(2)">Redeem</button></div>
<main id="body"></main></div>
<script>
const cards = [
  '<div class="card"><p>Bond A</p><button onclick="location.href=\\'/details\\'">View</button></div><div class="card"><p>Bond B</p><button onclick="location.href=\\'/details\\'">View</button></div>',
  '<div class="card"><p>Bond A</p><button onclick="location.href=\\'/done\\'">Apply</button></div><div class="card"><p>Bond B</p><button onclick="location.href=\\'/done\\'">Apply</button></div>',
  '<p>Nothing to redeem.</p>',
];
const tabs = document.querySelectorAll('[role=tab]');
function choose(at) {
  tabs.forEach((tab, index) => { tab.setAttribute('aria-selected', String(index === at)); tab.tabIndex = index === at ? 0 : -1; });
  document.getElementById('body').innerHTML = cards[at];
}
choose(0);
</script>`,
);

const pages: Record<string, string> = {
  '/home': home,
  '/bonds': bonds,
  '/plain': plain,
  '/done': done,
  '/details': frame('Details', `<main><h1>Bond details</h1></main>`),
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

function workspaceFolder(seedExtra = ''): string {
  const root = mkdtempSync(path.join(tmpdir(), 'b63-tabs-'));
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
  writeFileSync(path.join(root, 'explore.seed.yaml'), `entry points: [Home]\ndo not click:\n  - Log out\n${seedExtra}when stuck: park\nverify new journeys: yes\notp: "123456"\nrandom seed: 7\n`);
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
  - click: Home
    target: testid=nav-home
  - on screen: Home
    route: /home
`,
  );
  return root;
}

const lines: string[] = [];
const checks: Array<[string, boolean, string]> = [];

function filesUnder(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    return statSync(full).isDirectory() ? filesUnder(full) : [full];
  });
}

try {
  const root = workspaceFolder();
  const workspace = loadWorkspace(root);
  const choice = await launchBrowser(workspace.config, true);
  const session = new Session(workspace.config, choice);
  const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(root, 'report'), log: () => undefined });
  try {
    const seed = loadSeed(workspace.paths.seedFile);
    const rules = loadDataRules(workspace.paths.dataRulesFile);
    const files = crawlFiles(workspace.paths.state);
    const crawl = emptyCrawl(null);
    await crawlApp({ workspace, seed, rules, session, runner, files, crawl, budgetMs: 3 * 60_000, maxJourneys: null, whenStuck: 'park', helper: null, log: (line) => lines.push(line), stopRequested: () => false });
    const screenAt = (route: string) => Object.values(crawl.screens).find((screen) => screen.route === route);
    const labelsAt = (route: string): string[] => Object.values(screenAt(route)?.actions ?? {}).map((action) => action.label);
    const routes = new Set(Object.values(crawl.states).map((state) => crawl.screens[state.screen]?.route ?? ''));
    const all = Object.values(crawl.screens).flatMap((screen) => Object.values(screen.actions).map((action) => `${screen.route}:${action.label}`));
    lines.push('--- actions', ...all);

    const bondActions = Object.values(screenAt('/bonds')?.actions ?? {});
    const tabLabels = ['Portfolio', 'Subscribe', 'Redeem'];
    const clicked = tabLabels.filter((label) => bondActions.some((action) => action.label === label && action.status === 'done'));
    checks.push(['B-63 tabs: the three tabs above main are read as actions of the bonds page', tabLabels.every((label) => labelsAt('/bonds').includes(label)), `actions: ${labelsAt('/bonds').join(' | ') || '(none)'}`]);
    checks.push(['B-63 tabs: the crawl clicks all three tabs', clicked.length === 3, `clicked: ${clicked.join(' | ') || '(none)'}; statuses: ${bondActions.map((action) => `${action.label}=${action.status}`).join(' ')}`]);
    checks.push(['B-63 tabs: the crawl reaches /done by the Subscribe tab', routes.has('/done'), `routes ${Array.from(routes).sort().join(' ')}`]);

    crawl.journeys = await writeJourneys({ workspace, crawl, journeys: planJourneys(crawl), verify: makeVerifier({ workspace, seed, session, runner, crawl }), retire: false, log: (line) => lines.push(line) });
    const written = filesUnder(workspace.paths.generated)
      .filter((file) => file.endsWith('.yaml'))
      .map((file) => ({ file: path.relative(root, file).split(path.sep).join('/'), text: readFileSync(file, 'utf8') }));
    lines.push('--- journeys', ...written.map((entry) => entry.file));
    const journey = written.find((entry) => entry.text.includes('click: Apply'));
    const text = journey?.text ?? '';
    const tabAt = text.indexOf('click: Subscribe');
    checks.push(['B-63 tabs: the journey to /done clicks the Subscribe tab before the button', journey !== undefined && tabAt >= 0 && tabAt < text.indexOf('click: Apply'), journey ? `${journey.file}\n${text}` : `no journey; files: ${written.map((entry) => entry.file).join(' ')}`]);
    const replays: string[] = [];
    for (const entry of written.filter((one) => /^journeys\/generated\/[^_]/.test(one.file))) {
      const result = await runner.runJourney({ id: entry.file, file: path.join(root, entry.file) });
      if (result.status !== 'passed') replays.push(`${entry.file}: ${result.status} ${result.failure?.message ?? ''}`);
    }
    checks.push(['B-63 tabs: the written journeys replay clean', written.length > 0 && replays.length === 0, replays.length === 0 ? `${written.length} journeys` : replays.join('; ')]);

    const plainLabels = labelsAt('/plain').sort();
    checks.push(['B-63 plain page: a main beside the header and footer reads exactly its own items', plainLabels.join('|') === 'Plain action|Second plain action', `actions: ${plainLabels.join(' | ')}`]);
    checks.push(['B-63 plain page: the footer button and the stray button are not items there', !plainLabels.includes('Footer help') && !plainLabels.includes('Stray outside'), `actions: ${plainLabels.join(' | ')}`]);
    checks.push(['B-63 stray: a non-landmark button at the app root is read as no page item anywhere', !all.some((entry) => entry.includes('Stray outside')), all.filter((entry) => /Stray/.test(entry)).join(' | ') || 'none read']);
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
  }
} catch (error) {
  checks.push(['B-63 tabs: the check ran', false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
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
console.log(ok ? 'TABS ABOVE MAIN CHECK PASSED' : 'TABS ABOVE MAIN CHECK FAILED');
process.exit(ok ? 0 : 1);
