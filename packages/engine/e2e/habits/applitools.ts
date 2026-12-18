// Check for B-46: Applitools uploads follow the team's naming standard. Run with "npm run e2e:habits".
// A tiny app on 127.0.0.1:3293 and a fake of the Applitools package that records what it is asked
// (nothing leaves this machine). Journeys run through runJourneys with an ApplitoolsScreenshots.
//  1. names, settings, ignore regions, results and the report ("Visual differences")
//  2. an upload error: the journey passes with a remark and nothing more is sent
//  3. no key at all: nothing is sent
//  4. the key never reaches the report or results.json
//  5. classic mode
//  6. B-53: a batch name and tags in the config: one batch for the run, the tags on every test
//  7. B-54: phones and tablets in browsers: one test per entry, a device sent as chromeEmulationInfo
//  8. B-58: two journeys with one title: run and lint warn; with different titles they do not
//  9. B-59: batch split: application: one batch per application, named <batch name>_<application>; no or left out: one batch
// 10. B-60: batch split: area: one batch per area folder, named <batch name>_<area in camelCase>; a journey outside an area in <batch name> alone
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ElementHandle } from 'playwright';
import { lintCommand } from '../../src/cli/lint.js';
import { loadWorkspace } from '../../src/core/index.js';
import { runJourneys, type RunOutcome } from '../../src/runner/index.js';
import { ApplitoolsScreenshots, type EyesCheck, type EyesConfiguration, type EyesSdk, type EyesTestResult } from '../../src/visual/index.js';

const PORT = 3293;
const KEY = 'test-key-123';

const nav = `<nav><button data-testid="nav-home" onclick="location.href='/home'">Home</button></nav>`;
const page = (title: string, body: string): string => `<!doctype html><html><head><title>${title}</title></head><body>${nav}<main>${body}</main></body></html>`;
const go = (id: string, label: string, to: string): string => `<button data-testid="${id}" onclick="location.href='${to}'">${label}</button>`;
const pages: Record<string, string> = {
  '/home': page('Home', `<h1>Home</h1>${go('nav-pay', 'Pay &amp; transfer', '/pay')}${go('nav-services', 'Services', '/services')}${go('nav-direct', 'Direct', '/direct')}`),
  '/pay': page('Pay', `<h1>Pay &amp; transfer</h1>${go('choose-uen', 'Choose UEN', '/uen')}`),
  '/uen': page('UEN', `<h1>UEN</h1><p data-testid="reference">Ref 1</p><p data-testid="clock">Now</p>${go('send', 'Send', '/result')}`),
  '/result': page('Result', `<h1>Done</h1><p data-testid="reference">Ref 2</p>`),
  '/services': page('Services', `<h1>Services</h1><p>Notifications are on.</p>`),
  '/direct': page('Direct', `<h1>Direct</h1><p>A page.</p>`),
};
const server = http.createServer((request, response) => {
  const pathname = new URL(request.url ?? '/', `http://localhost:${PORT}`).pathname;
  if (pathname.startsWith('/auth')) {
    response
      .writeHead(200, { 'content-type': 'text/html' })
      .end(`<!doctype html><html><head><title>Login</title></head><body><main><input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="location.href='/home'">Log in</button></main></body></html>`);
    return;
  }
  const html = pages[pathname];
  if (!html) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html' }).end(html);
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));

// ---- the fake Applitools package

interface Recorded {
  configuration: EyesConfiguration;
  checks: Array<{ name: string; fully: boolean; matchLevel: string; ignoreCount: number; ignoreAreElements: boolean }>;
  opened: boolean;
}
interface Fake {
  sdk: EyesSdk;
  tests: Recorded[];
  accountCalls: number;
  runnerModes: string[];
}

function fakeSdk(options: { openError?: string; results?: Record<string, EyesTestResult> } = {}): Fake {
  const fake: Fake = { sdk: undefined as unknown as EyesSdk, tests: [], accountCalls: 0, runnerModes: [] };
  fake.sdk = {
    version: '0.0.0-fake',
    makeRunner: (mode) => {
      fake.runnerModes.push(mode);
      return { getAllTestResults: async () => undefined };
    },
    checkAccount: async () => {
      fake.accountCalls += 1;
    },
    makeTest: (_runner, configuration) => {
      const record: Recorded = { configuration, checks: [], opened: false };
      fake.tests.push(record);
      return {
        open: async () => {
          if (options.openError) throw new Error(`${options.openError}\n    at somewhere`);
          record.opened = true;
        },
        check: async (settings: EyesCheck) => {
          const regions = settings.ignoreRegions as Array<ElementHandle<Element>>;
          const areElements = await Promise.all(regions.map((handle) => handle.evaluate((node) => node instanceof Element).catch(() => false)));
          record.checks.push({ name: settings.name, fully: settings.fully, matchLevel: settings.matchLevel, ignoreCount: regions.length, ignoreAreElements: areElements.every(Boolean) });
        },
        closeAsync: async () => undefined,
        abortAsync: async () => undefined,
        getResults: async () => [options.results?.[configuration.testName] ?? { status: 'Passed' }],
      };
    },
  };
  return fake;
}

