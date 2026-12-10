// Regression check for the Checkpoint B fix B-45: a dropdown list left open (a Material UI Menu whose
// invisible backdrop takes every click) must not end the crawl. Run with
//   cd packages/engine && xvfb-run -a npx tsx e2e/habits/open-menu.ts
// A tiny app on 127.0.0.1:3294; the form page has two Material UI-like dropdowns whose menu ignores Escape.
//  - closes:       a click on the backdrop closes the menu: the form passes, the crawl goes on.
//  - never closes: nothing but choosing an option closes it: the form is parked, the crawl goes on.
//  - never, ask:   the same in ask mode: a person is asked, and the crawl goes on.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadDataRules, loadSeed, loadWorkspace } from '../../src/core/index.js';
import { crawlApp, crawlFiles, emptyCrawl, type CrawlState } from '../../src/explorer/index.js';
import type { PersonHelper } from '../../src/explorer/index.js';
import { JourneyRunner, launchBrowser, Session } from '../../src/runner/index.js';
import { LocalScreenshots } from '../../src/visual/index.js';

const PORT = 3294;
type Mode = 'closes' | 'never' | 'never ask';
let mode: Mode = 'closes';

const header = `<header><nav><a data-testid="nav-home" href="/home">Home</a> <button data-testid="nav-logout" onclick="location.href='/auth/'">Log out</button></nav></header>`;
const page = (title: string, body: string, script = ''): string =>
  `<!doctype html><html><head><title>${title}</title></head><body>${header}<main>${body}</main><script>${script}</script></body></html>`;

const dropdown = (id: string, label: string): string =>
  `<div class="MuiFormControl-root"><label id="${id}-label">${label}</label><div class="MuiInputBase-root" style="position:relative;width:240px"><div id="${id}" class="MuiSelect-select" role="combobox" tabindex="0" aria-labelledby="${id}-label" aria-expanded="false" aria-haspopup="listbox" aria-controls="${id}-list" style="width:220px;height:30px;border:1px solid #888">Choose</div><input class="MuiSelect-nativeInput" aria-hidden="true" tabindex="-1" id="${id}-value" name="${id}" value="" style="position:absolute;opacity:0;bottom:0;left:0;pointer-events:none;width:100%"></div></div>`;

// Opens a menu at the end of body like the bank's: role=presentation popover, an invisible backdrop over the page, a paper with the list.
const formScript = (closeOnBackdrop: boolean): string => `
const closeOnBackdrop = ${closeOnBackdrop};
const choices = ['Savings account', 'Current account', 'Credit card'];
function refresh() {
  const both = document.getElementById('from-value').value && document.getElementById('type-value').value;
  document.querySelector('[data-testid=next]').disabled = !both;
}
function closeMenu(box) {
  document.getElementById('menu-')?.remove();
  box.setAttribute('aria-expanded', 'false');
}
for (const box of document.querySelectorAll('.MuiSelect-select')) {
  box.addEventListener('click', () => {
    if (document.getElementById('menu-')) return;
    const menu = document.createElement('div');
    menu.setAttribute('role', 'presentation'); menu.id = 'menu-';
    menu.className = 'MuiPopover-root MuiMenu-root MuiModal-root';
    menu.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:1300';
    const backdrop = document.createElement('div');
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.className = 'MuiBackdrop-root MuiBackdrop-invisible MuiModal-backdrop';
    backdrop.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:-1;background:transparent';
    backdrop.addEventListener('click', () => { if (closeOnBackdrop) closeMenu(box); });
    const paper = document.createElement('div');
    paper.className = 'MuiPaper-root MuiMenu-paper';
    paper.style.cssText = 'position:fixed;top:300px;left:300px;width:240px;background:#fff;border:1px solid #888';
    const list = document.createElement('ul');
    list.id = box.id + '-list'; list.setAttribute('role', 'listbox'); list.className = 'MuiList-root MuiMenu-list';
    for (const [index, text] of choices.entries()) {
      const item = document.createElement('li');
      item.setAttribute('role', 'option'); item.setAttribute('tabindex', '0'); item.setAttribute('data-value', String(index + 1));
      item.className = 'MuiMenuItem-root'; item.textContent = text;
      item.addEventListener('click', () => {
        box.textContent = text;
        document.getElementById(box.id + '-value').value = String(index + 1);
        closeMenu(box); refresh();
      });
      list.appendChild(item);
    }
    paper.appendChild(list); menu.appendChild(backdrop); menu.appendChild(paper);
    document.body.appendChild(menu);
    box.setAttribute('aria-expanded', 'true');
  });
}
// The menu ignores the Escape key: it does not close, it only hides its list (like a fade-out that never ends),
// so the root and the invisible backdrop stay over the page and the options can no longer be read.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const paper = document.querySelector('#menu- .MuiPaper-root');
  if (paper) paper.style.visibility = 'hidden';
});
`;

