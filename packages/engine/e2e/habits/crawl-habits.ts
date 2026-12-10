// Regression checks for the Checkpoint B fixes (DECISIONS B-34, B-42), part 4. Run with
//   cd packages/engine && xvfb-run -a npx tsx e2e/habits/crawl-habits.ts
// A tiny app on 127.0.0.1:3295 changes its pages by `mode`, one scenario after the other:
//  - park:   three forms whose main button never gets enabled, so each is parked. After a
//            park the crawl must go home by clicking (the go-home flow), not log in afresh (B-42).
//  - ladder: a text box whose first value (the tool's) is not accepted: the app wants six
//            digits, the label says nothing, Next stays disabled and no error shows (B-42).
//  - ask:    in ask mode, a form that is read on the first visit and cannot be read on the
//            second (a menu opens as soon as a value is typed, and a menu hides the form) (B-42).
//  - doctor: the real doctor on this app: a blank login page (B-34), and requests to other
//            sites that are only counted (B-42).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadDataRules, loadSeed, loadWorkspace } from '../../src/core/index.js';
import { crawlApp, crawlFiles, emptyCrawl, type CrawlState } from '../../src/explorer/index.js';
import type { PersonHelper } from '../../src/explorer/index.js';
import { JourneyRunner, launchBrowser, runDoctor, Session } from '../../src/runner/index.js';
import { LocalScreenshots } from '../../src/visual/index.js';

const PORT = 3295;
type Mode = 'park' | 'ladder' | 'ask' | 'doctor blank' | 'doctor outside';
let mode: Mode = 'park';
let formVisits = 0;

const outside = `<img src="https://tracker.example.invalid/pixel.gif" alt="" style="width:1px;height:1px"><script>fetch('http://analytics.example.invalid/collect').catch(() => {});</script>`;
const header = `<header><nav><a data-testid="nav-home" href="/home">Home</a> <button data-testid="nav-logout" onclick="location.href='/auth/'">Log out</button></nav></header>`;
const page = (title: string, body: string, script = ''): string =>
  `<!doctype html><html><head><title>${title}</title></head><body>${header}<main>${body}</main>${mode === 'doctor outside' ? outside : ''}<script>${script}</script></body></html>`;
const field = (id: string, label: string, extra = ''): string => `<div class="MuiFormControl-root"><label for="${id}">${label}</label><input id="${id}" name="${id}" ${extra}></div>`;

