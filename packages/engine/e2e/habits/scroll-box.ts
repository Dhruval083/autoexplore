// Regression checks for B-55: a box that must be scrolled to its end before a button turns on
// (terms and conditions above Accept). Run with
//   cd packages/engine && xvfb-run -a npx tsx e2e/habits/scroll-box.ts
// A tiny app on 127.0.0.1:3300: a login, a home page, a terms gate (a box with a test id and an
// Accept that turns on at the box's end), a form (a field, an "I have read the terms" box that is
// off until a box on the page is scrolled to its end, and a Next that needs both), and a page with
// a long box and no disabled button. Four scenarios:
//  a) recorder: a real Recording, real mouse-wheel scrolling, then the clicks. The scroll that
//     turned Accept on is written (with the box's test id), a scroll that turned nothing on and
//     a scroll before typing are not.
//  b) replay:   the recorded steps pass; without the scroll step the click fails as "disabled",
//     with the hint line.
//  c) explorer: a crawl passes the gate and the form, and writes journeys with the scroll step
//     that replay clean.
//  d) command:  `scroll to the bottom` with no target scrolls the box to its end; with a target
//     the box that holds it; on a page with nothing to scroll it passes.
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

const PORT = 3300;
/** The "open" and "pre" links on the home page are shown only to the recorder scenarios. */
let variantLinks = false;

const header = `<header><nav><a data-testid="nav-home" href="/home">Home</a> <button data-testid="nav-logout" onclick="location.href='/auth/'">Log out</button></nav></header>`;
const page = (title: string, body: string, script = ''): string =>
  `<!doctype html><html><head><title>${title}</title></head><body style="margin:0">${header}<main>${body}</main><script>${script}</script></body></html>`;
const clauses = (count: number): string => Array.from({ length: count }, (_unused, at) => `<p data-testid="clause-${at + 1}">Clause ${at + 1}: the parties agree to what is written here.</p>`).join('');
const box = (testId: string): string => `<div data-testid="${testId}" style="height:120px;width:600px;overflow-y:auto;border:1px solid #888">${clauses(40)}</div>`;
const atEnd = (name: string): string => `${name}.scrollTop + ${name}.clientHeight >= ${name}.scrollHeight - 2`;

const pages: Record<string, (query: URLSearchParams) => string> = {
  '/home': () =>
    page(
      'Home',
      `<h1>Home</h1><button data-testid="open-terms" onclick="location.href='/terms'">Open the terms</button> <button data-testid="open-form" onclick="location.href='/form'">Open the form</button> <button data-testid="open-long" onclick="location.href='/long'">Open the long page</button>${
        variantLinks
          ? ` <button data-testid="open-form-open" onclick="location.href='/form?open=1'">Open the form, box ready</button> <button data-testid="open-form-pre" onclick="location.href='/form?pre=1'">Open the form, ticked</button>`
          : ''
      }`,
    ),
  '/terms': () =>
    page(
      'Terms and conditions',
      `<h1>Terms and conditions</h1>${box('terms-box')}<button class="MuiButton-contained" data-testid="accept" disabled onclick="location.href='/done'">Accept</button>`,
      `const box = document.querySelector('[data-testid=terms-box]'); const accept = document.querySelector('[data-testid=accept]');
box.addEventListener('scroll', () => { accept.disabled = !(${atEnd('box')}); });`,
    ),
  '/done': () => page('Done', '<h1>Done</h1><p>Accepted.</p>'),
  '/long': () => page('Long page', `<h1>Long page</h1>${box('long-box')}<button data-testid="back" onclick="location.href='/home'">Back</button>`),
  // The box is at the top, the field below a tall gap: the page scrolls too. ?open=1: the box is
  // ready from the start; ?pre=1: it is ready and ticked, and Next keeps the focus in the field, so no change event comes before its click.
  '/form': (query) => {
    const ready = query.has('open') || query.has('pre');
    return page(
      'Form',
      `<h1>Form</h1>${box('form-box')}<div style="height:1100px"></div>
<div class="MuiFormControl-root"><label for="ref">Reference</label><input id="ref" name="ref" data-testid="ref"></div>
<label><input type="checkbox" id="read" data-testid="read" ${ready ? '' : 'disabled'} ${query.has('pre') ? 'checked' : ''}> I have read the terms</label>
<button class="MuiButton-contained" data-testid="next" disabled ${query.has('pre') ? 'onmousedown="event.preventDefault()"' : ''} onclick="location.href='/done'">Next</button>`,
      `const box = document.querySelector('[data-testid=form-box]'); const read = document.getElementById('read');
const ref = document.getElementById('ref'); const next = document.querySelector('[data-testid=next]');
function refresh() { next.disabled = !(ref.value !== '' && read.checked); }
box.addEventListener('scroll', () => { if (${atEnd('box')}) read.disabled = false; });
ref.addEventListener('input', refresh); read.addEventListener('change', refresh); refresh();`,
    );
  },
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
  response.writeHead(200, { 'content-type': 'text/html' }).end(make(url.searchParams));
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));