const pages: Record<string, () => string> = {
  '/home': () =>
    page(
      'Home',
      `<h1>Home</h1><section><button data-testid="open-payee" onclick="location.href='/payee'">Enter payee's details</button></section><section><button data-testid="show-balance" onclick="document.getElementById('balance').textContent='Balance: 100'">Show balance</button><p id="balance"></p></section>`,
    ),
  '/payee': () =>
    page(
      "Enter payee's details",
      `<h1>Enter payee's details</h1>${dropdown('from', 'From account')}${dropdown('type', 'Payee type')}<div class="MuiFormControl-root"><label for="nick">Nickname</label><input id="nick" name="nick"></div><button class="MuiButton-root MuiButton-contained" data-testid="next" disabled onclick="location.href='/done'">Next</button>`,
      formScript(mode === 'closes'),
    ),
  '/done': () => page('Done', '<h1>Done</h1><p>Payee saved.</p>'),
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/auth/' || url.pathname === '/auth') {
    response
      .writeHead(200, { 'content-type': 'text/html' })
      .end(`<!doctype html><html><head><title>Login</title></head><body><main><input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="location.href='/home'">Log in</button></main></body></html>`);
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

function workspaceFolder(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'b45-open-menu-'));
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
  writeFileSync(path.join(root, 'explore.seed.yaml'), 'entry points: [Home]\ndo not click:\n  - Log out\nwhen stuck: park\nverify new journeys: no\notp: "123456"\nrandom seed: 7\n');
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

/** One crawl of the app in `next`; in ask mode a helper that counts questions and never answers. */
async function crawlIn(next: Mode): Promise<{ crawl: CrawlState; asked: number; thrown: string | null }> {
  mode = next;
  lines.push(`--- ${next}`);
  const whenStuck = next === 'never ask' ? 'ask' : 'park';
  const root = workspaceFolder();
  let session: Session | undefined;
  let asked = 0;
  const crawl = emptyCrawl(null);
  let thrown: string | null = null;
  try {
    const workspace = loadWorkspace(root);
    const seed = loadSeed(workspace.paths.seedFile);
    const rules = loadDataRules(workspace.paths.dataRulesFile);
    const choice = await launchBrowser(workspace.config, true);
    session = new Session(workspace.config, choice);
    const files = crawlFiles(workspace.paths.state);
    const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(files.folder, 'runner'), log: () => undefined });
    const helper: PersonHelper | null =
      whenStuck === 'ask'
        ? {
            ask: async () => {
              asked += 1;
              return null;
            },
          }
        : null;
    try {
      await crawlApp({ workspace, seed, rules, session, runner, files, crawl, budgetMs: 3 * 60_000, maxJourneys: null, whenStuck, helper, log: (line) => lines.push(line), stopRequested: () => false });
    } catch (error) {
      thrown = (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? 'error';
      lines.push(`THROWN: ${thrown}`);
    }
    return { crawl, asked, thrown };
  } finally {
    await session?.close();
    rmSync(root, { recursive: true, force: true });
  }
}