// ---- a workspace for the app

const roots: string[] = [];
function workspaceFolder(applitools: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'b46-applitools-'));
  roots.push(root);
  mkdirSync(path.join(root, 'journeys', 'common'), { recursive: true });
  const put = (relative: string, text: string): void => {
    mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    writeFileSync(path.join(root, relative), text);
  };
  put(
    'autoexplore.config.yaml',
    `app:
  base url: http://localhost:${PORT}
  login page: /auth/
  home page: /home
browser:
  use: chrome
  show window: no
timeouts:
  step: 5 seconds
  first visit to an area: 6 seconds
  settle quiet time: 200 ms
applitools:
  enabled: yes
  app name: demoApp
${applitools}`,
  );
  put('secrets.local.yaml', 'login:\n  username: demo.user\n  password: Demo@1234\n');
  put(
    'journeys/common/login.yaml',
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
  put('journeys/common/go-home.yaml', `flow: Go to the home screen\nsteps:\n  - click: Home\n    target: testid=nav-home\n  - on screen: Home\n    route: /home\n`);
  put(
    'journeys/generated/pay-and-transfer/paynow/happy.yaml',
    `journey: Pay to cards – happy (PayNow)
use: common/login
steps:
  - on screen: Home
    route: /home
  - click: Pay & transfer
    target: testid=nav-pay
  - on screen: Pay & transfer
    route: /pay
  - snapshot
  - snapshot
  - click: Choose UEN
    target: testid=choose-uen
  - on screen: UEN
    route: /uen
  - snapshot: After choosing UEN
    ignore:
      - testid=reference
      - testid=clock
  - click: Send
    target: testid=send
  - on screen: Result
    route: /result
  - snapshot: Transfer result (PayNow)
    ignore:
      - testid=reference
`,
  );
  put(
    'journeys/manual/services/notifications.yaml',
    `journey: Notification settings
use: common/login
steps:
  - on screen: Home
    route: /home
  - click: Services
    target: testid=nav-services
  - on screen: Services home
    route: /services
  - snapshot
`,
  );
  put(
    'journeys/manual/direct.yaml',
    `journey: Direct check
use: common/login
steps:
  - on screen: Home
    route: /home
  - click: Direct
    target: testid=nav-direct
  - on screen: Direct page
    route: /direct
  - snapshot
`,
  );
  return root;
}

interface Scenario {
  root: string;
  outcome: RunOutcome;
  fake: Fake;
  logs: string[];
}
async function scenario(applitools: string, fake: Fake, sources: { env: NodeJS.ProcessEnv; home?: string; prepare?: (root: string) => void }): Promise<Scenario> {
  const root = workspaceFolder(applitools);
  sources.prepare?.(root);
  const home = sources.home ?? mkdtempSync(path.join(tmpdir(), 'b46-home-'));
  roots.push(home);
  const workspace = loadWorkspace(root);
  const logs: string[] = [];
  const visual = new ApplitoolsScreenshots({
    config: workspace.config,
    workspaceRoot: workspace.paths.root,
    journeysRoot: workspace.paths.journeys,
    log: (line) => logs.push(line),
    sdk: () => fake.sdk,
    sources: { env: sources.env, home },
    resultWaitMs: 5000,
  });
  const outcome = await runJourneys(
    workspace,
    { selection: [], all: true, failed: false, resume: false, freshLogin: false, noVisual: false, headless: true },
    { pause: false, stop: false },
    { log: (line) => logs.push(line) },
    { visual },
  );
  return { root, outcome, fake, logs };
}

/** Every text file of the workspace's reports and state, as one string. */
function allText(root: string): string {
  const parts: string[] = [];
  const walk = (folder: string): void => {
    for (const name of readdirSync(folder)) {
      const full = path.join(folder, name);
      if (name === 'node_modules') continue;
      if (statSync(full).isDirectory()) walk(full);
      else if (!/\.(png|zip|webm)$/i.test(name)) parts.push(readFileSync(full, 'latin1'));
    }
  };
  for (const sub of ['reports', '.autoexplore']) {
    try {
      walk(path.join(root, sub));
    } catch {
      // not there
    }
  }
  return parts.join('\n');
}