const pages: Record<string, () => string> = {
  '/home': () =>
    page(
      'Home',
      mode === 'park'
        ? `<h1>Home</h1><section><h2>First</h2><button data-testid="open-1" onclick="location.href='/f1'">Open form one</button></section><div><a data-testid="open-2" href="/f2">Open form two</a></div><div class="MuiPaper-root MuiCard-root" style="cursor:pointer;padding:8px" onclick="location.href='/f3'">Open form three</div>`
        : mode === 'ladder'
          ? `<h1>Home</h1><button data-testid="open-code" onclick="location.href='/code'">Open the code form</button>`
          : mode === 'ask'
            ? `<h1>Home</h1><button data-testid="open-ask" onclick="location.href='/ask'">Open the odd form</button>`
            : '<h1>Home</h1><p>Welcome back.</p>',
    ),
  // The main button never gets enabled, and no field is flagged.
  '/f1': () => page('Form one', `<h1>Form one</h1>${field('ref', 'Reference')}<button class="MuiButton-contained" data-testid="next" disabled>Next</button>`),
  '/f2': () => page('Form two', `<h1>Form two</h1>${field('ref', 'Reference')}<button class="MuiButton-contained" data-testid="next" disabled>Next</button>`),
  '/f3': () => page('Form three', `<h1>Form three</h1>${field('ref', 'Reference')}<button class="MuiButton-contained" data-testid="next" disabled>Next</button>`),
  // Six digits wanted; the label gives no hint, only the length limit is in the page.
  '/code': () =>
    page(
      'Code form',
      `<h1>Code form</h1>${field('ref', 'Reference', 'maxlength="6"')}<button class="MuiButton-contained" data-testid="next" disabled onclick="location.href='/done'">Next</button>`,
      `const box = document.getElementById('ref');
box.addEventListener('input', () => { document.querySelector('[data-testid=next]').disabled = !/^\\d{6}$/.test(box.value); });`,
    ),
  '/done': () => page('Done', '<h1>Done</h1><p>Accepted.</p>'),
  // The first visit shows a plain form; later visits open a menu at the first typed character.
  '/ask': () => {
    formVisits += 1;
    return page(
      'Odd form',
      `<h1>Odd form</h1>${field('ref', 'Reference')}<button class="MuiButton-contained" data-testid="next" disabled>Next</button><div id="hints" role="menu" style="display:none"><div role="menuitem" tabindex="0">Suggestion</div></div>`,
      formVisits >= 2 ? `document.getElementById('ref').addEventListener('input', () => { document.getElementById('hints').style.display = 'block'; });` : '',
    );
  },
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/auth/' || url.pathname === '/auth') {
    const body =
      mode === 'doctor blank'
        ? '<!doctype html><html><head></head><body></body></html>'
        : `<!doctype html><html><head><title>Login</title></head><body><main><input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="location.href='/home'">Log in</button></main>${mode === 'doctor outside' ? outside : ''}</body></html>`;
    response.writeHead(200, { 'content-type': 'text/html' }).end(body);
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
  const root = mkdtempSync(path.join(tmpdir(), 'b42-crawl-habits-'));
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

/** One crawl of the app in `mode`; `ask` gives a person helper that never answers. */
async function crawlIn(next: Mode, whenStuck: 'park' | 'ask' = 'park'): Promise<{ crawl: CrawlState; asked: number }> {
  mode = next;
  formVisits = 0;
  lines.push(`--- ${next}`);
  const root = workspaceFolder();
  let session: Session | undefined;
  let asked = 0;
  try {
    const workspace = loadWorkspace(root);
    const seed = loadSeed(workspace.paths.seedFile);
    const rules = loadDataRules(workspace.paths.dataRulesFile);
    const choice = await launchBrowser(workspace.config, true);
    session = new Session(workspace.config, choice);
    const files = crawlFiles(workspace.paths.state);
    const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(files.folder, 'runner'), log: () => undefined });
    const crawl = emptyCrawl(null);
    const helper: PersonHelper | null =
      whenStuck === 'ask'
        ? {
            ask: async () => {
              asked += 1;
              return null;
            },
          }
        : null;
    await crawlApp({ workspace, seed, rules, session, runner, files, crawl, budgetMs: 3 * 60_000, maxJourneys: null, whenStuck, helper, log: (line) => lines.push(line), stopRequested: () => false });
    return { crawl, asked };
  } finally {
    await session?.close();
    rmSync(root, { recursive: true, force: true });
  }
}

const formActions = (crawl: CrawlState) => Object.values(crawl.screens).flatMap((screen) => Object.values(screen.actions).filter((action) => action.form).map((action) => ({ screen, action })));