function workspaceFolder(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'b55-scroll-box-'));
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
  writeFileSync(path.join(root, 'explore.seed.yaml'), 'entry points: [Home]\ndo not click:\n  - Log out\nwhen stuck: park\nverify new journeys: yes\notp: "123456"\nrandom seed: 7\n');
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

async function open(root: string) {
  const workspace = loadWorkspace(root);
  const choice = await launchBrowser(workspace.config, true);
  const session = new Session(workspace.config, choice);
  const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(root, 'report'), log: () => undefined });
  return { workspace, session, runner };
}

/** A step as a short line: the command, its name, and its targets. */
const lineOf = (step: WrittenStep): string => `${step.command}${step.name ? `: ${step.name}` : ''}${step.targets.length > 0 ? ` @ ${step.targets.join(' | ')}` : ''}`;
const indexOf = (steps: WrittenStep[], text: string): number => steps.findIndex((step) => lineOf(step).startsWith(text));
const scrollLines = (steps: WrittenStep[]): string[] => steps.filter((step) => step.command === 'scroll to the bottom').map(lineOf);

// ---- helpers that play a person: real mouse wheel, real clicks and keys

const isAtEnd = (page: Page, selector: string): Promise<boolean> =>
  page.evaluate((query) => {
    const element = query === 'page' ? (document.scrollingElement as Element) : document.querySelector(query);
    return element !== null && element.scrollTop + element.clientHeight >= element.scrollHeight - 2;
  }, selector);

/** Turns the mouse wheel over a box, a little at a time, until the box (or the page) is at its end. */
async function wheelToEnd(page: Page, selector: string, over: { x: number; y: number }): Promise<void> {
  await page.mouse.move(over.x, over.y);
  for (let turn = 0; turn < 80 && !(await isAtEnd(page, selector)); turn += 1) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(40);
  }
  if (!(await isAtEnd(page, selector))) throw new Error(`${selector} did not reach its end`);
  await page.waitForTimeout(450);
}

const boxCentre = async (page: Page, testId: string): Promise<{ x: number; y: number }> => {
  const found = await page.locator(`[data-testid="${testId}"]`).boundingBox();
  if (!found) throw new Error(`${testId} is not shown`);
  return { x: found.x + found.width / 2, y: found.y + found.height / 2 };
};

/** Logs in with the runner, starts a Recording on the home page, lets `drive` play the person, and answers the steps. */
async function recordWith(drive: (page: Page) => Promise<void>): Promise<WrittenStep[]> {
  variantLinks = true;
  const root = workspaceFolder();
  const { workspace, session, runner } = await open(root);
  try {
    const reached = await runner.tryFlows([LOGIN_FLOW], true);
    if (!reached.ok) throw new Error(`login failed: ${reached.failure.message}`);
    const { context, page, inpage } = session.current;
    const recording = await Recording.start({
      context,
      page,
      inpage,
      kind: 'journey',
      writeFallbacks: workspace.config.targets.writeFallbacks,
      secretNameFor: (text) => workspace.values.secretNameFor(text),
      nameFirstScreen: true,
    });
    await drive(page);
    await page.waitForTimeout(900);
    const result = await recording.stop();
    return result.steps;
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
    variantLinks = false;
  }
}

