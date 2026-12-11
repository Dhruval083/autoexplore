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
