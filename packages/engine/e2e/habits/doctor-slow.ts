// Regression checks for doctor with a slow app (DECISIONS B-62). Run with
//   cd packages/engine && xvfb-run -a npx tsx e2e/habits/doctor-slow.ts
// A tiny app on 127.0.0.1:3303 changes its login page by `mode`, one scenario after the other:
//  - slow login:    the heading shows at once, the form 4.5 s later (longer than "step", 3 s) for the
//                   first two loads by a browser (facts, then the first login try), at once after.
//                   Doctor must try the login once more, with the longer wait, and pass it.
//  - slow answer:   the first request is held for 9 s, longer than the old fixed 8 s. "The app
//                   answers" must wait ("first visit to an area" is 12 s here) and be ok.
//  - wrong password: the button asks /attempt and stays on the page with an error. Doctor must
//                   report a problem, offer no second try and make exactly one attempt.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runDoctor } from '../../src/runner/index.js';

const PORT = 3303;
const MARKER = 'Zebrafishmarker';
type Mode = 'slow login' | 'slow answer' | 'wrong password';
let mode: Mode = 'slow login';
let browserLoads = 0;
let requests = 0;
let attempts = 0;

const header = `<header><nav><a data-testid="nav-home" href="/home">Home</a></nav></header>`;
const form = (button: string): string => `<input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="${button}">Log in</button>`;

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/attempt') {
    attempts += 1;
    response.writeHead(401).end('no');
    return;
  }
  if (url.pathname === '/auth/') {
    requests += 1;
    const fromBrowser = String(request.headers['user-agent'] ?? '').includes('Mozilla');
    if (fromBrowser) browserLoads += 1;
    const send = (): void => {
      let body: string;
      if (mode === 'slow login') {
        const wait = browserLoads <= 2 ? 4500 : 0;
        body = `<main><h1>${MARKER} sign in</h1><div id="slot"></div></main><script>setTimeout(() => { document.getElementById('slot').innerHTML = ${JSON.stringify(form("location.href='/home'"))}; }, ${wait});</script>`;
      } else if (mode === 'wrong password') {
        body = `<main><h1>Sign in</h1>${form("fetch('/attempt').then(() => { document.getElementById('error').textContent = 'Wrong login.'; })")}<p id="error"></p></main>`;
      } else {
        body = `<main><h1>Sign in</h1>${form("location.href='/home'")}</main>`;
      }
      response.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html><head><title>Login</title></head><body>${body}</body></html>`);
    };
    if (mode === 'slow answer' && requests === 1) setTimeout(send, 9000);
    else send();
    return;
  }
  if (url.pathname === '/home') {
    response.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html><head><title>Home</title></head><body>${header}<main><h1>Home</h1><p>Welcome back.</p></main></body></html>`);
    return;
  }
  response.writeHead(404).end();
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));

function workspaceFolder(firstVisit: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'b62-doctor-slow-'));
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
  first visit to an area: ${firstVisit}
  settle quiet time: 200 ms
`,
  );
  writeFileSync(path.join(root, 'secrets.local.yaml'), 'login:\n  username: demo.user\n  password: Demo@1234\n');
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

async function doctorIn(next: Mode, firstVisit: string): Promise<{ report: Awaited<ReturnType<typeof runDoctor>>; text: string }> {
  mode = next;
  browserLoads = 0;
  requests = 0;
  attempts = 0;
  const root = workspaceFolder(firstVisit);
  try {
    const out: string[] = [];
    const report = await runDoctor(root, { headless: true, details: false }, (line) => out.push(line));
    lines.push(`--- ${next}`, ...out);
    return { report, text: out.join('\n') };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const titled = (report: Awaited<ReturnType<typeof runDoctor>>, title: string) => report.checks.find((check) => check.title === title);

try {
  const { report, text } = await doctorIn('slow login', '8 seconds');
  const login = titled(report, 'Login');
  const said = (login?.lines ?? []).join(' | ');
  checks.push(['B-62 doctor: a login form that appears later than "step" is ok', login?.status === 'ok', `Login is ${login?.status ?? 'missing'}: ${said}`]);
  checks.push(['B-62 doctor: the Login lines say it passed on the second try', said.includes('passed on the second try'), said]);
  checks.push(['B-62 doctor: the Login lines tell the person to raise "step" for runs', said.includes('raise "step"'), said]);
  checks.push(['B-62 doctor: the output holds no text that is only on the login page', !text.includes(MARKER), 'marker word absent']);
} catch (error) {
  checks.push(['B-62 doctor slow login: the check ran', false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
}

try {
  const { report } = await doctorIn('slow answer', '12 seconds');
  const answers = titled(report, 'The app answers');
  checks.push(['B-62 doctor: an app whose first answer takes 9 s (over the old 8 s limit) answers', answers?.status === 'ok', `The app answers is ${answers?.status ?? 'missing'}: ${(answers?.lines ?? []).join(' | ')}`]);
} catch (error) {
  checks.push(['B-62 doctor slow answer: the check ran', false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
}

try {
  const { report } = await doctorIn('wrong password', '4 seconds');
  const login = titled(report, 'Login');
  const said = (login?.lines ?? []).join(' | ');
  checks.push(['B-62 doctor: a login that fails after the password is a problem', login?.status === 'problem', `Login is ${login?.status ?? 'missing'}: ${said}`]);
  checks.push(['B-62 doctor: no second try is mentioned after the password', !/second try|failed twice/i.test(said), said]);
  checks.push(['B-62 doctor: the wrong password is sent exactly once', attempts === 1, `${attempts} attempts`]);
} catch (error) {
  checks.push(['B-62 doctor wrong password: the check ran', false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
}
server.close();

console.log('--- doctor log');
for (const line of lines) console.log(line);
console.log('--- checks');
let ok = true;
for (const [name, passed, detail] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
  if (!passed) ok = false;
}
console.log(ok ? 'DOCTOR SLOW CHECK PASSED' : 'DOCTOR SLOW CHECK FAILED');
process.exit(ok ? 0 : 1);