const failed = (what: string, error: unknown): void => {
  checks.push([`${what}: the check ran`, false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
};

// ---- a) the recorder

let termsSteps: WrittenStep[] = [];
try {
  termsSteps = await recordWith(async (page) => {
    await page.locator('[data-testid="open-terms"]').click();
    await page.locator('[data-testid="terms-box"]').waitFor();
    await page.waitForTimeout(700);
    await wheelToEnd(page, '[data-testid="terms-box"]', await boxCentre(page, 'terms-box'));
    await page.locator('[data-testid="accept"]').click();
    await page.waitForURL('**/done');
  });
  lines.push('--- a) terms', ...termsSteps.map(lineOf));
  const scroll = indexOf(termsSteps, 'scroll to the bottom');
  const accept = indexOf(termsSteps, 'click: Accept');
  checks.push(['B-55 recorder: the scroll that turned Accept on is written, with the box\'s test id', scrollLines(termsSteps).join('|') === 'scroll to the bottom: Terms and conditions @ testid=terms-box', `scroll lines: ${scrollLines(termsSteps).join(' | ') || '(none)'}`]);
  checks.push(['B-55 recorder: the scroll is right before "click: Accept"', scroll >= 0 && accept === scroll + 1, `scroll at ${scroll}, Accept at ${accept}`]);
} catch (error) {
  failed('B-55 recorder terms', error);
}

try {
  const long = await recordWith(async (page) => {
    await page.locator('[data-testid="open-long"]').click();
    await page.locator('[data-testid="long-box"]').waitFor();
    await page.waitForTimeout(700);
    await wheelToEnd(page, '[data-testid="long-box"]', await boxCentre(page, 'long-box'));
    await page.locator('[data-testid="back"]').click();
    await page.waitForURL('**/home');
  });
  lines.push('--- a) long page', ...long.map(lineOf));
  checks.push(['B-55 recorder: scrolling a long box with no disabled button writes nothing', scrollLines(long).length === 0 && indexOf(long, 'click: Back') >= 0, `steps: ${long.map(lineOf).join(' | ')}`]);
} catch (error) {
  failed('B-55 recorder long box', error);
}

try {
  // The page scrolled to its end, then typed, ticked, Next: the page scroll is no step.
  const typed = await recordWith(async (page) => {
    await page.locator('[data-testid="open-form-open"]').click();
    await page.locator('[data-testid="next"]').waitFor();
    await page.waitForTimeout(700);
    await wheelToEnd(page, 'page', { x: 900, y: 500 });
    await page.locator('[data-testid="ref"]').click();
    await page.keyboard.type('R-100', { delay: 25 });
    await page.locator('[data-testid="read"]').click();
    await page.waitForTimeout(300);
    await page.locator('[data-testid="next"]').click();
    await page.waitForURL('**/done');
  });
  lines.push('--- a) form, page scroll then typing', ...typed.map(lineOf));
  checks.push(['B-55 recorder: a page scroll, then typing, ticking and Next, writes no scroll step', scrollLines(typed).length === 0 && indexOf(typed, 'click: Next') >= 0 && indexOf(typed, 'check') >= 0, `steps: ${typed.map(lineOf).join(' | ')}`]);
} catch (error) {
  failed('B-55 recorder typing after a scroll', error);
}

try {
  // Typing that sends no key press (a paste, an input method): the input event alone ends the credit.
  const pasted = await recordWith(async (page) => {
    await page.locator('[data-testid="open-form-pre"]').click();
    await page.locator('[data-testid="next"]').waitFor();
    await page.waitForTimeout(700);
    await wheelToEnd(page, 'page', { x: 900, y: 500 });
    await page.focus('[data-testid="ref"]');
    await page.keyboard.insertText('R-200');
    await page.waitForTimeout(300);
    await page.locator('[data-testid="next"]').click();
    await page.waitForURL('**/done');
  });
  lines.push('--- a) form, page scroll then pasting', ...pasted.map(lineOf));
  checks.push(['B-55 recorder: a page scroll, then text put in with no key press, then Next, writes no scroll step', scrollLines(pasted).length === 0 && indexOf(pasted, 'click: Next') >= 0, `steps: ${pasted.map(lineOf).join(' | ')}`]);
} catch (error) {
  failed('B-55 recorder pasting after a scroll', error);
}

try {
  // The box scroll turns the checkbox on: exactly one scroll step, before "check".
  const turned = await recordWith(async (page) => {
    await page.locator('[data-testid="open-form"]').click();
    await page.locator('[data-testid="form-box"]').waitFor();
    await page.waitForTimeout(700);
    await wheelToEnd(page, '[data-testid="form-box"]', await boxCentre(page, 'form-box'));
    await wheelToEnd(page, 'page', { x: 900, y: 500 });
    await page.locator('[data-testid="ref"]').click();
    await page.keyboard.type('R-300', { delay: 25 });
    await page.locator('[data-testid="read"]').click();
    await page.waitForTimeout(300);
    await page.locator('[data-testid="next"]').click();
    await page.waitForURL('**/done');
  });
  lines.push('--- a) form, box scroll turns the checkbox on', ...turned.map(lineOf));
  const scroll = indexOf(turned, 'scroll to the bottom');
  checks.push(['B-55 recorder: a box scroll that turned the checkbox on writes exactly one scroll step, before "check"', scrollLines(turned).join('|') === 'scroll to the bottom: Form @ testid=form-box' && scroll >= 0 && scroll < indexOf(turned, 'check'), `steps: ${turned.map(lineOf).join(' | ')}`]);
} catch (error) {
  failed('B-55 recorder box scroll turning a checkbox on', error);
}

// ---- b) replay of the recorded steps

try {
  const root = workspaceFolder();
  const { workspace, session, runner } = await open(root);
  try {
    const saved = (name: string, steps: WrittenStep[]): { id: string; file: string } => {
      const result = saveRecording({ workspace, kind: 'journey', name, use: [LOGIN_FLOW], before: [], steps });
      return { id: name, file: result.file };
    };
    const withScroll = saved('recorded/terms', termsSteps);
    const without = saved('recorded/terms-no-scroll', termsSteps.filter((step) => step.command !== 'scroll to the bottom'));
    const passed = await runner.runJourney(withScroll);
    checks.push(['B-55 replay: the recorded steps pass', passed.status === 'passed', `${passed.status}${passed.failure ? `: ${passed.failure.reason}: ${passed.failure.message} ${passed.failure.detail.join(' ')}` : ''}`]);
    const missing = await runner.runJourney(without);
    const detail = missing.failure?.detail.join(' ') ?? '';
    checks.push(['B-55 replay: the same steps without the scroll step fail with "disabled"', missing.status === 'failed' && /disabled/i.test(missing.failure?.reason ?? '') && missing.failure?.step.command === 'click', `${missing.status}: ${missing.failure?.reason ?? '(no failure)'} ${missing.failure?.message ?? ''}`]);
    checks.push(['B-55 replay: the failure carries the "scroll to the bottom" hint', detail.includes('A box on this screen is not scrolled to its end') && detail.includes('- scroll to the bottom'), `detail: ${detail || '(none)'}`]);
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
  }
} catch (error) {
  failed('B-55 replay', error);
}

// ---- c) the explorer

function filesUnder(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    return statSync(full).isDirectory() ? filesUnder(full) : [full];
  });
}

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
    checks.push(['B-55 explorer: reaches the done page behind the terms gate, and the form is passed', routes.has('/done') && crawl.stuck.length === 0, `routes ${Array.from(routes).sort().join(' ')}; ${crawl.stuck.length} parked`]);
    const forms = Object.values(crawl.screens).flatMap((screen) => Object.values(screen.actions).filter((action) => action.form).map((action) => ({ route: screen.route, status: action.status })));
    checks.push(['B-55 explorer: the terms gate and the form are form actions that were passed', ['/terms', '/form'].every((route) => forms.some((form) => form.route === route && form.status === 'done')), `forms: ${forms.map((form) => `${form.route}=${form.status}`).join(' ')}`]);

    crawl.journeys = await writeJourneys({ workspace, crawl, journeys: planJourneys(crawl), verify: makeVerifier({ workspace, seed, session, runner, crawl }), retire: false, log: (line) => lines.push(line) });
    const written = filesUnder(workspace.paths.generated).filter((file) => file.endsWith('.yaml')).map((file) => ({ file: path.relative(root, file).split(path.sep).join('/'), text: readFileSync(file, 'utf8') }));
    lines.push('--- c) journeys', ...written.map((entry) => entry.file));
    const gate = written.find((entry) => /route: \/terms/.test(entry.text) && entry.text.includes('click: Accept'));
    const form = written.find((entry) => /route: \/form/.test(entry.text) && entry.text.includes('click: Next'));
    const before = (entry: { text: string } | undefined, after: string): boolean => {
      const text = entry?.text ?? '';
      const scroll = text.indexOf('- scroll to the bottom');
      const at = text.indexOf(after);
      return scroll >= 0 && at > scroll && !text.slice(scroll, at).includes('- click:');
    };
    checks.push(['B-55 explorer: the gate journey holds "scroll to the bottom" before "click: Accept"', before(gate, '- click: Accept'), gate ? gate.file : `no journey; files: ${written.map((entry) => entry.file).join(' ')}`]);
    checks.push(['B-55 explorer: the form journey holds "scroll to the bottom" before "check"', before(form, '- check:'), form ? form.file : `no journey; files: ${written.map((entry) => entry.file).join(' ')}`]);
    const outcomes = crawl.journeys ?? [];
    const unclean = outcomes.filter((outcome) => !['new', 'changed', 'unchanged'].includes(outcome.status) || /_unverified/.test(outcome.file));
    checks.push(['B-55 explorer: every written journey was verified by a replay', outcomes.length > 0 && unclean.length === 0 && !written.some((entry) => /_unverified/.test(entry.file)), `${outcomes.map((outcome) => outcome.status).join(', ')}`]);
    const replays: string[] = [];
    for (const entry of written.filter((one) => /^journeys\/generated\/[^_]/.test(one.file))) {
      const result = await runner.runJourney({ id: entry.file, file: path.join(root, entry.file) });
      if (result.status !== 'passed') replays.push(`${entry.file}: ${result.status} ${result.failure?.message ?? ''}`);
    }
    checks.push(['B-55 explorer: the written journeys replay clean', written.length > 0 && replays.length === 0, replays.length === 0 ? `${written.length} journeys` : replays.join('; ')]);
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
  }
} catch (error) {
  failed('B-55 explorer', error);
}

