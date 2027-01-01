// Check for B-49 and B-50: error screens are recorded once and not explored, and generated journeys
// are named without "-happy". Run with
//   cd packages/engine && xvfb-run -a npx tsx e2e/habits/error-screens.ts
// A tiny app on 127.0.0.1:3292 with, behind a home page with a header menu:
//  - /late:   a working page whose error dialog (with a backdrop, as in the app) works on its first visit and opens 800 ms after load on the next ones, when its data call fails (the crawl must give it up)
//  - /giro:   an error message in the page text; its buttons must never be clicked
//  - /limits: a crash under the development overlay (an iframe), then an uncaught error
//  - a home button that opens an error dialog (reached by a click)
//  - /blank:  a white page
//  - /form:   a form with a hint holding "Unable to"; not an error screen, and it passes
//  - /safe:   "Failsafe settings are on" and a button "Try again later"; whole words only, buttons never count
// Then the crawl's errorScreens, coverage.md, the journey files in _errors/ and the file names are read.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { collectJourneys, loadDataRules, loadSeed, loadWorkspace, DEFAULT_ERROR_WORDS } from '../../src/core/index.js';
import { coverageMarkdown, crawlApp, crawlFiles, emptyCrawl, makeVerifier, planJourneys, readLog, writeJourneys } from '../../src/explorer/index.js';
import { JourneyRunner, launchBrowser, Session } from '../../src/runner/index.js';
import { LocalScreenshots } from '../../src/visual/index.js';

const PORT = 3292;
let lateVisits = 0;
const header = `<header><nav><a data-testid="nav-home" href="/home">Home</a> <button data-testid="nav-logout" onclick="location.href='/auth/'">Log out</button></nav></header>`;
const page = (title: string, body: string, script = ''): string =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${header}<main>${body}</main><script>${script}</script></body></html>`;
const go = (to: string): string => `onclick="location.href='${to}'"`;
const ordinary = (title: string): (() => string) => () => page(title, `<h1>${title}</h1><p>Nothing to do here.</p>`);

const crashFrame = `<html><body><div>Uncaught runtime errors:</div><div>×</div><div>ERROR</div><div>Cannot read properties of undefined (reading 'limits')</div></body></html>`;

const pages: Record<string, () => string> = {
  '/home': () =>
    page(
      'Home',
      `<h1>Home</h1>
<button data-testid="open-late" ${go('/late')}>Standing instructions</button>
<button data-testid="open-giro" ${go('/giro')}>Manage GIRO</button>
<button data-testid="open-limits" ${go('/limits')}>Transfer limits</button>
<button data-testid="open-blank" ${go('/blank')}>Statements</button>
<button data-testid="open-form" ${go('/form')}>Change settings</button>
<button data-testid="open-safe" ${go('/safe')}>Safety</button>
<button data-testid="open-details" onclick="document.getElementById('oops').hidden = false">Open details</button>
<div id="oops" role="dialog" aria-modal="true" aria-label="Details" hidden><h2>An error occurred</h2><button data-testid="oops-close" onclick="document.getElementById('oops').hidden = true">Close</button></div>`,
    ),
  // A working page; the error dialog opens 800 ms after load.
  '/late': () =>
    page(
      'Standing instructions',
      `<h1>Standing instructions</h1>
<button data-testid="late-add" ${go('/lateAdd')}>Add</button>
<button data-testid="late-edit" ${go('/lateEdit')}>Edit</button>
<button data-testid="late-remove" ${go('/lateRemove')}>Remove</button>
<div id="late" role="dialog" aria-modal="true" aria-label="Notice" style="position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:1000" hidden><h2>Something went wrong</h2><p>Please try again later.</p><button data-testid="late-ok" onclick="document.getElementById('late').hidden = true">OK</button></div>`,
      `fetch('/api/standing').then((reply) => { if (!reply.ok) document.getElementById('late').hidden = false; });`,
    ),
  '/lateAdd': ordinary('Add instruction'),
  '/lateEdit': ordinary('Edit instruction'),
  '/lateRemove': ordinary('Remove instruction'),
  '/giro': () =>
    page(
      'Manage GIRO',
      `<h1>Manage GIRO</h1><p>Unable to retrieve your GIRO arrangements</p>