const actionsOf = (crawl: CrawlState) => Object.values(crawl.screens).flatMap((screen) => Object.values(screen.actions).map((action) => ({ screen, action })));
const describe = (crawl: CrawlState): string =>
  actionsOf(crawl)
    .map(({ screen, action }) => `${screen.route}:${action.label}=${action.status}${action.form ? '(form)' : ''}${action.note ? ` [${action.note}]` : ''}`)
    .join('; ');
const routesOf = (crawl: CrawlState): Set<string> => new Set(Object.values(crawl.states).map((state) => crawl.screens[state.screen]?.route ?? ''));
const form = (crawl: CrawlState) => actionsOf(crawl).find(({ action }) => action.form);
const balance = (crawl: CrawlState) => actionsOf(crawl).find(({ action }) => /balance/i.test(String(action.label)));
const errText = (error: unknown): string => (error instanceof Error ? (error.stack ?? error.message) : String(error));

// 1. The menu closes on a click on its backdrop (Escape does nothing).
try {
  const { crawl, thrown } = await crawlIn('closes');
  const f = form(crawl);
  checks.push(['B-45 closes: the crawl finishes without throwing', thrown === null, thrown ?? `status ${crawl.status}`]);
  checks.push(['B-45 closes: the form passes and /done is reached', f?.action.status === 'done' && routesOf(crawl).has('/done'), `form ${f?.action.status ?? 'none'}${f?.action.note ? `, ${f.action.note}` : ''}; routes ${Array.from(routesOf(crawl)).sort().join(' ')}`]);
  checks.push(['B-45 closes: the other home action is done too', balance(crawl)?.action.status === 'done', `show balance ${balance(crawl)?.action.status ?? 'none'}; ${describe(crawl)}`]);
} catch (error) {
  checks.push(['B-45 closes: the check ran', false, errText(error)]);
}

// 2. The menu never closes (park mode).
try {
  const { crawl, thrown } = await crawlIn('never');
  const f = form(crawl);
  const retried = lines.filter((line) => line.includes('it is tried once more')).length;
  checks.push(['B-45 never: the crawl finishes without throwing', thrown === null, thrown ?? `status ${crawl.status}`]);
  checks.push(['B-45 never: the form is parked as stuck, with a note', f?.action.status === 'stuck' && Boolean(f.action.note) && crawl.stuck.length >= 1, `form ${f?.action.status ?? 'none'}${f?.action.note ? `, ${f.action.note}` : ''}; ${crawl.stuck.length} parked`]);
  checks.push(['B-45 never: the crawl goes on, the other home action is done', balance(crawl)?.action.status === 'done', `show balance ${balance(crawl)?.action.status ?? 'none'}; ${describe(crawl)}`]);
  console.log(`(info) B-45 never: ${retried} "tried once more" lines`);
} catch (error) {
  checks.push(['B-45 never: the check ran', false, errText(error)]);
}

// 3. The menu never closes, ask mode.
try {
  const { crawl, asked, thrown } = await crawlIn('never ask');
  checks.push(['B-45 never ask: the crawl finishes without throwing', thrown === null, thrown ?? `status ${crawl.status}`]);
  checks.push(['B-45 never ask: a person is asked at least once', asked >= 1, `${asked} questions; ${describe(crawl)}`]);
  checks.push(['B-45 never ask: the crawl goes on, the other home action is done', balance(crawl)?.action.status === 'done', `show balance ${balance(crawl)?.action.status ?? 'none'}`]);
} catch (error) {
  checks.push(['B-45 never ask: the check ran', false, errText(error)]);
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
console.log(ok ? 'OPEN MENU CHECK PASSED' : 'OPEN MENU CHECK FAILED');
process.exit(ok ? 0 : 1);
