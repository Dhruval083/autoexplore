// App habits seen at Checkpoint B (DECISIONS B-42), part 1. Run with "npm run e2e:habits".
//  1. Requests to other sites are stopped in the browser; the app's own requests go through.
//  2. A login flow whose last `on screen` fails because the app opened the page last visited
//     falls back to the go-home flow and counts as passed, and a second login in the same run
//     checks only briefly before it goes home. A wrong password still fails.
// A small local server plays the app on port 3299. Nothing leaves this machine.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LOGIN_FLOW, loadWorkspace } from '../../src/core/index.js';
import { JourneyRunner, launchBrowser, Session } from '../../src/runner/index.js';
import { LocalScreenshots } from '../../src/visual/index.js';

const PORT = 3299;
let localApiCalls = 0;
const nav = '<nav><a data-testid="nav-accounts" href="/accountsDashboard">Accounts</a></nav>';
const outside = `<img src="https://tracker.example.invalid/pixel.gif" alt=""><script>fetch('http://analytics.example.invalid/collect').catch(() => {}); fetch('/api/ok');</script>`;
const page = (title: string, body: string): string => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
const server = http.createServer((request, response) => {
  const url = request.url ?? '/';
  if (url.startsWith('/api/ok')) {
    localApiCalls += 1;
    response.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    return;
  }
  let html: string;
  if (url.startsWith('/auth')) {
    // A right password opens the page "last visited", as the bank app does; a wrong one stays here.
    html = page('Login', `<main><input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="location.href = document.getElementById('password').value === 'Demo@1234' ? '/lastPage' : '/auth/?wrong=1'">Log in</button></main>${outside}`);
  } else if (url.startsWith('/lastPage')) {
    html = page('Pay to cards', `${nav}<main><h1>Pay to cards</h1></main>${outside}`);
  } else if (url.startsWith('/accountsDashboard')) {
    html = page('Dashboard', `${nav}<main><h1>Dashboard</h1></main>${outside}`);
  } else {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html' }).end(html);
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));

const root = mkdtempSync(path.join(tmpdir(), 'b42-'));
mkdirSync(path.join(root, 'journeys', 'common'), { recursive: true });
const config = (block: 'yes' | 'no'): string => `app:
  base url: http://localhost:${PORT}
  login page: /auth/
  home page: /accountsDashboard
browser:
  use: chrome
  show window: no
  block other sites: ${block}
timeouts:
  step: 8 seconds
  first visit to an area: 8 seconds
  settle quiet time: 200 ms
`;
const secrets = (password: string): string => `login:\n  username: demo.user\n  password: ${password}\n`;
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
  - on screen: Dashboard
    route: /accountsDashboard
`);
writeFileSync(path.join(root, 'journeys', 'common', 'go-home.yaml'), `flow: Go to the home screen
steps:
  - click: Accounts
    target: testid=nav-accounts
  - on screen: Dashboard
    route: /accountsDashboard
`);

const results: Array<[string, boolean, string]> = [];
async function attempt(name: string, block: 'yes' | 'no', password: string, expectLogin: boolean): Promise<void> {
  writeFileSync(path.join(root, 'autoexplore.config.yaml'), config(block));
  writeFileSync(path.join(root, 'secrets.local.yaml'), secrets(password));
  const workspace = loadWorkspace(root);
  const choice = await launchBrowser(workspace.config, true);
  const session = new Session(workspace.config, choice);
  const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(root, 'report'), log: () => undefined });
  const before = localApiCalls;
  const login = await runner.tryFlows([LOGIN_FLOW], true);
  const where = session.hasPage ? new URL(session.current.page.url()).pathname : '(no page)';
  const blocked = session.blockedRequests;
  const apiCalls = localApiCalls - before;
  // A second login in the same run: the app is known to open another page, so the check is brief.
  let again = '';
  let againOk = true;
  if (expectLogin) {
    const started = Date.now();
    const second = await runner.tryFlows([LOGIN_FLOW], true);
    const took = Date.now() - started;
    const at = session.hasPage ? new URL(session.current.page.url()).pathname : '(no page)';
    againOk = second.ok && at === '/accountsDashboard' && took < 3500 + 3000;
    again = `; a second login ${second.ok ? 'passed' : 'failed'} on ${at} in ${(took / 1000).toFixed(1)} s`;
  }
  await session.close();
  const loginOk = login.ok === expectLogin && (!expectLogin || where === '/accountsDashboard');
  const blockOk = block === 'yes' ? blocked >= 4 && apiCalls >= 2 : blocked === 0;
  const detail = `login ${login.ok ? 'passed' : `failed (${login.failure.reason}: ${login.failure.message})`}, ends on ${where}, ${blocked} requests stopped, ${apiCalls} local API calls${again}`;
  results.push([name, loginOk && blockOk && againOk, detail]);
}

try {
  await attempt('app opens the last page, blocking on', 'yes', 'Demo@1234', true);
  await attempt('app opens the last page, blocking off', 'no', 'Demo@1234', true);
  await attempt('wrong password still fails', 'yes', 'Wrong@0000', false);
} finally {
  server.close();
  rmSync(root, { recursive: true, force: true });
}
let ok = true;
for (const [name, passed, detail] of results) {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
  if (!passed) ok = false;
}
console.log(ok ? 'B42 CHECK PASSED' : 'B42 CHECK FAILED');
process.exit(ok ? 0 : 1);