<button data-testid="giro-new" onclick="this.insertAdjacentHTML('afterend', '<p>Error</p>')">New arrangement</button>
<button data-testid="giro-stop" onclick="this.insertAdjacentHTML('afterend', '<p>Error</p>')">Stop arrangement</button>`,
    ),
  '/limits': () =>
    page(
      'Transfer limits',
      `<h1>Transfer limits</h1>`,
      `const frame = document.createElement('iframe');
frame.id = 'webpack-dev-server-client-overlay';
frame.setAttribute('style', 'position:fixed;inset:0;width:100vw;height:100vh;border:none;z-index:2147483647');
frame.srcdoc = ${JSON.stringify(crashFrame)};
document.body.appendChild(frame);
setTimeout(() => { throw new Error("Cannot read properties of undefined (reading 'limits')"); }, 0);`,
    ),
  '/blank': () => '<!doctype html><html><head><title>Blank</title></head><body></body></html>',
  '/form': () =>
    page(
      'Change settings',
      `<h1>Change settings</h1>
<div class="MuiFormControl-root"><label for="nick">Nickname</label><input id="nick" name="nickname"><p class="MuiFormHelperText-root">Unable to change after saving</p></div>
<button class="MuiButton-contained" data-testid="form-save" ${go('/form-done')}>Save</button>`,
    ),
  '/form-done': () => page('Saved', '<h1>Saved</h1><div class="MuiAlert-root" role="alert">Saved.</div>'),
  '/safe': () => page('Safety', `<h1>Safety</h1><p>Failsafe settings are on</p><button data-testid="safe-next" ${go('/safe-next')}>Try again later</button>`),
  '/safe-next': ordinary('Safety details'),
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/api/standing') {
    // The first visit works. Every later one fails after 800 ms, as the bank's mock does once it is out of data: the error dialog opens then.
    lateVisits += 1;
    setTimeout(() => response.writeHead(lateVisits > 1 ? 500 : 200, { 'content-type': 'application/json' }).end('{}'), lateVisits > 1 ? 800 : 0);
    return;
  }
  if (url.pathname === '/afterLogin') {
    response.writeHead(302, { location: '/home' }).end();
    return;
  }
  if (url.pathname === '/auth/' || url.pathname === '/auth') {
    response.writeHead(200, { 'content-type': 'text/html' }).end(
      `<!doctype html><html><head><title>Login</title></head><body><main><input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="location.href='/afterLogin'">Log in</button></main></body></html>`,
    );
    return;
  }
  const make = pages[url.pathname];
  if (!make) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(make());
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));

const root = mkdtempSync(path.join(tmpdir(), 'b49-errors-'));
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
writeFileSync(path.join(root, 'explore.seed.yaml'), `entry points: [Home]
do not click:
  - Log out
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
  // "Fail" is a word of its own here: "Failsafe" must not match it (whole words only).
  seed.errorWords = [...DEFAULT_ERROR_WORDS, 'Fail'];
  const rules = loadDataRules(workspace.paths.dataRulesFile);
  const choice = await launchBrowser(workspace.config, true);
  session = new Session(workspace.config, choice);
  const files = crawlFiles(workspace.paths.state);
  const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(files.folder, 'runner'), log: () => undefined });
  const crawl = emptyCrawl(null);
  const started = Date.now();
  await crawlApp({ workspace, seed, rules, session, runner, files, crawl, budgetMs: 5 * 60_000, maxJourneys: null, whenStuck: 'park', helper: null, log: (line) => lines.push(line), stopRequested: () => false });
  checks.push(['the crawl finished', crawl.status === 'finished', `${crawl.status}: ${crawl.reason}; ${crawl.counters.actions} clicks, ${crawl.counters.travels} trips, ${crawl.counters.freshLogins} fresh logins in ${Math.round((Date.now() - started) / 1000)} s`]);

  const routeOfState = (id: string): string => crawl.screens[crawl.states[id]?.screen ?? '']?.route ?? '';
  const errors = crawl.errorScreens ?? [];
  const entry = (route: string, kind: string) => errors.filter((one) => one.route === route && one.kind === kind);
  lines.push(`error screens: ${errors.map((one) => `${one.kind} ${one.route} "${one.phrase}"`).join(' | ')}`);

  // Each error screen is listed once, with the right kind and words.
  const late = entry('/late', 'dialog');
  const giro = entry('/giro', 'page');
  const limits = entry('/limits', 'crash');
  const details = entry('/home', 'dialog');
  checks.push(['exactly four error screens, one each', errors.length === 4 && late.length === 1 && giro.length === 1 && limits.length === 1 && details.length === 1, `${errors.length}: ${errors.map((one) => `${one.kind} ${one.route}`).join(', ')}`]);
  checks.push(['the late dialog: Something went wrong', late[0]?.phrase === 'Something went wrong', `${late[0]?.phrase} / ${late[0]?.text}`]);
  checks.push(['the page message: Unable to', giro[0]?.phrase === 'Unable to', `${giro[0]?.phrase} / ${giro[0]?.text}`]);
  checks.push(
    ['the crash: heading and message', limits[0]?.phrase === 'Uncaught runtime errors' && limits[0]?.text === "Cannot read properties of undefined (reading 'limits')", `${limits[0]?.phrase} / ${limits[0]?.text}`],
  );
  checks.push(['the details dialog: An error occurred', details[0]?.phrase === 'An error occurred', `${details[0]?.phrase} / ${details[0]?.text}`]);
  checks.push(['no page of /safe or /form is an error screen', !errors.some((one) => one.route === '/safe' || one.route === '/form' || one.route === '/form-done'), errors.map((one) => one.route).join(' ')]);

  // The /late state is given up: brokenBy is set, its other buttons are never tried, and few clicks start from it.
  const lateStates = Object.values(crawl.states).filter((state) => routeOfState(state.id) === '/late');
  const lateIds = new Set(lateStates.map((state) => state.id));
  const broken = lateStates.filter((state) => state.brokenBy !== undefined || state.error !== undefined);
  const log = readLog(files);
  const fromLate = log.filter((entryLine) => lateIds.has(entryLine.from));
  checks.push(['the /late state was given up (brokenBy set)', lateStates.some((state) => state.brokenBy !== undefined), `${lateStates.length} states, ${broken.length} given up`]);
  const lateActions = Object.values(crawl.screens).filter((screen) => screen.route === '/late').flatMap((screen) => Object.values(screen.actions));
  const lateStatus = (label: string): string => lateActions.find((action) => action.label === label)?.status ?? 'none';
  checks.push([
    '/late: the buttons not clicked before the error are "error screen", none failed',
    ['Add', 'Edit', 'Remove'].every((label) => ['error screen', 'done'].includes(lateStatus(label))) && ['Add', 'Edit', 'Remove'].some((label) => lateStatus(label) === 'error screen'),
    `${lateStatus('Add')}, ${lateStatus('Edit')}, ${lateStatus('Remove')}`,
  ]);
  // After the first failed click the state is given up (B-49): at most one more click starts from a /late state.
  checks.push(['at most 2 log lines start from a /late state', fromLate.length <= 2, `${fromLate.length}: ${fromLate.map((one) => `${one.action} -> ${one.outcome}`).join('; ')}`]);
  // Each trip to /late is the click on "Standing instructions". One first click, one more for a crawl that went home in between: at most 2.
  const trips = log.filter((one) => one.action === 'testid=open-late' || one.action.includes('Standing instructions')).length;
  checks.push(['at most 2 clicks into /late', trips <= 2, `${trips} clicks on its home button`]);

  // /giro: nothing clicked on it, its buttons are "error screen".
  const giroIds = new Set(Object.values(crawl.states).filter((state) => routeOfState(state.id) === '/giro').map((state) => state.id));
  const fromGiro = log.filter((one) => giroIds.has(one.from));
  const giroActions = Object.values(crawl.screens).filter((screen) => screen.route === '/giro').flatMap((screen) => Object.values(screen.actions));
  checks.push(['/giro: no click from its screen', giroIds.size > 0 && fromGiro.length === 0, `${giroIds.size} states, ${fromGiro.length} log lines`]);
  checks.push(['/giro: its buttons are "error screen"', giroActions.length === 2 && giroActions.every((action) => action.status === 'error screen'), giroActions.map((action) => `${action.label}: ${action.status}`).join(', ')]);

  // /limits: a crash, and a fresh login after it.
  checks.push(['after the crash the crawl logged in afresh', crawl.counters.freshLogins >= 2, `${crawl.counters.freshLogins} fresh logins`]);

  // /blank is a white page.
  checks.push(['/blank is a white page', crawl.whitePages.filter((one) => one.route === '/blank').length === 1, crawl.whitePages.map((one) => one.route).join(' ') || 'none']);

  // /form is a form that passes; /safe is a normal page.
  const formAction = Object.values(crawl.screens).flatMap((screen) => Object.values(screen.actions)).find((action) => action.form && action.targets.includes('testid=form-save'));
  checks.push(['/form is not an error screen and its form passes', formAction?.status === 'done', `status ${formAction?.status ?? 'none'}`]);
  const safeNext = Object.values(crawl.states).some((state) => routeOfState(state.id) === '/safe-next');
  checks.push(['/safe is a normal page: its button was clicked', safeNext, safeNext ? 'reached /safe-next' : 'not reached']);

  // The coverage report.
  const text = coverageMarkdown(crawl);
  checks.push(['coverage.md has "## Error screens"', text.includes('## Error screens'), ''], );
  for (const [route, words] of [['/late', 'error dialog'], ['/giro', 'error message on the page'], ['/limits', 'app crash'], ['/home', 'error dialog']] as const) {
    const row = text.split('\n').filter((one) => one.startsWith(`| ${words} | ${route} |`));
    checks.push([`coverage.md lists ${route} once as ${words}`, row.length === 1, row[0] ?? 'missing']);
  }
  checks.push(['coverage.md lists the white page', text.includes('| /blank | Statements |'), '']);

  // The journeys.
  const planned = planJourneys(crawl);
  const outcomes = await writeJourneys({ workspace, crawl, journeys: planned, verify: makeVerifier({ workspace, seed, session, runner, crawl }), retire: false, log: (line) => lines.push(line) });
  const generated = readdirSync(workspace.paths.generated, { recursive: true }).map(String).filter((name) => name.endsWith('.yaml')).map((name) => name.split(path.sep).join('/'));
  lines.push(`files: ${generated.join(', ')}`);
  const errored = outcomes.filter((outcome) => outcome.status === 'error screen');
  for (const [route, words] of [['/late', 'Something went wrong'], ['/giro', 'Unable to'], ['/limits', 'Uncaught runtime errors'], ['/home', 'An error occurred']] as const) {
    const found = errored.filter((outcome) => outcome.file.includes('/generated/_errors/') && (outcome.reason ?? '').includes(`on ${route} ("${words}")`));
    checks.push([`a journey to ${route} is in generated/_errors/`, found.length >= 1, found.map((outcome) => outcome.file).join(', ') || 'none']);
  }
  checks.push(['no error journey was replayed or kept in generated/', generated.filter((name) => !name.startsWith('_')).length === outcomes.filter((outcome) => outcome.status === 'new').length, `${generated.length} files`]);
  checks.push(['no generated file name ends in -happy', generated.every((name) => !/-happy(-\d+)?\.yaml$/.test(name)), generated.filter((name) => name.includes('happy')).join(', ') || 'none']);
  const form = outcomes.find((outcome) => (outcome.screens ?? []).includes('page /form-done'));
  checks.push(['the form journey is in generated/, not _errors/, and verified', form !== undefined && form.status === 'new' && !form.file.includes('/_errors/') && !form.file.includes('/_unverified/'), `${form?.status} ${form?.file}`]);
  const unverified = outcomes.filter((outcome) => outcome.status === 'unverified');
  checks.push(['every other journey passed its replay', unverified.length === 0, unverified.map((outcome) => `${outcome.title}: ${outcome.reason ?? ''}`).join('; ') || 'none unverified']);
  const run = collectJourneys(workspace.paths, []).journeys;
  checks.push(['run takes none of the _errors files', run.length > 0 && run.every((ref) => !ref.file.includes(`${path.sep}_errors${path.sep}`)), `${run.length} journeys`]);
  const named = collectJourneys(workspace.paths, [path.join(workspace.paths.generated, '_errors')]).journeys;
  checks.push(['naming _errors/ includes them', named.length === generated.filter((name) => name.startsWith('_errors/')).length && named.length > 0, `${named.length} files`]);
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
console.log(ok ? 'B49 ERROR SCREENS CHECK PASSED' : 'B49 ERROR SCREENS CHECK FAILED');
process.exit(ok ? 0 : 1);
