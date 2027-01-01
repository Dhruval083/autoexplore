// Regression checks for B-61: documents to open before Continue. Each title is an `<a>` with no
// address that opens a PDF in a new tab. Run with
//   cd packages/engine && xvfb-run -a npx tsx e2e/habits/documents.ts
// A tiny app on 127.0.0.1:3302: a login, a home page, and a page with three such titles (each
// turns Read when clicked; a tiny app has no React, so they carry `cursor:pointer`), one more `<a>`
// with no address, no handler and no pointer (plain text), and a disabled Continue that turns on
// once all three are read. Four scenarios:
//  a) recorder: with Session.keepOtherTabs, clicking the titles writes three clicks, the plain
//     text writes nothing, and the new tabs stay open.
//  b) replay:   the recorded steps pass, one page is left, each document step has a remark and the
//     journey no tab warning; without the document steps Continue fails as disabled.
//  c) explorer: a crawl passes the documents page and writes a journey with the three clicks
//     before Continue that replays clean, with no plain action for the titles; a do-not-click
//     label line for one title leaves the form stuck.
//  d) session:  a window.open in a normal session closes the tab and counts it.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Page } from 'playwright';
import { LOGIN_FLOW, loadDataRules, loadSeed, loadWorkspace, type WrittenStep } from '../../src/core/index.js';
import { crawlApp, crawlFiles, emptyCrawl, makeVerifier, planJourneys, writeJourneys } from '../../src/explorer/index.js';
import { Recording, saveRecording } from '../../src/recorder/index.js';
import { JourneyRunner, launchBrowser, Session } from '../../src/runner/index.js';
import { LocalScreenshots } from '../../src/visual/index.js';

const PORT = 3302;
const TITLES = ['General terms', 'Subscription terms', 'Product memo'];

const header = `<header><nav><a data-testid="nav-home" href="/home">Home</a> <button data-testid="nav-logout" onclick="location.href='/auth/'">Log out</button></nav></header>`;
const page = (title: string, body: string, script = ''): string =>
  `<!doctype html><html><head><title>${title}</title></head><body style="margin:0">${header}<main>${body}</main><script>${script}</script></body></html>`;

const documents = (): string => {
  const rows = TITLES.map(
    (title, at) =>
      `<div><a style="cursor:pointer" onclick="window.open('/documents/doc-${at + 1}.pdf','_blank'); mark(${at})">${title}</a> <span class="status">Unread</span></div>`,
  ).join('');
  return page(
    'Read these before you continue',
    `<h1>Read these before you continue</h1>${rows}<div><a>Plain text that is styled like a link</a></div>
<button class="MuiButton-contained" data-testid="docs-continue" disabled onclick="location.href='/ready'">Continue</button>`,
    `const read = new Set(); const status = document.querySelectorAll('.status'); const go = document.querySelector('[data-testid=docs-continue]');
function mark(at) { read.add(at); status[at].textContent = 'Read'; go.disabled = read.size < ${TITLES.length}; }`,
  );
};

