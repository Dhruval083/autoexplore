import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { parseConfig } from '../src/core/config/config.js';
import { createWorkspace, ENV_EXAMPLE_FILE } from '../src/core/config/init.js';
import { loadSeed } from '../src/core/config/seed.js';
import { isPlaceholder } from '../src/core/config/values.js';
import { loadWorkspace, workspacePaths } from '../src/core/config/workspace.js';
import { formatProblem, SetupError } from '../src/core/problems.js';
import { collectJourneys, listYamlFiles } from '../src/core/yaml/files.js';
import { lintFile } from '../src/core/yaml/lint.js';
import { readYaml } from '../src/core/yaml/read.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const sampleWorkspace = path.join(repo, 'workspaces', 'mock-bank');

function config(text: string) {
  return parseConfig(readYaml(text, 'autoexplore.config.yaml'));
}

const MINIMAL = `app:
  base url: http://localhost:3000/
  login page: /auth/
  home page: /accounts
`;

const temp: string[] = [];
function tempFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-config-'));
  temp.push(folder);
  return folder;
}
afterEach(() => {
  for (const folder of temp.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe('the settings file', () => {
  it('fills in every setting that is left out', () => {
    const { config: settings, problems } = config(MINIMAL);
    expect(problems).toEqual([]);
    expect(settings).toMatchObject({
      app: { baseUrl: 'http://localhost:3000', loginPage: '/auth/', homePage: '/accounts', backAndReloadLogOut: true },
      browser: { use: 'chromium', showWindow: true, windowSize: { width: 1440, height: 900 }, blockOtherSites: true, allowSites: [] },
      testIdAttributes: ['data-testid'],
      timeouts: { step: 15_000, firstVisit: 60_000, settleQuiet: 300 },
      run: { oneAtATime: true, reuseLogin: true, traceOnFailure: true },
      applitools: { enabled: false, mode: 'ultrafast grid' },
    });
  });

  it('reads settings written the way people write them', () => {
    const { config: settings, problems } = config(`${MINIMAL}  back and reload log out: no
browser:
  use: chrome
  show window: no
  window size: 1280 x 800
  block other sites: no
  allow sites: [CDN.example.com, "*.example.org"]
test id attributes: [data-testid, data-uds-testid]
timeouts:
  step: 10 seconds
  settle quiet time: 250 ms
busy indicators:
  - testid=page-loader
run:
  save a trace on failure: no
`);
    expect(problems).toEqual([]);
    expect(settings?.app.backAndReloadLogOut).toBe(false);
    expect(settings?.browser).toEqual({ use: 'chrome', showWindow: false, windowSize: { width: 1280, height: 800 }, blockOtherSites: false, allowSites: ['cdn.example.com', '*.example.org'] });
    expect(settings?.testIdAttributes).toEqual(['data-testid', 'data-uds-testid']);
    expect(settings?.timeouts).toEqual({ step: 10_000, firstVisit: 60_000, settleQuiet: 250 });
    expect(settings?.busyIndicators.map((target) => target.raw)).toEqual(['testid=page-loader']);
    expect(settings?.run.traceOnFailure).toBe(false);
  });

  it('points at the line of each mistake', () => {
    const { config: settings, problems } = config(`app:
  base url: localhost:3000
  login page: /auth/
  home page: /accounts
browser:
  show windw: yes
timeouts:
  step: soon
busy indicators:
  - buton[1]
`);
    expect(settings).toBeUndefined();
    const found = problems.map((problem) => formatProblem(problem, 'config'));
    expect(found).toContain('config, line 2: setting "app > base url": "localhost:3000" is not an address. It must start with http:// or https://.');
    expect(found).toContain('config, line 6: unknown setting "show windw". Did you mean "show window"?');
    expect(found).toContain('config, line 8: setting "timeouts > step": "soon" is not a time. Write it like "15 seconds" or "300 ms".');
    expect(found.some((line) => line.startsWith('config, line 10: setting "busy indicators": target "buton[1]": unknown word "buton".'))).toBe(true);
  });

  it('says which setting is missing', () => {
    const { problems } = config('app:\n  base url: http://localhost:3000\n  home page: /accounts\n');
    expect(problems.map((problem) => formatProblem(problem, 'config'))).toEqual(['config, line 1: the setting "app > login page" is missing.']);
    expect(config('').problems[0]?.message).toContain('empty');
  });
});

describe('B-53 batch name and tags', () => {
  const applitools = (extra: string) => config(`${MINIMAL}applitools:\n${extra}`);
  it('B-53 default to an empty batch name and no tags', () => {
    expect(config(MINIMAL).config?.applitools).toMatchObject({ batchName: '', tags: {} });
    const sample = loadWorkspace(sampleWorkspace, {});
    expect(sample.config.applitools.batchName).toBe('');
    expect(sample.config.applitools.tags).toEqual({});
  });
  it('B-53 reads tags as a map or as a list of Key=Value', () => {
    const map = applitools("  batch name: SG_ABC1_205\n  tags:\n    Country: SG\n    Build: 205\n").config;
    expect(map?.applitools.batchName).toBe('SG_ABC1_205');
    expect(map?.applitools.tags).toEqual({ Country: 'SG', Build: '205' });
    const list = applitools('  tags: [Country=SG, Release=R1]\n').config;
    expect(list?.applitools.tags).toEqual({ Country: 'SG', Release: 'R1' });
  });
  it('B-53 tags with nothing after it is an empty map', () => {
    expect(applitools('  tags:\n').config?.applitools.tags).toEqual({});
  });
  it('B-53 reads tags written as one text split on semicolons', () => {
    expect(applitools('  tags: Country=SG; Release=R1\n').config?.applitools.tags).toEqual({ Country: 'SG', Release: 'R1' });
    const { config: settings, problems } = applitools('  tags: Country=SG; Release\n');
    expect(settings).toBeUndefined();
    const found = problems.map((problem) => formatProblem(problem, 'config'));
    expect(found.some((line) => line.startsWith('config, line 6: ') && line.includes(' is not a tag.'))).toBe(true);
  });
  it('B-53 refuses a tag that is not Key=Value, with its line', () => {
    for (const bad of ['[Country]', '[Country=]']) {
      const { config: settings, problems } = applitools(`  tags: ${bad}\n`);
      expect(settings).toBeUndefined();
      const found = problems.map((problem) => formatProblem(problem, 'config'));
      expect(found.some((line) => line.startsWith('config, line 6: ') && line.includes(' is not a tag. Write it like "Country: SG" under tags, or "Country=SG" in a list'))).toBe(true);
    }
  });
  it('B-53 the init template loads clean with an empty batch name and no tags', () => {
    const folder = tempFolder();
    createWorkspace(folder);
    const workspace = loadWorkspace(folder, {});
    expect(workspace.config.applitools.batchName).toBe('');
    expect(workspace.config.applitools.tags).toEqual({});
    expect(readFileSync(path.join(folder, 'autoexplore.config.yaml'), 'utf8')).toMatch(/batch name: ''[\s\S]*tags: \{\}/);
  });
  it('B-60 batch split reads no, area and application; the code default is no, the sample workspace and init write area', () => {
    const applitools = (extra: string) => config(`${MINIMAL}applitools:\n${extra}`);
    expect(config(MINIMAL).config?.applitools.batchSplit).toBe('no');
    expect(loadWorkspace(sampleWorkspace, {}).config.applitools.batchSplit).toBe('area');
    expect(loadWorkspace(sampleWorkspace, {}).config.applitools.batchName).toBe('');
    expect(applitools('  batch split: application\n').config?.applitools.batchSplit).toBe('application');
    expect(applitools('  batch split: area\n').config?.applitools.batchSplit).toBe('area');
    expect(applitools('  batch split: no\n').config?.applitools.batchSplit).toBe('no');
    const folder = tempFolder();
    createWorkspace(folder);
    expect(loadWorkspace(folder, {}).config.applitools.batchSplit).toBe('area');
    expect(readFileSync(path.join(folder, 'autoexplore.config.yaml'), 'utf8')).toMatch(/batch split: area/);
  });
  it('B-60 a wrong batch split value is a problem naming the setting', () => {
    const { config: settings, problems } = config(`${MINIMAL}applitools:\n  batch split: sometimes\n`);
    expect(settings).toBeUndefined();
    const found = problems.map((problem) => formatProblem(problem, 'config'));
    expect(found.some((line) => line.startsWith('config, line 6: ') && line.includes('batch split'))).toBe(true);
  });
  it('B-60 the old batch per application line is an error that says to write batch split: application', () => {
    const { config: settings, problems } = config(`${MINIMAL}applitools:\n  batch per application: yes\n`);
    expect(settings).toBeUndefined();
    const found = problems.map((problem) => formatProblem(problem, 'config'));
    expect(found.some((line) => line.startsWith('config, line 6: ') && line.includes('batch per application') && line.includes('batch split: application') && line.includes('batch split: area'))).toBe(true);
    expect(found.some((line) => line.includes('did you mean'))).toBe(false);
  });
});

describe('B-54 phones and tablets in browsers', () => {
  const applitools = (extra: string) => config(`${MINIMAL}applitools:\n${extra}`);
  const lines = (problems: Parameters<typeof formatProblem>[0][]) => problems.map((problem) => formatProblem(problem, 'config'));
  const expectedList = [
    { name: 'chrome', width: 1440, height: 900 },
    { name: 'chrome', width: 1280, height: 720 },
    { name: 'chrome', width: 768, height: 1024 },
    { name: 'firefox', width: 1440, height: 900 },
    { name: 'firefox', width: 1280, height: 720 },
    { name: 'firefox', width: 768, height: 1024 },
    { name: 'edge', width: 1440, height: 900 },
    { name: 'edge', width: 1280, height: 720 },
    { name: 'edge', width: 768, height: 1024 },
    { device: 'iPad', orientation: 'portrait' },
    { device: 'iPhone XS', orientation: 'portrait' },
    { device: 'Pixel 5', orientation: 'portrait' },
  ];

  it('B-54 reads devices in both orientations, in any case and spacing, portrait by default, mixed with desktop entries', () => {
    const { config: settings, problems } = applitools(
      '  browsers: [iPad portrait, iPad landscape, "iphone  xs LANDSCAPE", Pixel 5, "  GALAXY s20   Portrait ", chrome 1440 x 900, EDGE 768 x 1024]\n',
    );
    expect(problems).toEqual([]);
    expect(settings?.applitools.browsers).toEqual([
      { device: 'iPad', orientation: 'portrait' },
      { device: 'iPad', orientation: 'landscape' },
      { device: 'iPhone XS', orientation: 'landscape' },
      { device: 'Pixel 5', orientation: 'portrait' },
      { device: 'Galaxy S20', orientation: 'portrait' },
      { name: 'chrome', width: 1440, height: 900 },
      { name: 'edge', width: 768, height: 1024 },
    ]);
  });

  it('B-54 refuses a wrong device with its line, the new message and the closest name', () => {
    const { config: settings, problems } = applitools('  browsers:\n    - chrome 1440 x 900\n    - iPhone XS Maxx portrait\n');
    expect(settings).toBeUndefined();
    const found = lines(problems);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^config, line 8: setting "applitools > browsers": "iPhone XS Maxx portrait" is not a browser or a device\. Write a browser and size like "chrome 1440 x 900" \(/);
    expect(found[0]).toContain('or a phone or tablet like "iPhone XS portrait" or "iPad landscape".');
    expect(found[0]).toContain('Did you mean "iPhone XS Max"?');
    expect((found[0] ?? '').endsWith('Did you mean "iPhone XS Max"?')).toBe(true);
  });

  it('B-54 gives no did-you-mean for a word with no close match', () => {
    const { config: settings, problems } = applitools('  browsers: [zzzzqqqq landscape]\n');
    expect(settings).toBeUndefined();
    const found = lines(problems);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^config, line 6: setting "applitools > browsers": "zzzzqqqq landscape" is not a browser or a device\./);
    expect(found[0]).not.toContain('Did you mean');
    expect((found[0] ?? '').endsWith('or "iPad landscape".')).toBe(true);
    expect((found[0] ?? '').endsWith('..')).toBe(false);
  });

  it('B-54 an unknown browser word with a size keeps the old message', () => {
    const { config: settings, problems } = applitools('  browsers: [netscape 1440 x 900]\n');
    expect(settings).toBeUndefined();
    const found = lines(problems);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('config, line 6: setting "applitools > browsers": "netscape 1440 x 900" is not a browser and size.');
    expect(found[0]).not.toContain('not a browser or a device');
  });

  it('B-54 environment name works with one device, and is refused with a device plus a desktop entry', () => {
    const one = applitools('  environment name: figmaDesktop\n  browsers: [iPad portrait]\n');
    expect(one.problems).toEqual([]);
    expect(one.config?.applitools.environmentName).toBe('figmaDesktop');
    expect(one.config?.applitools.browsers).toEqual([{ device: 'iPad', orientation: 'portrait' }]);
    const two = applitools('  environment name: figmaDesktop\n  browsers: [iPad portrait, chrome 1440 x 900]\n');
    expect(two.config).toBeUndefined();
    expect(lines(two.problems).some((line) => line.includes('"applitools > environment name" works only with one browser'))).toBe(true);
  });

  it('B-54 left-out browsers is one chrome 1440 x 900 and left-out at once is 5', () => {
    const settings = config(MINIMAL).config?.applitools;
    expect(settings?.browsers).toEqual([{ name: 'chrome', width: 1440, height: 900 }]);
    expect(settings?.atOnce).toBe(5);
  });

  it('B-54 the init template loads clean with the owner\'s 12 browsers, at once 15 and no environment name', () => {
    const folder = tempFolder();
    createWorkspace(folder);
    const workspace = loadWorkspace(folder, {});
    expect(workspace.config.applitools.browsers).toEqual(expectedList);
    expect(workspace.config.applitools.atOnce).toBe(15);
    expect(workspace.config.applitools.environmentName).toBe('');
    expect(readFileSync(path.join(folder, 'autoexplore.config.yaml'), 'utf8')).toMatch(/environment name: ''/);
  });

  it('B-54 the starter login flow has the owner\'s steps, uses the secret username, and lints with one warning', () => {
    const folder = tempFolder();
    createWorkspace(folder);
    const workspace = loadWorkspace(folder, {});
    const file = path.join(folder, 'journeys', 'common', 'login.yaml');
    const linted = lintFile(file, workspace);
    const journey = linted.parsed.journey;
    expect(journey?.title).toBe('Login');
    const raw = (step: { targets: Array<{ target: { raw: string } }> }) => step.targets.map((target) => target.target.raw);
    const steps = (journey?.steps ?? []).map((step) => ({ command: step.command, name: step.name, targets: raw(step), details: step.details }));
    expect(steps).toEqual([
      { command: 'open', name: '/', targets: [], details: {} },
      { command: 'on screen', name: 'Login', targets: [], details: { route: '/auth' } },
      { command: 'fill', name: 'Username', targets: ['testid=login-form-email-input'], details: { with: '${login.username}' } },
      { command: 'fill', name: 'Password', targets: ['testid=login-form-password-input'], details: { with: '${login.password}' } },
      { command: 'click', name: 'Log in', targets: ['testid=login-form-login-button'], details: {} },
      { command: 'on screen', name: 'Authentication type', targets: ['dialog'], details: {} },
      { command: 'fill', name: 'One-time password', targets: ['dialog > otp[1]'], details: { with: '123124' } },
      { command: 'click', name: 'Submit', targets: ['dialog > button[1]', 'text=Submit'], details: {} },
      { command: 'on screen', name: 'Home', targets: [], details: { route: '/accountsDashboard' } },
    ]);
    const withs = steps.map((step) => step.details['with']).filter((value) => value !== undefined);
    expect(withs).toContain('${login.username}');
    expect(withs.filter((value) => !/^\$\{login\./.test(value!))).toEqual(['123124']);
    expect(linted.problems.filter((problem) => problem.severity === 'error')).toEqual([]);
    const warnings = linted.problems.filter((problem) => problem.severity === 'warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toContain('text=Submit');
  });

  it('B-54 the starter go-home flow clicks Accounts and lints with no problem', () => {
    const folder = tempFolder();
    createWorkspace(folder);
    const workspace = loadWorkspace(folder, {});
    const linted = lintFile(path.join(folder, 'journeys', 'common', 'go-home.yaml'), workspace);
    expect(linted.parsed.journey?.title).toBe('Go home');
    const steps = (linted.parsed.journey?.steps ?? []).map((step) => ({ command: step.command, name: step.name, targets: step.targets.map((target) => target.target.raw), details: step.details }));
    expect(steps).toEqual([
      { command: 'click', name: 'Accounts', targets: ['testid=navbar-link-accounts'], details: {} },
      { command: 'on screen', name: 'Home', targets: [], details: { route: '/accountsDashboard' } },
    ]);
    expect(linted.problems).toEqual([]);
  });
});

describe('B-66 explore new things', () => {
  it('B-66 is yes when left out, and "no" is read', () => {
    expect(config(MINIMAL).config?.mocks.exploreNew).toBe(true);
    expect(config(`${MINIMAL}mocks:\n  explore new things: no\n`).config?.mocks.exploreNew).toBe(false);
  });

  it('B-66 init writes the line, set to yes', () => {
    const folder = tempFolder();
    createWorkspace(folder);
    expect(readFileSync(path.join(folder, 'autoexplore.config.yaml'), 'utf8')).toMatch(/^ {2}explore new things: yes /m);
    expect(loadWorkspace(folder, {}).config.mocks.exploreNew).toBe(true);
  });
});

describe('a workspace on disk', () => {
  it('is created by init with files that load and lint cleanly, and is never overwritten', () => {
    const folder = tempFolder();
    const first = createWorkspace(folder);
    expect(first.created).toContain('autoexplore.config.yaml');
    expect(first.created).toContain(path.join('journeys', 'common', 'login.yaml'));
    expect(readFileSync(path.join(folder, '.gitignore'), 'utf8')).toContain('secrets.local.yaml');
    // The seed's upload file exists, and is a PDF whose cross-reference table points at its objects (B-34).
    expect(first.created).toContain(path.join('fixtures', 'sample-upload.pdf'));
    const pdf = readFileSync(path.join(folder, 'fixtures', 'sample-upload.pdf'), 'latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    const start = Number(/startxref\n(\d+)/.exec(pdf)?.[1]);
    expect(pdf.slice(start, start + 4)).toBe('xref');
    const offsets = Array.from(pdf.matchAll(/^(\d{10}) 00000 n $/gm), (match) => Number(match[1]));
    expect(offsets).toHaveLength(5);
    offsets.forEach((offset, index) => expect(pdf.slice(offset, offset + `${index + 1} 0 obj`.length)).toBe(`${index + 1} 0 obj`));

    const workspace = loadWorkspace(folder, {});
    expect(workspace.config.app.backAndReloadLogOut).toBe(true);
    for (const file of listYamlFiles(workspace.paths.journeys)) {
      expect(lintFile(file, workspace).problems.filter((problem) => problem.severity === 'error')).toEqual([]);
    }

    writeFileSync(path.join(folder, 'autoexplore.config.yaml'), MINIMAL, 'utf8');
    const second = createWorkspace(folder);
    expect(second.created).toEqual([]);
    expect(readFileSync(path.join(folder, 'autoexplore.config.yaml'), 'utf8')).toBe(MINIMAL);
  });

  it('B-51 init writes the owner\'s defaults and a sample .env, and names the secrets still at their sample value', () => {
    const folder = tempFolder();
    const first = createWorkspace(folder);
    expect(ENV_EXAMPLE_FILE).toBe('.env.example');
    expect(first.created).toContain('.env.example');
    const example = readFileSync(path.join(folder, '.env.example'), 'utf8');
    for (const line of ['APPLITOOLS_API_KEY=YOUR_API_KEY', 'APPLITOOLS_SERVER_URL=SERVER_URL', 'APPLITOOLS_READ_API_KEY=YOUR_API_KEY', 'HTTPS_PROXY=PROXY_URL', 'APPLITOOLS_PROXY_AUTH=negotiate']) {
      expect(example).toContain(line);
    }

    const workspace = loadWorkspace(folder, {});
    expect(workspace.config.app.loginPage).toBe('/');
    expect(workspace.config.timeouts.firstVisit).toBe(10000);
    expect(workspace.config.applitools.accessibility).toBeNull();
    const seed = loadSeed(workspace.paths.seedFile);
    expect(seed.entryPoints).toEqual(['Accounts', 'Pay & transfer', 'Wealth', 'Services']);
    expect(seed.dropdowns.pickOneAtRandom).toEqual(['From', 'To', 'Payee', 'Pay from']);
    expect(seed.dropdowns.tryEveryOption).toEqual(['Choose a card']);
    for (const file of listYamlFiles(workspace.paths.journeys)) {
      expect(lintFile(file, workspace).problems.filter((problem) => problem.severity === 'error')).toEqual([]);
    }

    expect(workspace.values.placeholders()).toEqual(['login.username', 'login.password']);
    expect(loadWorkspace(folder, { AUTOEXPLORE_LOGIN_USERNAME: 'demo.user' }).values.placeholders()).toEqual(['login.password']);

    writeFileSync(path.join(folder, '.env.example'), 'MINE=1\n', 'utf8');
    const second = createWorkspace(folder);
    expect(second.created).toEqual([]);
    expect(second.kept).toContain('.env.example');
    expect(readFileSync(path.join(folder, '.env.example'), 'utf8')).toBe('MINE=1\n');
  });

  it('B-51 isPlaceholder recognises the sample values and nothing else', () => {
    for (const text of ['YOUR_API_KEY', 'SERVER_URL', 'PROXY_URL', ' YOUR_USERNAME ']) expect(isPlaceholder(text)).toBe(true);
    for (const text of ['', 'demo.user', 'https://x.example', 'your_key', 'negotiate']) expect(isPlaceholder(text)).toBe(false);
  });

  it('explains a folder that is not a workspace', () => {
    expect(() => loadWorkspace(tempFolder(), {})).toThrow(SetupError);
    expect(() => loadWorkspace(tempFolder(), {})).toThrow('autoexplore init');
  });

  it('reports every mistake in the settings at once', () => {
    const folder = tempFolder();
    writeFileSync(path.join(folder, 'autoexplore.config.yaml'), 'app:\n  base url: nowhere\n  login page: auth\n  home page: /accounts\n', 'utf8');
    try {
      loadWorkspace(folder, {});
      throw new Error('the settings should have been refused');
    } catch (error) {
      expect(error).toBeInstanceOf(SetupError);
      expect((error as SetupError).problems.map((problem) => problem.line)).toEqual([2, 3]);
    }
  });
});

describe('the sample workspace', () => {
  it('loads, and every journey and shared flow in it is free of errors and warnings', () => {
    const workspace = loadWorkspace(sampleWorkspace, {});
    expect(workspace.config.app.baseUrl).toBe('http://localhost:3000');
    const files = listYamlFiles(workspace.paths.journeys);
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const file of files) {
      expect(lintFile(file, workspace).problems.map((problem) => formatProblem(problem, path.relative(sampleWorkspace, file)))).toEqual([]);
    }
  });

  it('lists its journeys without the shared flows', () => {
    const paths = workspacePaths(sampleWorkspace);
    const { journeys, missing } = collectJourneys(paths, []);
    expect(missing).toEqual([]);
    expect(journeys.map((journey) => journey.id)).toEqual([
      'pay-and-transfer/own-account/tomorrow-happy',
      'pay-and-transfer/paynow/mobile-happy',
      'services/change-password/neg-confirm-mismatch',
      'services/notifications/bills-by-email-happy',
      'wealth/srs/contribute-happy',
    ]);
    expect(journeys.every((journey) => journey.origin === 'manual')).toBe(true);
  });
});

describe('B-57 reports go to git without their pictures', () => {
  it('leaves out pictures, failures, traces and secrets, and keeps the rest of a report', () => {
    const folder = tempFolder();
    createWorkspace(folder);
    const git = (args: string[]) => spawnSync('git', ['-c', 'core.excludesFile=/dev/null', ...args], { cwd: folder, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
    const init = git(['init', '-q']);
    expect(init.status, init.stderr).toBe(0);

    const ignored = [
      'reports/2026-12-16-0900/pictures/pay-and-transfer_successful_delete/01-pay-transfer.png',
      'reports/2026-12-16-0900/pictures/flows/01-login.png',
      'reports/2026-12-16-0900/failures/x.png',
      'reports/2026-12-16-0900/traces/x.zip',
      'secrets.local.yaml',
      '.env',
      '.autoexplore/journeys.json',
      'journeys/manual/a/b.yaml.bak',
    ];
    const kept = [
      'reports/2026-12-16-0900/index.html',
      'reports/2026-12-16-0900/results.json',
      'reports/coverage.md',
      'reports/stuck.md',
      'reports/testid-worklist.md',
      'reports/probe/payNow.txt',
      '.env.example',
      'journeys/manual/a/b.yaml',
    ];
    const status = (file: string) => git(['check-ignore', '-q', file]).status;
    const wrong = [
      ...ignored.filter((file) => status(file) !== 0).map((file) => `${file} should be ignored by git but is not`),
      ...kept.filter((file) => status(file) !== 1).map((file) => `${file} should go to git but is ignored`),
    ];
    expect(wrong).toEqual([]);
  });
});