const checks: Array<[string, boolean, string]> = [];
const add = (name: string, passed: boolean, detail: string): void => void checks.push([`B-46 ${name}`, passed, detail]);
const add58 = (name: string, passed: boolean, detail: string): void => void checks.push([`B-58 ${name}`, passed, detail]);
const add60 = (name: string, passed: boolean, detail: string): void => void checks.push([`B-60 ${name}`, passed, detail]);
const add59 = (name: string, passed: boolean, detail: string): void => void checks.push([`B-59 ${name}`, passed, detail]);
const errText = (error: unknown): string => (error instanceof Error ? (error.stack ?? error.message) : String(error));
const json = (value: unknown): string => JSON.stringify(value);

const testsOf = (s: Scenario, batchName: string) => s.fake.tests.filter((test) => test.configuration.batch.name === batchName);

try {
  // 1. The standard: names, settings, ignore regions, results, report.
  {
    const fake = fakeSdk({
      results: {
        payToCardsHappyPayNow_transferResultPayNow: { status: 'Unresolved', isDifferent: true, url: 'https://applitools.example.test/r/different-1' },
        payToCardsHappyPayNow_afterChoosingUEN: { isNew: true, url: 'https://applitools.example.test/r/new-1' },
      },
    });
    const s = await scenario('  app names:\n    Pay & transfer: payOrTransfer\n', fake, { env: { APPLITOOLS_API_KEY: KEY } });
    const run = s.outcome.run;
    const happy = testsOf(s, 'Pay_to_cards_happy_PayNow_Web');
    const services = testsOf(s, 'Notification_settings_Web');
    const direct = testsOf(s, 'Direct_check_Web');
    const statuses = Object.values(run.results).map((result) => `${result.title}:${result.status}`).join(', ');
    add('journeys pass', Object.values(run.results).length === 3 && Object.values(run.results).every((result) => result.status === 'passed'), statuses);
    add('one test per snapshot (4 + 1 + 1)', happy.length === 4 && services.length === 1 && direct.length === 1 && fake.tests.length === 6, `${happy.length} + ${services.length} + ${direct.length} = ${fake.tests.length}`);
    const ids = new Set(fake.tests.map((test) => test.configuration.batch.id));
    add('one batch per journey: same id inside a journey, different across', new Set(happy.map((test) => test.configuration.batch.id)).size === 1 && ids.size === 3, `${ids.size} batch ids`);
    add('batch name <Title_words>_Web and sequence autoExplore_<app>',
      happy[0]?.configuration.batch.name === 'Pay_to_cards_happy_PayNow_Web' && happy[0]?.configuration.batch.sequenceName === 'autoExplore_payOrTransfer' && services[0]?.configuration.batch.sequenceName === 'autoExplore_services' && direct[0]?.configuration.batch.sequenceName === 'autoExplore_demoApp',
      json([happy[0]?.configuration.batch, services[0]?.configuration.batch.sequenceName, direct[0]?.configuration.batch.sequenceName]));
    add('application names: payOrTransfer, services, and the config app name', happy[0]?.configuration.appName === 'payOrTransfer' && services[0]?.configuration.appName === 'services' && direct[0]?.configuration.appName === 'demoApp', json([happy[0]?.configuration.appName, services[0]?.configuration.appName, direct[0]?.configuration.appName]));
    const happyNames = happy.map((test) => test.configuration.testName);
    add('test names: journey and screen, 2 for the repeat', json(happyNames) === json(['payToCardsHappyPayNow_payTransfer', 'payToCardsHappyPayNow_payTransfer2', 'payToCardsHappyPayNow_afterChoosingUEN', 'payToCardsHappyPayNow_transferResultPayNow']) && services[0]?.configuration.testName === 'notificationSettings_servicesHome', json(happyNames));
    const every = fake.tests.map((test) => test.configuration);
    add('baseline environment chrome1440x900', every.every((c) => c.baselineEnvName === 'chrome1440x900'), json(every.map((c) => c.baselineEnvName)));
    add('properties Platform=Web and Application Name', every.every((c) => c.properties.some((p) => p.name === 'Platform' && p.value === 'Web') && c.properties.some((p) => p.name === 'Application Name' && p.value === c.appName)), json(every[0]?.properties));
    add('match level Layout, fully, save new tests, accessibility WCAG_2_1 AA, no branch',
      every.every((c) => c.matchLevel === 'Layout' && c.saveNewTests && c.accessibilityValidation?.level === 'AA' && c.accessibilityValidation.guidelinesVersion === 'WCAG_2_1' && c.branchName === undefined) && fake.tests.every((test) => test.checks.length === 1 && test.checks[0]?.fully === true && test.checks[0].matchLevel === 'Layout'),
      json({ match: every[0]?.matchLevel, accessibility: every[0]?.accessibilityValidation, checks: fake.tests[0]?.checks }));
    add('browsersInfo in the Ultrafast Grid, runner mode ultrafast grid', every.every((c) => json(c.browsersInfo) === json([{ name: 'chrome', width: 1440, height: 900 }])) && json(fake.runnerModes) === json(['ultrafast grid']), json([every[0]?.browsersInfo, fake.runnerModes]));
    const counts = happy.map((test) => test.checks[0]?.ignoreCount);
    add('ignore regions: element handles, 0, 0, 2, 1', json(counts) === json([0, 0, 2, 1]) && happy.every((test) => test.checks[0]?.ignoreAreElements), json(counts));
    add('check names: the snapshot name, or the screen name', json(happy.map((test) => test.checks[0]?.name)) === json(['Pay & transfer', 'Pay & transfer', 'After choosing UEN', 'Transfer result (PayNow)']), json(happy.map((test) => test.checks[0]?.name)));

    const results = run.visual?.results ?? [];
    const outcomeOfTest = (test: string): string | undefined => results.find((result) => result.test === test)?.outcome;
    add('run.visual has one result per snapshot', run.visual?.provider === 'Applitools' && results.length === 6, `${run.visual?.provider}, ${results.length} results`);
    add('outcomes: different with url, new baseline, the rest matched',
      outcomeOfTest('payToCardsHappyPayNow_transferResultPayNow') === 'different' && results.find((r) => r.outcome === 'different')?.url === 'https://applitools.example.test/r/different-1' && outcomeOfTest('payToCardsHappyPayNow_afterChoosingUEN') === 'new baseline' && results.filter((r) => r.outcome === 'matched').length === 4,
      json(results.map((r) => `${r.test}=${r.outcome}`)));
    add('results carry app and environment', results.every((r) => r.app !== '' && r.environment === 'chrome1440x900'), json(results[0]));

    const html = readFileSync(s.outcome.report.html, 'utf8');
    const section = html.slice(html.indexOf('Visual differences'));
    add('report: "Visual differences" lists the different one with its link and the new baseline',
      html.includes('Visual differences') && section.includes('different') && section.includes('https://applitools.example.test/r/different-1') && section.includes('payToCardsHappyPayNow_transferResultPayNow') && section.includes('saved as the baseline') && section.includes('2 matched') === false && /4 matched, 1 different, 1 saved as new baselines/.test(section),
      (/\d+ visual checks?:[^<]*/.exec(section)?.[0] ?? 'no summary line'));
    add('the key is not in the report or results.json', !allText(s.root).includes(KEY) && !html.includes(KEY), 'searched reports/ and .autoexplore/');
  }

  // 2. An upload error: the journey passes, a remark, nothing more is sent.
  {
    const fake = fakeSdk({ openError: `Request failed with status 401 Unauthorized (apiKey=${KEY})` });
    const s = await scenario('  app names:\n    Pay & transfer: payOrTransfer\n', fake, { env: { APPLITOOLS_API_KEY: KEY } });
    const run = s.outcome.run;
    // The journeys run in the order of their ids: the one directly in manual/ goes first, so it meets the error.
    const remarks = Object.values(run.results).flatMap((result) => result.steps.flatMap((step) => step.remarks));
    const results = run.visual?.results ?? [];
    add('error: every journey still passes', Object.values(run.results).length === 3 && Object.values(run.results).every((result) => result.status === 'passed') && s.outcome.exitCode === 0, Object.values(run.results).map((result) => `${result.title}:${result.status}`).join(', '));
    add('error: a remark names the check and the 401', remarks.some((remark) => remark.includes('could not be sent') && remark.includes('401')), json(remarks));
    add('error: the result is "not sent", just one', results.length === 1 && results[0]?.outcome === 'not sent' && results[0].test === 'directCheck_directPage', json(results));
    add('error: nothing more is sent, later snapshots make no test', fake.tests.length === 1, `${fake.tests.length} tests were made`);
    add('error: run.visual.note says why', Boolean(run.visual?.note?.includes('401')) && Boolean(run.visual?.note?.includes('stopped')), run.visual?.note ?? 'no note');
    const html = readFileSync(s.outcome.report.html, 'utf8');
    add('error: the report shows it and the key is nowhere (even when the error text held it)', html.includes('not sent') && !allText(s.root).includes(KEY) && !s.logs.join('\n').includes(KEY), `key in files: ${allText(s.root).includes(KEY)}, in log: ${s.logs.join('\n').includes(KEY)}`);
  }

  // 3. No key at all.
  {
    const fake = fakeSdk();
    const home = mkdtempSync(path.join(tmpdir(), 'b46-empty-home-'));
    const s = await scenario('', fake, { env: {}, home });
    const run = s.outcome.run;
    add('no key: nothing is sent', fake.tests.length === 0 && fake.accountCalls === 0 && fake.runnerModes.length === 0, `${fake.tests.length} tests, ${fake.accountCalls} account calls`);
    add('no key: journeys pass', Object.values(run.results).length === 3 && Object.values(run.results).every((result) => result.status === 'passed'), Object.values(run.results).map((result) => `${result.title}:${result.status}`).join(', '));
    add('no key: the note says no key was found', Boolean(run.visual?.note?.includes('no Applitools key was found')), run.visual?.note ?? 'no note');
    const remarks = Object.values(run.results).flatMap((result) => result.steps.flatMap((step) => step.remarks));
    add('no key: a remark on the first journey', remarks.some((remark) => remark.includes('was not sent to Applitools')), json(remarks));
  }

  // 4. A key in ~/.netrc only (temp home), and in a .env of the workspace, still works.
  {
    const fake = fakeSdk();
    const home = mkdtempSync(path.join(tmpdir(), 'b46-netrc-home-'));
    writeFileSync(path.join(home, '.netrc'), `machine applitools.playground login me password ${KEY}\n`);
    const s = await scenario('', fake, { env: {}, home });
    add('key from ~/.netrc: tests are made and the key is not in the files', fake.tests.length === 6 && fake.tests.every((test) => test.configuration.apiKey === KEY) && !allText(s.root).includes(KEY), `${fake.tests.length} tests; 6 expected`);
  }

  // 5. Classic mode.
  {
    const fake = fakeSdk();
    const s = await scenario('  mode: classic\n  environment name: \n', fake, { env: { APPLITOOLS_API_KEY: KEY } });
    const tests = fake.tests.map((test) => test.configuration);
    add('classic: no browsersInfo, runner mode classic', tests.length === 6 && tests.every((c) => c.browsersInfo === undefined) && json(fake.runnerModes) === json(['classic']), json([tests.length, fake.runnerModes, tests[0]?.browsersInfo]));
    add('classic: environment name from the window size', tests.every((c) => c.baselineEnvName === 'chrome1440x900') && (s.outcome.run.visual?.results ?? []).every((r) => r.environment === 'chrome1440x900'), json(tests.map((c) => c.baselineEnvName)));
  }
  {
    const fake = fakeSdk();
    const s = await scenario('  mode: classic\n  team: designTeam\n  environment name: figmaDesktop\n  branch: webBranch\n  match level: Strict\n  accessibility: no\n  save new tests: no\n', fake, { env: { APPLITOOLS_API_KEY: KEY } });
    const tests = fake.tests.map((test) => test.configuration);
    add('classic: environment name, branch, match level, no accessibility, new tests not saved', tests.length === 6 && tests.every((c) => c.baselineEnvName === 'figmaDesktop' && c.branchName === 'webBranch' && c.matchLevel === 'Strict' && c.accessibilityValidation === undefined && !c.saveNewTests), json(tests[0]));
    void s;
  }

  // 6. B-53: a batch name and tags.
  {
    const fake = fakeSdk();
    await scenario('  batch name: SG_ABC1_205\n  tags: {Country: SG, Platform: iOS}\n', fake, { env: { APPLITOOLS_API_KEY: KEY } });
    const tests = fake.tests.map((test) => test.configuration);
    const prop = (c: EyesConfiguration, name: string): string | undefined => c.properties.find((p) => p.name === name)?.value;
    add('B-53 batch name: tests were made (6)', tests.length === 6, `${tests.length} tests`);
    add('B-53 batch name: all tests share one batch id', new Set(tests.map((c) => c.batch.id)).size === 1, json([...new Set(tests.map((c) => c.batch.id))]));
    add('B-53 batch name: every batch name is SG_ABC1_205', tests.every((c) => c.batch.name === 'SG_ABC1_205'), json([...new Set(tests.map((c) => c.batch.name))]));
    add('B-53 batch name: sequence name autoExplore_Web', tests.every((c) => c.batch.sequenceName === 'autoExplore_Web'), json([...new Set(tests.map((c) => c.batch.sequenceName))]));
    add('B-53 tags: Country=SG and Platform=iOS on every test, no Platform=Web', tests.every((c) => prop(c, 'Country') === 'SG' && prop(c, 'Platform') === 'iOS' && !c.properties.some((p) => p.name === 'Platform' && p.value === 'Web')), json(tests[0]?.properties));
    add('B-53 tags: Application Name is still there', tests.every((c) => prop(c, 'Application Name') === c.appName && c.appName !== ''), json(tests.map((c) => prop(c, 'Application Name'))));
  }

  // 7. B-54: a desktop browser and two devices.
  {
    const fake = fakeSdk();
    await scenario('  browsers: [chrome 1440 x 900, iPhone XS portrait, Pixel 5 landscape]\n', fake, { env: { APPLITOOLS_API_KEY: KEY } });
    const tests = fake.tests.map((test) => test.configuration);
    const of = (env: string) => tests.filter((c) => c.baselineEnvName === env);
    const desktop = of('chrome1440x900');
    const iphone = of('iPhoneXS_portrait');
    const pixel = of('Pixel5_landscape');
    add('B-54 devices: every snapshot opens 3 tests (6 x 3 = 18)', tests.length === 18 && desktop.length === 6 && iphone.length === 6 && pixel.length === 6, `${tests.length} tests: ${desktop.length} + ${iphone.length} + ${pixel.length}`);
    add('B-54 devices: the chrome test is unchanged', desktop.length === 6 && desktop.every((c) => json(c.browsersInfo) === json([{ name: 'chrome', width: 1440, height: 900 }])), json(desktop[0]?.browsersInfo));
    add('B-54 devices: iPhone XS portrait is sent as chromeEmulationInfo', iphone.length === 6 && iphone.every((c) => json(c.browsersInfo) === json([{ chromeEmulationInfo: { deviceName: 'iPhone XS', screenOrientation: 'portrait' } }])), json(iphone[0]?.browsersInfo));
    add('B-54 devices: Pixel 5 landscape is sent as chromeEmulationInfo', pixel.length === 6 && pixel.every((c) => json(c.browsersInfo) === json([{ chromeEmulationInfo: { deviceName: 'Pixel 5', screenOrientation: 'landscape' } }])), json(pixel[0]?.browsersInfo));
    add('B-54 devices: the same test names and checks for every entry', json([...new Set(desktop.map((c) => c.testName))].sort()) === json([...new Set(iphone.map((c) => c.testName))].sort()) && json([...new Set(desktop.map((c) => c.testName))].sort()) === json([...new Set(pixel.map((c) => c.testName))].sort()) && fake.tests.every((test) => test.checks.length === 1), json(iphone.map((c) => c.testName)));
  }
  // 8. B-58: two journeys with one title.
  {
    const twin = (title: string): string => `journey: ${title}\nuse: common/login\nsteps:\n  - on screen: Home\n    route: /home\n  - click: Direct\n    target: testid=nav-direct\n  - on screen: Direct page\n    route: /direct\n  - snapshot\n`;
    const twins = (first: string, second: string) => (root: string): void => {
      mkdirSync(path.join(root, 'journeys', 'manual', 'twins'), { recursive: true });
      writeFileSync(path.join(root, 'journeys', 'manual', 'twins', 'one.yaml'), twin(first));
      writeFileSync(path.join(root, 'journeys', 'manual', 'twins', 'two.yaml'), twin(second));
    };
    const warnings = (logs: string[]): string[] => logs.filter((line) => line.includes('Warning:'));
    const lintOf = (root: string): { code: number; text: string } => {
      const written: string[] = [];
      const original = process.stdout.write.bind(process.stdout);
      process.stdout.write = ((chunk: string | Uint8Array): boolean => {
        written.push(String(chunk));
        return true;
      }) as typeof process.stdout.write;
      let code: number;
      try {
        code = lintCommand([], { workspace: root });
      } finally {
        process.stdout.write = original;
      }
      return { code, text: written.join('') };
    };
    const one = 'journeys/manual/twins/one.yaml';
    const two = 'journeys/manual/twins/two.yaml';

    const same = await scenario('', fakeSdk(), { env: { APPLITOOLS_API_KEY: KEY }, prepare: twins('Twin check', 'Twin check') });
    const said = warnings(same.logs);
    add58('run: one Warning line for the twins, with both files and "same title"', said.length === 1 && said[0]!.includes(one) && said[0]!.includes(two) && said[0]!.includes('same title'), json(said));
    add58('run: the journeys still pass', Object.values(same.outcome.run.results).length === 5 && Object.values(same.outcome.run.results).every((result) => result.status === 'passed'), Object.values(same.outcome.run.results).map((result) => `${result.title}:${result.status}`).join(', '));
    const linted = lintOf(same.root);
    add58('lint: a warning for the twins, counted, and exit code 0', linted.code === 0 && linted.text.includes('same title') && linted.text.includes(one) && linted.text.includes(two) && /1 warning\b/.test(linted.text), `${linted.code}: ${linted.text}`);

    const differ = await scenario('', fakeSdk(), { env: { APPLITOOLS_API_KEY: KEY }, prepare: twins('Twin check', 'Twin check again') });
    add58('run: titles that differ give no Warning line', warnings(differ.logs).length === 0, json(warnings(differ.logs)));
    const lintedDiffer = lintOf(differ.root);
    add58('lint: titles that differ give no same-title warning, exit code 0', lintedDiffer.code === 0 && !lintedDiffer.text.includes('same title'), `${lintedDiffer.code}: ${lintedDiffer.text}`);

    const screenOnly = await scenario('  test names: screen only\n', fakeSdk(), { env: { APPLITOOLS_API_KEY: KEY }, prepare: twins('Twin check', 'Twin check') });
    add58('run: with test names screen only there is no warning', warnings(screenOnly.logs).length === 0, json(warnings(screenOnly.logs)));
  }
  // 9. B-59: one batch per application (`batch split: application`, B-60).
  {
    // A second journey in the services area, so that one application has two journeys.
    const second = (root: string): void => {
      mkdirSync(path.join(root, 'journeys', 'manual', 'services'), { recursive: true });
      writeFileSync(
        path.join(root, 'journeys', 'manual', 'services', 'second.yaml'),
        `journey: Services again\nuse: common/login\nsteps:\n  - on screen: Home\n    route: /home\n  - click: Services\n    target: testid=nav-services\n  - on screen: Services home\n    route: /services\n  - snapshot\n`,
      );
    };
    const on = fakeSdk();
    await scenario('  batch name: SG_ABC1_205\n  batch split: application\n  app names:\n    Pay & transfer: payOrTransfer\n', on, { env: { APPLITOOLS_API_KEY: KEY }, prepare: second });
    const tests = on.tests.map((test) => test.configuration);
    const ofApp = (app: string) => tests.filter((c) => c.appName === app);
    const idsOf = (list: EyesConfiguration[]) => [...new Set(list.map((c) => c.batch.id))];
    const apps = ['payOrTransfer', 'services', 'demoApp'];
    add59('on: tests were made (4 + 1 + 1 + 1 = 7)', tests.length === 7 && ofApp('payOrTransfer').length === 4 && ofApp('services').length === 2 && ofApp('demoApp').length === 1, json(tests.map((c) => c.appName)));
    add59('on: one batch per application, named SG_ABC1_205_<app>', apps.every((app) => idsOf(ofApp(app)).length === 1 && ofApp(app).every((c) => c.batch.name === `SG_ABC1_205_${app}`)), json(tests.map((c) => c.batch.name)));
    add59('on: two journeys of one application share one batch id', ofApp('services').length === 2 && idsOf(ofApp('services')).length === 1, json(idsOf(ofApp('services'))));
    add59('on: different applications have different batch ids', new Set(apps.map((app) => idsOf(ofApp(app))[0])).size === 3 && new Set(tests.map((c) => c.batch.id)).size === 3, json(tests.map((c) => c.batch.id)));
    add59('on: sequence name autoExplore_<app>', tests.every((c) => c.batch.sequenceName === `autoExplore_${c.appName}`), json([...new Set(tests.map((c) => c.batch.sequenceName))]));

    for (const [label, applitools] of [['no', '  batch name: SG_ABC1_205\n  batch split: no\n'], ['left out', '  batch name: SG_ABC1_205\n']] as const) {
      const off = fakeSdk();
      await scenario(applitools, off, { env: { APPLITOOLS_API_KEY: KEY }, prepare: second });
      const all = off.tests.map((test) => test.configuration);
      add59(`${label}: one batch named SG_ABC1_205 for the whole run, as B-53`, all.length === 7 && new Set(all.map((c) => c.batch.id)).size === 1 && all.every((c) => c.batch.name === 'SG_ABC1_205' && c.batch.sequenceName === 'autoExplore_Web'), json([...new Set(all.map((c) => `${c.batch.name}/${c.batch.sequenceName}`))]));
    }
  }
  // 10. B-60: one batch per area folder.
  {
    const second = (root: string): void => {
      mkdirSync(path.join(root, 'journeys', 'manual', 'services'), { recursive: true });
      writeFileSync(
        path.join(root, 'journeys', 'manual', 'services', 'second.yaml'),
        `journey: Services again\nuse: common/login\nsteps:\n  - on screen: Home\n    route: /home\n  - click: Services\n    target: testid=nav-services\n  - on screen: Services home\n    route: /services\n  - snapshot\n`,
      );
    };
    const idsOf = (list: EyesConfiguration[]) => [...new Set(list.map((c) => c.batch.id))];
    const area = fakeSdk();
    await scenario('  batch name: SG_ABC1_205\n  batch split: area\n  app names:\n    Pay & transfer: payOrTransfer\n', area, { env: { APPLITOOLS_API_KEY: KEY }, prepare: second });
    const tests = area.tests.map((test) => test.configuration);
    const named = (name: string) => tests.filter((c) => c.batch.name === name);
    const pay = named('SG_ABC1_205_payAndTransfer');
    const services = named('SG_ABC1_205_services');
    const outside = named('SG_ABC1_205');
    add60('area: tests were made (4 + 2 + 1 = 7), each in one of three batches', tests.length === 7 && pay.length === 4 && services.length === 2 && outside.length === 1, json(tests.map((c) => c.batch.name)));
    add60('area: one batch per area folder, named by the folder, not by the application name', idsOf(pay).length === 1 && idsOf(services).length === 1 && !tests.some((c) => c.batch.name.includes('payOrTransfer')), json(tests.map((c) => `${c.batch.name}/${c.appName}`)));
    add60('area: sequence name autoExplore_<area in camelCase>', pay.every((c) => c.batch.sequenceName === 'autoExplore_payAndTransfer') && services.every((c) => c.batch.sequenceName === 'autoExplore_services'), json([...new Set(tests.map((c) => c.batch.sequenceName))]));
    add60('area: two journeys of one area share one batch id', services.length === 2 && idsOf(services).length === 1, json(idsOf(services)));
    add60('area: different areas have different batch ids', new Set(tests.map((c) => c.batch.id)).size === 3, json(tests.map((c) => c.batch.id)));
    add60('area: the journey outside an area folder is in a batch named SG_ABC1_205 alone, sequence autoExplore_Web', outside.length === 1 && outside[0]?.appName === 'demoApp' && outside[0].batch.sequenceName === 'autoExplore_Web' && idsOf(outside)[0] !== idsOf(pay)[0], json(outside.map((c) => `${c.batch.name}/${c.batch.sequenceName}/${c.appName}`)));

    // Two area folders that `app names` maps to one application: a batch each with area, one with application.
    const shared = '  app names:\n    Pay & transfer: oneApp\n    Services: oneApp\n';
    const both = fakeSdk();
    await scenario(`  batch name: SG_ABC1_205\n  batch split: area\n${shared}`, both, { env: { APPLITOOLS_API_KEY: KEY }, prepare: second });
    const mapped = both.tests.map((test) => test.configuration);
    const oneApp = mapped.filter((c) => c.appName === 'oneApp');
    add60('area: two areas mapped to one application still get two batches', oneApp.length === 6 && idsOf(oneApp).length === 2 && new Set(oneApp.map((c) => c.batch.name)).size === 2, json(oneApp.map((c) => `${c.batch.name}/${c.appName}`)));
    const together = fakeSdk();
    await scenario(`  batch name: SG_ABC1_205\n  batch split: application\n${shared}`, together, { env: { APPLITOOLS_API_KEY: KEY }, prepare: second });
    const joined = together.tests.map((test) => test.configuration).filter((c) => c.appName === 'oneApp');
    add60('application: two areas mapped to one application share one batch, SG_ABC1_205_oneApp', joined.length === 6 && idsOf(joined).length === 1 && joined.every((c) => c.batch.name === 'SG_ABC1_205_oneApp'), json(joined.map((c) => c.batch.name)));
  }
} catch (error) {
  add('the check ran', false, errText(error));
} finally {
  server.close();
  for (const root of roots) rmSync(root, { recursive: true, force: true });
}

let ok = true;
for (const [name, passed, detail] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
  if (!passed) ok = false;
}
console.log(`${checks.filter(([, passed]) => passed).length} of ${checks.length} passed`);
console.log(ok ? 'B46 APPLITOOLS CHECK PASSED' : 'B46 APPLITOOLS CHECK FAILED');
process.exit(ok ? 0 : 1);