const pages: Record<string, () => string> = {
  '/home': () => page('Home', `<h1>Home</h1><button data-testid="open-docs" onclick="location.href='/documents'">Open the documents</button>`),
  '/documents': documents,
  '/ready': () => page('Ready', '<h1>Ready to subscribe</h1><p>Done.</p>'),
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/auth/' || url.pathname === '/auth') {
    response
      .writeHead(200, { 'content-type': 'text/html' })
      .end(`<!doctype html><html><head><title>Login</title></head><body><main><input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="location.href='/home'">Log in</button></main></body></html>`);
    return;
  }
  if (url.pathname.startsWith('/documents/')) {
    response.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html><head><title>Document</title></head><body>A document.</body></html>`);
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

function workspaceFolder(seedExtra = ''): string {
  const root = mkdtempSync(path.join(tmpdir(), 'b61-documents-'));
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
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const TAB_REMARK = 'which the tool closed at once';
const TAB_WARNING = 'The app opened another tab or window';

async function open(root: string, keepOtherTabs = false) {
  const workspace = loadWorkspace(root);
  const choice = await launchBrowser(workspace.config, true);
  const session = new Session(workspace.config, choice);
  session.keepOtherTabs = keepOtherTabs;
  const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(root, 'report'), log: () => undefined });
  return { workspace, session, runner };
}

const lineOf = (step: WrittenStep): string => `${step.command}${step.name ? `: ${step.name}` : ''}${step.targets.length > 0 ? ` @ ${step.targets.join(' | ')}` : ''}`;
const failed = (what: string, error: unknown): void => {
  checks.push([`${what}: the check ran`, false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
};

function filesUnder(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    return statSync(full).isDirectory() ? filesUnder(full) : [full];
  });
}

// ---- a) the recorder

let steps: WrittenStep[] = [];
try {
  const root = workspaceFolder();
  const { workspace, session, runner } = await open(root, true);
  try {
    const reached = await runner.tryFlows([LOGIN_FLOW], true);
    if (!reached.ok) throw new Error(`login failed: ${reached.failure.message}`);
    const { context, page: first, inpage } = session.current;
    const recording = await Recording.start({
      context,
      page: first,
      inpage,
      kind: 'journey',
      writeFallbacks: workspace.config.targets.writeFallbacks,
      secretNameFor: (text) => workspace.values.secretNameFor(text),
      nameFirstScreen: true,
    });
    await first.locator('[data-testid="open-docs"]').click();
    await first.locator('[data-testid="docs-continue"]').waitFor();
    await first.waitForTimeout(700);
    await first.getByText('Plain text that is styled like a link').click();
    await first.waitForTimeout(300);
    for (const title of TITLES) {
      await first.getByText(title, { exact: true }).click();
      await first.waitForTimeout(700);
      await first.bringToFront();
    }
    await first.waitForFunction(() => !(document.querySelector('[data-testid=docs-continue]') as HTMLButtonElement).disabled);
    const tabsOpen = context.pages().length;
    await first.locator('[data-testid="docs-continue"]').click();
    await first.waitForURL('**/ready');
    await first.waitForTimeout(900);
    const result = await recording.stop();
    steps = result.steps;
    lines.push('--- a) recorded', ...steps.map(lineOf));
    const docClicks = steps.filter((step) => step.command === 'click' && TITLES.includes(step.name));
    checks.push(['B-61 recorder: clicking the three titles writes three click steps, in order', docClicks.map((step) => step.name).join('|') === TITLES.join('|'), `steps: ${steps.map(lineOf).join(' | ')}`]);
    checks.push(['B-61 recorder: the plain text writes nothing', !steps.some((step) => /Plain text/.test(lineOf(step))), `steps: ${steps.map(lineOf).join(' | ')}`]);
    checks.push(['B-61 recorder: the new tabs stay open', tabsOpen > 1 && session.extraPagesClosed === 0, `${tabsOpen} pages, ${session.extraPagesClosed} closed by the tool`]);
    const names = steps.map((step) => step.name);
    checks.push(['B-61 recorder: Continue is written after the documents', names.lastIndexOf('Continue') > names.lastIndexOf(TITLES[2] as string), `steps: ${steps.map(lineOf).join(' | ')}`]);
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
  }
} catch (error) {
  failed('B-61 recorder', error);
}

// ---- b) replay of the recorded steps

try {
  const root = workspaceFolder();
  const { workspace, session, runner } = await open(root);
  try {
    const saved = (name: string, list: WrittenStep[]): { id: string; file: string } => {
      const result = saveRecording({ workspace, kind: 'journey', name, use: [LOGIN_FLOW], before: [], steps: list });
      return { id: name, file: result.file };
    };
    const whole = saved('recorded/documents', steps);
    const without = saved('recorded/documents-skipped', steps.filter((step) => !TITLES.includes(step.name)));
    const passed = await runner.runJourney(whole);
    checks.push(['B-61 replay: the recorded steps pass', passed.status === 'passed', `${passed.status}${passed.failure ? `: ${passed.failure.reason}: ${passed.failure.message}` : ''}`]);
    const remarked = passed.steps.filter((step) => step.remarks.some((remark) => remark.includes(TAB_REMARK)));
    checks.push(['B-61 replay: each document step has the remark', remarked.length === 3 && remarked.every((step) => TITLES.some((title) => step.label.includes(title))), `remarks on: ${remarked.map((step) => step.label).join(' | ') || '(none)'}`]);
    checks.push(['B-61 replay: the journey has no tab warning', !passed.warnings.some((warning) => warning.includes(TAB_WARNING)), `warnings: ${passed.warnings.join(' | ') || '(none)'}`]);
    checks.push(['B-61 replay: one page is left', session.current.context.pages().length === 1, `${session.current.context.pages().length} pages`]);
    const missing = await runner.runJourney(without);
    checks.push(['B-61 replay: without the document steps, Continue fails as disabled', missing.status === 'failed' && /disabled/i.test(missing.failure?.reason ?? ''), `${missing.status}: ${missing.failure?.reason ?? '(no failure)'} ${missing.failure?.message ?? ''}`]);
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
  }
} catch (error) {
  failed('B-61 replay', error);
}

// ---- c) the explorer

try {
  const root = workspaceFolder();
  const { workspace, session, runner } = await open(root);
  try {
    const seed = loadSeed(workspace.paths.seedFile);
    const rules = loadDataRules(workspace.paths.dataRulesFile);
    const files = crawlFiles(workspace.paths.state);
    const crawl = emptyCrawl(null);
    await crawlApp({ workspace, seed, rules, session, runner, files, crawl, budgetMs: 3 * 60_000, maxJourneys: null, whenStuck: 'park', helper: null, log: (line) => lines.push(line), stopRequested: () => false });
    const routes = new Set(Object.values(crawl.states).map((state) => crawl.screens[state.screen]?.route ?? ''));
    checks.push(['B-61 explorer: passes the documents form and reaches the page after it', routes.has('/ready') && crawl.stuck.length === 0, `routes ${Array.from(routes).sort().join(' ')}; ${crawl.stuck.length} parked`]);
    const docsScreen = Object.values(crawl.screens).find((screen) => screen.route === '/documents');
    const labels = Object.values(docsScreen?.actions ?? {}).map((action) => `${action.kind}:${action.label}`);
    checks.push(['B-61 explorer: the documents page has a form action and no plain action for a title or the plain text', labels.some((label) => label.startsWith('form:')) && !labels.some((label) => TITLES.some((title) => label.includes(title)) || label.includes('Plain text')), `actions: ${labels.join(' | ')}`]);

    crawl.journeys = await writeJourneys({ workspace, crawl, journeys: planJourneys(crawl), verify: makeVerifier({ workspace, seed, session, runner, crawl }), retire: false, log: (line) => lines.push(line) });
    const written = filesUnder(workspace.paths.generated).filter((file) => file.endsWith('.yaml')).map((file) => ({ file: path.relative(root, file).split(path.sep).join('/'), text: readFileSync(file, 'utf8') }));
    lines.push('--- c) journeys', ...written.map((entry) => entry.file));
    const journey = written.find((entry) => entry.text.includes('click: Continue') && TITLES.every((title) => entry.text.includes(`click: ${title}`)));
    const text = journey?.text ?? '';
    const at = TITLES.map((title) => text.indexOf(`click: ${title}`));
    checks.push(['B-61 explorer: the journey holds the three clicks in order, then Continue', journey !== undefined && at[0]! >= 0 && at[0]! < at[1]! && at[1]! < at[2]! && at[2]! < text.indexOf('click: Continue') && !text.includes('Plain text'), journey ? journey.file : `no journey; files: ${written.map((entry) => entry.file).join(' ')}`]);
    const replays: string[] = [];
    for (const entry of written.filter((one) => /^journeys\/generated\/[^_]/.test(one.file))) {
      const result = await runner.runJourney({ id: entry.file, file: path.join(root, entry.file) });
      if (result.status !== 'passed' || result.warnings.some((warning) => warning.includes(TAB_WARNING))) replays.push(`${entry.file}: ${result.status} ${result.failure?.message ?? ''} ${result.warnings.join(' ')}`);
    }
    checks.push(['B-61 explorer: the written journeys replay clean', written.length > 0 && replays.length === 0, replays.length === 0 ? `${written.length} journeys` : replays.join('; ')]);
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
  }
} catch (error) {
  failed('B-61 explorer', error);
}

try {
  const root = workspaceFolder(`  - ${TITLES[1]}\n`);
  const { workspace, session, runner } = await open(root);
  try {
    const seed = loadSeed(workspace.paths.seedFile);
    const rules = loadDataRules(workspace.paths.dataRulesFile);
    const files = crawlFiles(workspace.paths.state);
    const crawl = emptyCrawl(null);
    await crawlApp({ workspace, seed, rules, session, runner, files, crawl, budgetMs: 3 * 60_000, maxJourneys: null, whenStuck: 'park', helper: null, log: (line) => lines.push(line), stopRequested: () => false });
    const why = crawl.stuck.map((one) => one.why).join(' | ');
    checks.push(['B-61 explorer: with one title on the do-not-click list, the form is stuck', crawl.stuck.length > 0 && why.includes('The main button stayed disabled'), `stuck: ${why || '(none)'}`]);
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
  }
} catch (error) {
  failed('B-61 explorer do-not-click', error);
}

// ---- d) a tab opened in a normal session

try {
  const root = workspaceFolder();
  const { session, runner } = await open(root);
  try {
    const reached = await runner.tryFlows([LOGIN_FLOW], true);
    if (!reached.ok) throw new Error(`login failed: ${reached.failure.message}`);
    const live: Page = session.current.page;
    await live.goto(`http://localhost:${PORT}/documents`);
    const before = session.extraPagesClosed;
    await live.getByText(TITLES[0] as string, { exact: true }).click();
    await live.waitForTimeout(800);
    checks.push(['B-61 session: a tab the page opens is closed at once and counted', session.current.context.pages().length === 1 && session.extraPagesClosed === before + 1, `${session.current.context.pages().length} pages; closed ${session.extraPagesClosed - before}`]);
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
  }
} catch (error) {
  failed('B-61 session', error);
}

server.close();
await sleep(50);

console.log('--- log');
for (const line of lines) console.log(line);
console.log('--- checks');
let ok = true;
for (const [name, passed, detail] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
  if (!passed) ok = false;
}
console.log(`${checks.filter((check) => check[1]).length} of ${checks.length} checks passed.`);
console.log(ok ? 'DOCUMENTS CHECK PASSED' : 'DOCUMENTS CHECK FAILED');
process.exit(ok ? 0 : 1);
