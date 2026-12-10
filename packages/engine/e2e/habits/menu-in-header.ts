// App habits seen at Checkpoint B (DECISIONS B-41 and B-43), part 3: the top menu. Run with
// "npm run e2e:habits". A tiny app on 127.0.0.1:3297 is built like the bank app's home page:
//  - no main part: the header is inside a Grid inside two Box parts under #root;
//  - the top menu is Material UI tabs (buttons with role tab and a test id, the label in a
//    span) in a tablist inside the AppBar's Toolbar, beside a logo picture that is clicked
//    through a click handler; no nav part and no links in the header;
//  - a footer with links that open a new tab.
// The crawl of the area "Pay & transfer" must find the menu and enter the area twice: once
// with the header drawn with the page (B-41), once with the header drawn 2.5 seconds after
// the rest of the page (B-43).
// Three more modes, with a short first-visit time (3 seconds), check the wait itself (B-43):
//  - a page with no top menu at all: the terminal says that no top menu showed, once per run
//    although the crawl logs in afresh again (no go-home flow, so each travel logs in afresh);
//  - no "entry points" in the seed and a footer whose links only open a new tab: that is not
//    a menu, so the crawl waits and says no top menu showed;
//  - no "entry points" and a header link that stays in the app: that is a menu, found at once.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadDataRules, loadSeed, loadWorkspace } from '../../src/core/index.js';
import { areaProblem, crawlApp, crawlFiles, emptyCrawl, SHELL_SCREEN } from '../../src/explorer/index.js';
import { JourneyRunner, launchBrowser, Session } from '../../src/runner/index.js';
import { LocalScreenshots } from '../../src/visual/index.js';

const PORT = 3297;
let late = false;
type Variant = 'tabs' | 'no menu' | 'footer only' | 'header link';
let variant = 'tabs' as Variant;

const tab = (id: string, label: string, to: string, route: string): string =>
  `<button class="MuiButtonBase-root MuiTab-root MuiTab-textColorPrimary${route === to ? ' Mui-selected' : ''}" tabindex="0" type="button" role="tab" aria-selected="${route === to}" data-testid="${id}" onclick="location.href='${to}'"><span class="MuiTypography-root MuiTypography-titleSm">${label}</span></button>`;
const header = (route: string): string => `<header class="MuiPaper-root MuiPaper-elevation MuiPaper-elevation0 MuiAppBar-root MuiAppBar-colorPrimary MuiAppBar-positionStatic">
<div class="MuiToolbar-root MuiToolbar-gutters MuiToolbar-regular">
<img alt="Our logo" width="90" height="32" style="cursor:pointer" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
<div class="MuiTabs-root"><div class="MuiTabs-scroller MuiTabs-fixed" style="overflow:hidden"><div role="tablist" class="MuiTabs-list MuiTabs-flexContainer">
${tab('nav-tab-accounts', 'Accounts', '/accountsDashboard', route)}${tab('nav-tab-pay', 'Pay &amp; transfer', '/paymentTransfer', route)}${tab('nav-tab-wealth', 'Wealth', '/wealthHome', route)}${tab('nav-tab-services', 'Services', '/servicesHome', route)}
</div><span class="MuiTabs-indicator"></span></div></div>
<div class="MuiBox-root"><button class="MuiButtonBase-root MuiIconButton-root" type="button" aria-label="Profile">P</button><button class="MuiButtonBase-root MuiButton-root" type="button" data-testid="nav-logout" onclick="location.href='/auth/'">Log out</button></div>
</div></header>`;
const plainPage = (title: string, content: string): string => {
  const top = variant === 'header link' ? `<header><a href="/accountsDashboard">Home</a> <a href="/reports">Reports</a></header>` : '';
  const bottom = variant === 'footer only' || variant === 'header link' ? `<footer><a href="/terms" target="_blank">Terms</a> <a href="/privacy" target="_blank">Privacy</a></footer>` : '';
  return `<!doctype html><html><head><title>${title}</title></head><body>${top}<main><h1>${title}</h1>${content}</main>${bottom}</body></html>`;
};
const page = (route: string, title: string, content: string): string => {
  if (variant !== 'tabs') return plainPage(title, content);
  const top = header(route);
  // The logo goes home through a click handler, as React would add it.
  const wire = `function wire() { const logo = document.querySelector('header img'); if (logo) logo.onclick = () => { location.href = '/accountsDashboard'; }; }`;
  const draw = late ? `setTimeout(() => { document.getElementById('top').innerHTML = ${JSON.stringify(top)}; wire(); }, 2500);` : 'wire();';
  return `<!doctype html><html><head><title>${title}</title></head><body id="body"><div id="root"><div class="MuiBox-root"><div class="MuiBox-root">
<div class="MuiGrid2-root MuiGrid2-container MuiGrid2-direction-xs-row"><div id="top" class="MuiGrid2-root MuiGrid2-grid-xs-12">${late ? '' : top}</div></div>
<div class="MuiGrid2-root MuiGrid2-container"><h1>${title}</h1>${content}</div>
<footer><a class="MuiTypography-root MuiLink-root" href="" target="_blank">Terms</a> <a class="MuiTypography-root MuiLink-root" href="" target="_blank">Privacy</a></footer>
</div></div></div><script>${wire}${draw}</script></body></html>`;
};
const card = (label: string, to: string): string => `<div class="MuiPaper-root MuiCard-root" style="cursor:pointer;padding:8px" onclick="location.href='${to}'">${label}</div>`;
const pages: Record<string, () => string> = {
  '/accountsDashboard': () => page('/accountsDashboard', 'Good morning', variant === 'tabs' ? card('Savings', '/accountDetails') + card('Current', '/accountDetails') : card('Open one', '/one') + card('Open two', '/two')),
  '/accountDetails': () => page('/accountDetails', 'Account details', '<p>Details</p>'),
  '/paymentTransfer': () => page('/paymentTransfer', 'Pay and transfer', card('Transfer to my accounts', '/transferOwn')),
  '/transferOwn': () => page('/transferOwn', 'Transfer to my accounts', '<p>Nothing to fill.</p>'),
  '/wealthHome': () => page('/wealthHome', 'Wealth', '<p>Wealth</p>'),
  '/servicesHome': () => page('/servicesHome', 'Services', '<p>Services</p>'),
  '/reports': () => page('/reports', 'Reports', '<p>Reports</p>'),
  '/one': () => page('/one', 'Page one', '<p>One</p>'),
  '/two': () => page('/two', 'Page two', '<p>Two</p>'),
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/auth/' || url.pathname === '/auth') {
    response.writeHead(200, { 'content-type': 'text/html' }).end(
      `<!doctype html><html><head><title>Login</title></head><body><input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="location.href='/accountsDashboard'">Log in</button></body></html>`,
    );
    return;
  }
  const make = pages[url.pathname];
  if (!make) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html' }).end(make());
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));