// ---- d) the command

try {
  const root = workspaceFolder();
  const { session, runner } = await open(root);
  try {
    const journey = (name: string, steps: string): { id: string; file: string } => {
      const file = path.join(root, 'journeys', 'manual', `${name}.yaml`);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, `journey: ${name}\nuse: common/login\n\nsteps:\n  - on screen: Home\n    route: /home\n${steps}`);
      return { id: name, file };
    };
    const endOf = async (testId: string): Promise<boolean> => isAtEnd(session.current.page, `[data-testid="${testId}"]`);

    const bare = await runner.runJourney(journey('bare', `  - click: Open the long page\n    target: testid=open-long\n  - on screen: Long page\n    route: /long\n  - scroll to the bottom\n`));
    checks.push(['B-55 command: "scroll to the bottom" with no target scrolls the box to its end', bare.status === 'passed' && (await endOf('long-box')), `${bare.status}${bare.failure ? `: ${bare.failure.message}` : ''}; box at end: ${await endOf('long-box').catch(() => false)}`]);

    const aimed = await runner.runJourney(journey('aimed', `  - click: Open the long page\n    target: testid=open-long\n  - on screen: Long page\n    route: /long\n  - scroll to the bottom: Clauses\n    target: testid=clause-3\n`));
    checks.push(['B-55 command: with a target it scrolls the box that holds the target', aimed.status === 'passed' && (await endOf('long-box')), `${aimed.status}${aimed.failure ? `: ${aimed.failure.message}` : ''}; box at end: ${await endOf('long-box').catch(() => false)}`]);

    const nothing = await runner.runJourney(journey('nothing', `  - scroll to the bottom\n  - click: Open the long page\n    target: testid=open-long\n`));
    checks.push(['B-55 command: a page with nothing to scroll passes', nothing.status === 'passed', `${nothing.status}${nothing.failure ? `: ${nothing.failure.message}` : ''}`]);
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
  }
} catch (error) {
  failed('B-55 command', error);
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
console.log(ok ? 'SCROLL BOX CHECK PASSED' : 'SCROLL BOX CHECK FAILED');
process.exit(ok ? 0 : 1);