// 1. B-42: a parked form is left by clicking home, not by a fresh login.
try {
  const { crawl } = await crawlIn('park');
  const parked = crawl.stuck.length;
  checks.push(['B-42 park: three forms are parked', parked === 3, `${parked} parked; ${crawl.counters.travels} travels`]);
  checks.push(['B-42 park: goes home by clicking, not a fresh login', parked >= 2 && crawl.counters.freshLogins < parked, `${crawl.counters.freshLogins} fresh logins for ${parked} parked forms (the first login of the run counts)`]);
  checks.push(['B-42 park: the crawl reaches every form after a park', formActions(crawl).length === 3, `${formActions(crawl).length} form actions found`]);
} catch (error) {
  checks.push(['B-42 park: the check ran', false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
}

// 2. B-42: a main button that stays disabled with no field flagged sends the tool's own values down the ladder.
try {
  const { crawl } = await crawlIn('ladder');
  const form = formActions(crawl).find(({ screen }) => screen.route === '/code');
  const routes = new Set(Object.values(crawl.states).map((state) => crawl.screens[state.screen]?.route ?? ''));
  const value = form?.action.form?.steps?.find((step) => step.label === 'Reference')?.details?.['with'] ?? '(none)';
  checks.push(['B-42 ladder: the form is passed although the first value is not accepted', form?.action.status === 'done' && routes.has('/done') && crawl.stuck.length === 0, `status ${form?.action.status ?? 'none'}${form?.action.note ? `, ${form.action.note}` : ''}; ${crawl.stuck.length} parked; routes ${Array.from(routes).sort().join(' ')}`]);
  checks.push(['B-42 ladder: the accepted value is six digits', /^\d{6}$/.test(value), `Reference got ${value}`]);
} catch (error) {
  checks.push(['B-42 ladder: the check ran', false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
}

// 3. B-42: ask mode, a form that cannot be read again is parked with a line that says so.
try {
  const { crawl, asked } = await crawlIn('ask', 'ask');
  const said = lines.filter((line) => line.includes('the form could not be read again, so it is parked')).length;
  checks.push(['B-42 ask: the terminal says the form could not be read again, so it is parked', said >= 1, `${said} such lines, ${formVisits} visits of the form`]);
  checks.push(['B-42 ask: nobody is asked, and the form is parked', asked === 0 && crawl.stuck.length === 1, `${asked} questions; ${crawl.stuck.length} parked`]);
} catch (error) {
  checks.push(['B-42 ask: the check ran', false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
}

// 4. The real doctor.
async function doctorIn(next: Mode): Promise<{ report: Awaited<ReturnType<typeof runDoctor>>; text: string }> {
  mode = next;
  const root = workspaceFolder();
  try {
    const out: string[] = [];
    const report = await runDoctor(root, { headless: true, details: false }, (line) => out.push(line));
    lines.push(`--- ${next}`, ...out);
    return { report, text: out.join('\n') };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
try {
  const { report } = await doctorIn('doctor blank');
  const login = report.checks.find((check) => check.title === 'Login');
  const fix = login?.fix ?? '';
  checks.push(['B-34 doctor: a blank first page of the login flow is reported as a problem', login?.status === 'problem', `Login is ${login?.status ?? 'missing'}: ${(login?.lines ?? []).join(' | ')}`]);
  checks.push(['B-34 doctor: the hint says to check base url and login page in the config', fix.includes('"base url"') && fix.includes('"login page"') && fix.includes('autoexplore.config.yaml'), `Fix: ${fix}`]);
  checks.push(['B-34 doctor: the hint does not send the person to the secrets file', !fix.includes('secrets.local.yaml'), `Fix: ${fix}`]);
} catch (error) {
  checks.push(['B-34 doctor: the check ran', false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
}
try {
  const { report, text } = await doctorIn('doctor outside');
  const extra = report.checks.find((check) => check.title === 'Extra scripts');
  const line = (extra?.lines ?? []).find((entry) => entry.includes('Requests to other sites')) ?? '';
  const count = /: (\d+) so far\./.exec(line)?.[1];
  checks.push(['B-42 doctor: prints the count of stopped requests to other sites', count !== undefined && Number(count) > 0, line || 'no such line']);
  checks.push(['B-42 doctor: prints no address of another site', !/example\.invalid|tracker|analytics|pixel/.test(text), 'no host or path of the requests in the output']);
} catch (error) {
  checks.push(['B-42 doctor: the check ran', false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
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
console.log(ok ? 'CRAWL HABITS CHECK PASSED' : 'CRAWL HABITS CHECK FAILED');
process.exit(ok ? 0 : 1);