function workspaceFolder(options: { entryPoints?: string; goHome?: boolean; firstVisit?: string } = {}): string {
  const root = mkdtempSync(path.join(tmpdir(), 'b43-menu-'));
  mkdirSync(path.join(root, 'journeys', 'common'), { recursive: true });
  writeFileSync(
    path.join(root, 'autoexplore.config.yaml'),
    `app:
  base url: http://localhost:${PORT}
  login page: /auth/
  home page: /accountsDashboard
browser:
  use: chrome
  show window: no
timeouts:
  step: 5 seconds
  first visit to an area: ${options.firstVisit ?? '10 seconds'}
  settle quiet time: 300 ms
`,
  );
  writeFileSync(path.join(root, 'secrets.local.yaml'), 'login:\n  username: demo.user\n  password: Demo@1234\n');
  writeFileSync(path.join(root, 'explore.seed.yaml'), `${options.entryPoints ?? 'entry points: [Accounts, Pay & transfer, Wealth, Services]'}\ndo not click:\n  - Log out\nwhen stuck: park\nverify new journeys: no\nrandom seed: 1\n`);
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
    route: /accountsDashboard
`,
  );
  if (options.goHome !== false) writeFileSync(
    path.join(root, 'journeys', 'common', 'go-home.yaml'),
    `flow: Go to the home screen
steps:
  - click: Accounts
    target: testid=nav-tab-accounts
  - on screen: Home
    route: /accountsDashboard
`,
  );
  return root;
}

const lines: string[] = [];
const checks: Array<[string, boolean, string]> = [];

for (const mode of ['drawn with the page (B-41)', 'drawn 2.5 s after the page (B-43)']) {
  late = mode.includes('after');
  const root = workspaceFolder();
  let session: Session | undefined;
  lines.push(`--- header ${mode}`);
  try {
    const workspace = loadWorkspace(root);
    const seed = loadSeed(workspace.paths.seedFile);
    const rules = loadDataRules(workspace.paths.dataRulesFile);
    const choice = await launchBrowser(workspace.config, true);
    session = new Session(workspace.config, choice);
    const files = crawlFiles(workspace.paths.state);
    const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(files.folder, 'runner'), log: () => undefined });
    const crawl = emptyCrawl('Pay & transfer');
    await crawlApp({ workspace, seed, rules, session, runner, files, crawl, budgetMs: 2 * 60_000, maxJourneys: null, whenStuck: 'park', helper: null, log: (line) => lines.push(line), stopRequested: () => false });
    const menu = Object.values(crawl.screens[SHELL_SCREEN]?.actions ?? {});
    const routes = new Set(Object.values(crawl.states).map((state) => crawl.screens[state.screen]?.route ?? ''));
    const pay = menu.find((action) => action.label === 'Pay & transfer');
    checks.push([`header ${mode}: the four tabs are the top menu`, ['Accounts', 'Pay & transfer', 'Wealth', 'Services'].every((label) => menu.some((action) => action.label === label)), menu.map((action) => action.label).join(', ') || 'no top menu']);
    checks.push([`header ${mode}: the area is entered`, pay?.status === 'done' && routes.has('/paymentTransfer') && routes.has('/transferOwn') && areaProblem(crawl) === null, `Pay & transfer ${pay?.status ?? 'not found'}; routes ${Array.from(routes).sort().join(' ')}; ${areaProblem(crawl) ?? 'no area problem'}`]);
    if (late) checks.push([`header ${mode}: the terminal says the crawl waited`, lines.some((line) => line.includes('the crawl waited')), 'a line naming the wait']);
  } catch (error) {
    checks.push([`header ${mode}: the check ran`, false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
  } finally {
    await session?.close();
    rmSync(root, { recursive: true, force: true });
  }
}
// The wait itself (B-43): a short first-visit time keeps these fast.
const waits: Array<{ mode: Variant; label: string; entryPoints: string }> = [
  { mode: 'no menu', label: 'no top menu at all', entryPoints: 'entry points: [Accounts, Pay & transfer]' },
  { mode: 'footer only', label: 'no entry points, a footer with new-tab links only', entryPoints: 'entry points: []' },
  { mode: 'header link', label: 'no entry points, a header link in the app', entryPoints: 'entry points: []' },
];
for (const wait of waits) {
  variant = wait.mode;
  late = false;
  const root = workspaceFolder({ entryPoints: wait.entryPoints, goHome: false, firstVisit: '3 seconds' });
  let session: Session | undefined;
  const mine: string[] = [];
  lines.push(`--- ${wait.label}`);
  try {
    const workspace = loadWorkspace(root);
    const seed = loadSeed(workspace.paths.seedFile);
    const rules = loadDataRules(workspace.paths.dataRulesFile);
    const choice = await launchBrowser(workspace.config, true);
    session = new Session(workspace.config, choice);
    const files = crawlFiles(workspace.paths.state);
    const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(files.folder, 'runner'), log: () => undefined });
    const crawl = emptyCrawl(null);
    await crawlApp({ workspace, seed, rules, session, runner, files, crawl, budgetMs: 2 * 60_000, maxJourneys: null, whenStuck: 'park', helper: null, log: (line) => { mine.push(line); lines.push(line); }, stopRequested: () => false });
    const noMenu = mine.filter((line) => line.includes('no top menu showed on the page after login')).length;
    const waitedFor = mine.filter((line) => line.includes('the crawl waited')).length;
    const menu = Object.values(crawl.screens[SHELL_SCREEN]?.actions ?? {}).map((action) => action.label);
    if (wait.mode === 'no menu') {
      checks.push([`B-43 wait, ${wait.label}: the terminal says no top menu showed`, noMenu >= 1, `${noMenu} such lines`]);
      checks.push([`B-43 wait, ${wait.label}: the crawl logged in afresh more than once`, crawl.counters.freshLogins >= 2, `${crawl.counters.freshLogins} fresh logins`]);
      checks.push([`B-43 wait, ${wait.label}: the wait happens once per run, not on every fresh login`, noMenu === 1, `${noMenu} lines for ${crawl.counters.freshLogins} fresh logins`]);
    } else if (wait.mode === 'footer only') {
      checks.push([`B-43 wait, ${wait.label}: a footer of new-tab links is not a menu`, noMenu === 1 && waitedFor === 0, `${noMenu} no-menu lines, ${waitedFor} waited lines; menu: ${menu.join(', ') || 'none'}`]);
    } else {
      checks.push([`B-43 wait, ${wait.label}: an in-app header link is a menu, found at once`, noMenu === 0 && waitedFor === 0 && menu.includes('Reports'), `${noMenu} no-menu lines, ${waitedFor} waited lines; menu: ${menu.join(', ') || 'none'}`]);
    }
  } catch (error) {
    checks.push([`B-43 wait, ${wait.label}: the check ran`, false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
  } finally {
    await session?.close();
    rmSync(root, { recursive: true, force: true });
  }
}
server.close();

console.log('--- crawl log');
for (const line of lines) console.log(line);
console.log('--- checks');
let ok = true;
for (const [name, passed, detail] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
  if (!passed) ok = false;
}
console.log(ok ? 'B43 MENU CHECK PASSED' : 'B43 MENU CHECK FAILED');
process.exit(ok ? 0 : 1);
