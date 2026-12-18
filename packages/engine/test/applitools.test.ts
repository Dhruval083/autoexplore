// B-46: Applitools names, settings, results, config and the doctor check, with a fake SDK. No browser, no network.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseConfig, type Config } from '../src/core/config/config.js';
import { APPLITOOLS_DEVICES } from '../src/core/config/devices.js';
import { readYaml } from '../src/core/yaml/read.js';
import {
  ApplitoolsScreenshots,
  applicationName,
  applitoolsSettings,
  areaFolder,
  batchAreaPart,
  batchName,
  blockedByMacOs,
  CLEAR_QUARANTINE,
  camelName,
  checkApplitools,
  checkBrowsers,
  envPlaceholders,
  environmentName,
  gridBrowserInfo,
  kerberosLoadProblem,
  LocalScreenshots,
  netrcPassword,
  outcomeOf,
  readEnvFile,
  redactor,
  sharedTestNames,
  sharedTestNamesWarning,
  TestNames,
  testProperties,
  unpackTgz,
  visualProviderFor,
  type EyesSdk,
} from '../src/visual/index.js';

const MINIMAL = `app:
  base url: http://localhost:3000/
  login page: /auth/
  home page: /accounts
`;
const parse = (extra = '') => parseConfig(readYaml(`${MINIMAL}${extra}`, 'autoexplore.config.yaml'));
const configOf = (extra = ''): Config => parse(extra).config as Config;

const temp: string[] = [];
function tempFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-b46-'));
  temp.push(folder);
  return folder;
}
afterEach(() => {
  for (const folder of temp.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe('B-60 batchAreaPart', () => {
  it('B-60 is the area folder\'s words in camelCase', () => {
    expect(batchAreaPart('pay-and-transfer')).toBe('payAndTransfer');
    expect(batchAreaPart('services')).toBe('services');
    expect(batchAreaPart('Pay & Transfer')).toBe('payTransfer');
  });
});

describe('B-53 testProperties', () => {
  it('B-53 gives only Platform and Application Name without tags', () => {
    expect(testProperties('demoApp', { platform: 'Web', tags: {} })).toEqual([
      { name: 'Platform', value: 'Web' },
      { name: 'Application Name', value: 'demoApp' },
    ]);
  });
  it('B-53 puts the tags after the built-in ones, in order', () => {
    expect(testProperties('demoApp', { platform: 'Web', tags: { Country: 'SG', Release: 'R1' } })).toEqual([
      { name: 'Platform', value: 'Web' },
      { name: 'Application Name', value: 'demoApp' },
      { name: 'Country', value: 'SG' },
      { name: 'Release', value: 'R1' },
    ]);
  });
  it('B-53 a tag named platform (lower case) replaces Platform', () => {
    const properties = testProperties('demoApp', { platform: 'Web', tags: { platform: 'iOS' } });
    expect(properties).toEqual([
      { name: 'Application Name', value: 'demoApp' },
      { name: 'platform', value: 'iOS' },
    ]);
    expect(properties.some((property) => property.value === 'Web')).toBe(false);
  });
});

describe('B-46 names', () => {
  it('camelName', () => {
    expect(camelName('Transfer result (PayNow)', 'x')).toBe('transferResultPayNow');
    expect(camelName('OTP screen', 'x')).toBe('otpScreen');
    expect(camelName('PayNow', 'x')).toBe('payNow');
    expect(camelName('', 'fallback')).toBe('fallback');
    expect(camelName('  --  ', 'fallback')).toBe('fallback');
    expect(camelName('Step 2 of 3', 'x')).toBe('step2Of3');
    expect(camelName('3 steps', 'x')).toBe('3Steps');
  });

  it('batchName', () => {
    expect(batchName('Pay to cards – happy (PayNow)', 'Web')).toBe('Pay_to_cards_happy_PayNow_Web');
  });

  it('areaFolder', () => {
    const root = path.join(path.sep, 'ws', 'journeys');
    expect(areaFolder(path.join(root, 'generated', 'pay-and-transfer', 'paynow', 'x.yaml'), root)).toBe('pay-and-transfer');
    expect(areaFolder(path.join(root, 'manual', 'wealth', 'x.yaml'), root)).toBe('wealth');
    expect(areaFolder(path.join(root, 'generated', 'x.yaml'), root)).toBeNull();
    expect(areaFolder(path.join(root, 'common', 'login.yaml'), root)).toBeNull();
    expect(areaFolder(path.join(root, 'generated', '_retired', 'old', 'x.yaml'), root)).toBeNull();
  });

  it('applicationName', () => {
    const config = { appName: 'AutoExplore', appNames: { 'Pay & transfer': 'payOrTransfer' } };
    expect(applicationName('pay-and-transfer', config)).toBe('payOrTransfer');
    expect(applicationName('pay-transfer', config)).toBe('payOrTransfer');
    expect(applicationName('fixed-deposits', config)).toBe('fixedDeposits');
    expect(applicationName(null, config)).toBe('AutoExplore');
  });

  it('environmentName and checkBrowsers in both modes', () => {
    const grid = configOf('browser:\n  window size: 1280 x 800\napplitools:\n  browsers: [chrome 1440 x 900, firefox 1024 x 768]\n');
    expect(checkBrowsers(grid)).toEqual([
      { name: 'chrome', width: 1440, height: 900 },
      { name: 'firefox', width: 1024, height: 768 },
    ]);
    expect(checkBrowsers(grid).map((browser) => environmentName(browser, ''))).toEqual(['chrome1440x900', 'firefox1024x768']);
    expect(environmentName({ name: 'chrome', width: 1, height: 2 }, 'figmaDesktop')).toBe('figmaDesktop');
    const classic = configOf('browser:\n  window size: 1280 x 800\napplitools:\n  mode: classic\n  browsers: [firefox 1024 x 768]\n');
    expect(checkBrowsers(classic)).toEqual([{ name: 'chrome', width: 1280, height: 800 }]);
    expect(environmentName(checkBrowsers(classic)[0]!, '')).toBe('chrome1280x800');
  });

  it('TestNames: journey and screen, with 2 and 3 for a repeat', () => {
    const names = new TestNames('Pay to cards happy', 'journey and screen');
    expect(names.next('Transfer result (PayNow)')).toBe('payToCardsHappy_transferResultPayNow');
    expect(names.next('Transfer result (PayNow)')).toBe('payToCardsHappy_transferResultPayNow2');
    expect(names.next('Transfer result (PayNow)')).toBe('payToCardsHappy_transferResultPayNow3');
  });

  it('TestNames: screen only', () => {
    const names = new TestNames('Pay to cards happy', 'screen only');
    expect(names.next('Transfer result (PayNow)')).toBe('transferResultPayNow');
    expect(names.next('Transfer result (PayNow)')).toBe('transferResultPayNow2');
  });

  it('TestNames never gives a name twice, even when a snapshot is named like a counted one', () => {
    const names = new TestNames('J', 'screen only');
    const given = [names.next('Result'), names.next('Result'), names.next('Result 2'), names.next('Result'), names.next('result2')];
    expect(given[0]).toBe('result');
    expect(given[1]).toBe('result2');
    expect(new Set(given).size).toBe(given.length);
  });
});

describe('B-46 settings', () => {
  it('readEnvFile reads only the known keys', () => {
    const folder = tempFolder();
    const file = path.join(folder, '.env');
    writeFileSync(file, 'APPLITOOLS_API_KEY=abc123\nOTHER_SECRET=nope\nHTTPS_PROXY="http://proxy.example.test:8080"\nAPPLITOOLS_SERVER_URL=https://eyes.example.test\n# comment\nhttps_proxy=http://lower.example.test\n');
    const found = readEnvFile(file);
    expect(found).toEqual({
      APPLITOOLS_API_KEY: 'abc123',
      HTTPS_PROXY: 'http://proxy.example.test:8080',
      APPLITOOLS_SERVER_URL: 'https://eyes.example.test',
      https_proxy: 'http://lower.example.test',
    });
    expect(readEnvFile(path.join(folder, 'missing.env'))).toEqual({});
  });

  it('B-51 the sample .env lines are skipped, named, and a filled value still wins', () => {
    const folder = tempFolder();
    const home = tempFolder();
    const sample = 'APPLITOOLS_API_KEY=YOUR_API_KEY\nAPPLITOOLS_SERVER_URL=SERVER_URL\nAPPLITOOLS_READ_API_KEY=YOUR_API_KEY\nHTTPS_PROXY=PROXY_URL\nAPPLITOOLS_PROXY_AUTH=negotiate\n';
    const file = path.join(folder, '.env');
    writeFileSync(file, sample);
    expect(readEnvFile(file)).toEqual({ APPLITOOLS_PROXY_AUTH: 'negotiate' });
    expect(envPlaceholders(file)).toEqual(['APPLITOOLS_API_KEY', 'APPLITOOLS_SERVER_URL', 'HTTPS_PROXY']);
    const settings = applitoolsSettings(configOf().applitools, folder, { env: {}, home });
    expect(settings.serverFrom).toBe('the config');
    expect(settings.proxyUrl).toBeUndefined();
    expect(settings.apiKey).toBeUndefined();
    expect(settings.envPlaceholders).toEqual(['APPLITOOLS_API_KEY', 'APPLITOOLS_SERVER_URL', 'HTTPS_PROXY']);

    writeFileSync(file, sample.replace('YOUR_API_KEY\nAPPLITOOLS_SERVER_URL', 'real-key-1\nAPPLITOOLS_SERVER_URL'));
    const filled = applitoolsSettings(configOf().applitools, folder, { env: {}, home });
    expect(filled).toMatchObject({ apiKey: 'real-key-1', keyFrom: '.env' });
    expect(envPlaceholders(file)).not.toContain('APPLITOOLS_API_KEY');
  });

  it('B-51 doctor says which .env lines were skipped', async () => {
    const workspace = tempFolder();
    const home = tempFolder();
    writeFileSync(path.join(workspace, '.env'), 'APPLITOOLS_API_KEY=YOUR_API_KEY\nHTTPS_PROXY=PROXY_URL\n');
    const result = await checkApplitools(configOf(), workspace, () => undefined, { sdk: () => fakeSdk(async () => undefined), sources: { env: {}, home } });
    expect(result.lines.join('\n')).toContain('In the .env, APPLITOOLS_API_KEY, HTTPS_PROXY still hold their sample value from .env.example, so they are skipped.');
  });

  it('the environment wins over .env, and the netrc is the last place for the key', () => {
    const workspace = tempFolder();
    const home = tempFolder();
    const settings = configOf().applitools;
    writeFileSync(path.join(workspace, '.env'), 'APPLITOOLS_API_KEY=from-dotenv\nAPPLITOOLS_SERVER_URL=https://dotenv.example.test/\n');
    writeFileSync(path.join(home, '.netrc'), 'machine applitools.playground login me password from-netrc\n');

    const fromEnv = applitoolsSettings(settings, workspace, { env: { APPLITOOLS_API_KEY: 'from-env' }, home });
    expect(fromEnv).toMatchObject({ apiKey: 'from-env', keyFrom: 'the environment', serverUrl: 'https://dotenv.example.test', serverFrom: '.env', negotiate: false });
    expect(fromEnv.envFile).toBe(path.join(workspace, '.env'));

    const fromDotenv = applitoolsSettings(settings, workspace, { env: {}, home });
    expect(fromDotenv).toMatchObject({ apiKey: 'from-dotenv', keyFrom: '.env' });

    const bare = tempFolder();
    const fromNetrc = applitoolsSettings(settings, bare, { env: {}, home });
    expect(fromNetrc).toMatchObject({ apiKey: 'from-netrc', keyFrom: '~/.netrc', serverUrl: 'https://eyesapi.applitools.com', serverFrom: 'the config' });
    expect(fromNetrc.proxyUrl).toBeUndefined();

    const other = applitoolsSettings(configOf('applitools:\n  team: designteam\n').applitools, bare, { env: {}, home });
    expect(other.apiKey).toBeUndefined();
    expect(other.keyFrom).toBeUndefined();
  });

  it('proxy: lower-case https_proxy counts, and negotiate is true for "Negotiate"', () => {
    const workspace = tempFolder();
    const home = tempFolder();
    const settings = configOf().applitools;
    const lower = applitoolsSettings(settings, workspace, { env: { https_proxy: 'http://p.example.test:3128', APPLITOOLS_PROXY_AUTH: 'Negotiate' }, home });
    expect(lower).toMatchObject({ proxyUrl: 'http://p.example.test:3128', proxyFrom: 'the environment', negotiate: true });
    writeFileSync(path.join(workspace, '.env'), 'HTTPS_PROXY=http://q.example.test:3128\n');
    const fromFile = applitoolsSettings(settings, workspace, { env: {}, home });
    expect(fromFile).toMatchObject({ proxyUrl: 'http://q.example.test:3128', proxyFrom: '.env', negotiate: false });
  });

  it('netrcPassword with several machines, default, comments and a macdef block', () => {
    const text = `# my logins
machine example.org login a password wrong
default login anon password anon-pass

macdef init
machine applitools.playground password inside-macdef

machine applitools.other
  login boss
  # a comment between lines
  password other-pass
machine applitools.playground
  login me
  password right-pass
`;
    expect(netrcPassword(text, 'applitools.playground')).toBe('right-pass');
    expect(netrcPassword(text, 'applitools.other')).toBe('other-pass');
    expect(netrcPassword(text, 'example.org')).toBe('wrong');
    expect(netrcPassword(text, 'applitools.nobody')).toBeUndefined();
  });

  it('redactor hides the key, apiKey= values, the proxy and an environment server, not the config server', () => {
    const base = { negotiate: false };
    const settings = { ...base, apiKey: 'secret-key-9999', keyFrom: 'the environment' as const, serverUrl: 'https://eyes.bank.test', serverFrom: 'the environment' as const, proxyUrl: 'http://proxy.office.test:8080', proxyFrom: 'the environment' as const };
    const hide = redactor(settings);
    const out = hide('failed with secret-key-9999 at https://eyes.bank.test/api?apiKey=other-value&x=1 via http://proxy.office.test:8080 (proxy.office.test)');
    expect(out).not.toContain('secret-key-9999');
    expect(out).not.toContain('other-value');
    expect(out).not.toContain('eyes.bank.test');
    expect(out).not.toContain('proxy.office.test');
    const fromConfig = redactor({ ...base, apiKey: 'secret-key-9999', serverUrl: 'https://eyesapi.applitools.com', serverFrom: 'the config' });
    expect(fromConfig('see https://eyesapi.applitools.com/x')).toBe('see https://eyesapi.applitools.com/x');
  });
});

describe('B-46 outcomeOf', () => {
  it('maps what Applitools says', () => {
    expect(outcomeOf({ isNew: true }, true).outcome).toBe('new baseline');
    expect(outcomeOf({ isNew: true }, false).outcome).toBe('new, not saved');
    expect(outcomeOf({ isDifferent: true }, true).outcome).toBe('different');
    expect(outcomeOf({ status: 'Unresolved' }, true).outcome).toBe('different');
    expect(outcomeOf({ isAborted: true }, true).outcome).toBe('not sent');
    expect(outcomeOf({ status: 'Passed' }, true)).toEqual({ outcome: 'matched' });
    expect(outcomeOf({ status: 'Passed', accessibilityStatus: { status: 'Failed' } }, true)).toEqual({ outcome: 'matched', accessibilityFailed: true });
    expect(outcomeOf({ isDifferent: true, url: 'https://x.test/r/1' }, true)).toEqual({ outcome: 'different', url: 'https://x.test/r/1' });
  });
});

describe('B-46 config', () => {
  it('defaults', () => {
    const { config, problems } = parse();
    expect(problems).toEqual([]);
    expect(config?.applitools).toMatchObject({
      enabled: false,
      mode: 'ultrafast grid',
      matchLevel: 'Layout',
      team: 'playground',
      platform: 'Web',
      accessibility: { level: 'AA', guidelinesVersion: 'WCAG_2_1' },
      saveNewTests: true,
      atOnce: 5,
      serverUrl: 'https://eyesapi.applitools.com',
      testNames: 'journey and screen',
      environmentName: '',
      branch: '',
      browsers: [{ name: 'chrome', width: 1440, height: 900 }],
    });
  });

  it('accessibility: no is null', () => {
    expect(configOf('applitools:\n  accessibility: no\n').applitools.accessibility).toBeNull();
  });

  it('values written by people', () => {
    const { applitools } = configOf('applitools:\n  enabled: yes\n  match level: Ignore colors\n  accessibility: WCAG 2.0 AAA\n  at once: 3\n  app names:\n    Pay & transfer: payOrTransfer\n  test names: screen only\n');
    expect(applitools).toMatchObject({ enabled: true, matchLevel: 'IgnoreColors', accessibility: { level: 'AAA', guidelinesVersion: 'WCAG_2_0' }, atOnce: 3, appNames: { 'Pay & transfer': 'payOrTransfer' }, testNames: 'screen only' });
  });

  it.each([
    ['a bad browser word', 'applitools:\n  browsers: [netscape 1440 x 900]\n'],
    ['a bad match level', 'applitools:\n  match level: Fuzzy\n'],
    ['at once 0', 'applitools:\n  at once: 0\n'],
    ['a platform with a space', 'applitools:\n  platform: My Web\n'],
    ['an environment name with two browsers in the grid', 'applitools:\n  environment name: figmaDesktop\n  browsers: [chrome 1440 x 900, firefox 1024 x 768]\n'],
  ])('%s is an error', (_name, extra) => {
    expect(parse(extra).problems.some((problem) => problem.severity === 'error')).toBe(true);
  });

  it('an environment name with one browser is fine, and with two in classic mode too', () => {
    expect(parse('applitools:\n  environment name: figmaDesktop\n').problems).toEqual([]);
    expect(parse('applitools:\n  mode: classic\n  environment name: figmaDesktop\n  browsers: [chrome 1440 x 900, firefox 1024 x 768]\n').problems).toEqual([]);
  });
});

function fakeSdk(account: () => Promise<void>): EyesSdk & { accountCalls: Array<{ serverUrl: string; apiKey: string; proxyUrl?: string }> } {
  const accountCalls: Array<{ serverUrl: string; apiKey: string; proxyUrl?: string }> = [];
  return {
    version: '9.9.9',
    accountCalls,
    makeRunner: () => ({ getAllTestResults: async () => undefined }),
    makeTest: () => {
      throw new Error('not used');
    },
    checkAccount: async (server) => {
      accountCalls.push(server);
      await account();
    },
  };
}

describe('B-46 checkApplitools', () => {
  it('no key is a problem with a fix', async () => {
    const workspace = tempFolder();
    const home = tempFolder();
    const result = await checkApplitools(configOf(), workspace, () => undefined, { sdk: () => fakeSdk(async () => undefined), sources: { env: {}, home } });
    expect(result.status).toBe('problem');
    expect(result.fix).toContain('APPLITOOLS_API_KEY');
    expect(result.fix).toContain('applitools.playground');
    expect(result.lines.join('\n')).toContain('No Applitools key');
  });

  it('a key and a working account: ok, and no line holds the key, the server or the proxy', async () => {
    const workspace = tempFolder();
    const home = tempFolder();
    const sdk = fakeSdk(async () => undefined);
    const env = { APPLITOOLS_API_KEY: 'key-value-abc-123', APPLITOOLS_SERVER_URL: 'https://eyes.bank.test', HTTPS_PROXY: 'http://proxy.office.test:8080' };
    const result = await checkApplitools(configOf(), workspace, () => undefined, { sdk: () => sdk, sources: { env, home } });
    expect(result.status).toBe('ok');
    const text = result.lines.join('\n');
    expect(text).not.toContain('key-value-abc-123');
    expect(text).not.toContain('eyes.bank.test');
    expect(text).not.toContain('proxy.office.test');
    expect(text).toContain('9.9.9');
    expect(sdk.accountCalls).toEqual([{ serverUrl: 'https://eyes.bank.test', apiKey: 'key-value-abc-123', proxyUrl: 'http://proxy.office.test:8080' }]);
  });

  it('a 401 is a problem whose fix mentions the key', async () => {
    const workspace = tempFolder();
    const home = tempFolder();
    const sdk = fakeSdk(async () => {
      throw new Error('Request failed with status 401 Unauthorized for key key-value-abc-123');
    });
    const result = await checkApplitools(configOf(), workspace, () => undefined, { sdk: () => sdk, sources: { env: { APPLITOOLS_API_KEY: 'key-value-abc-123' }, home } });
    expect(result.status).toBe('problem');
    expect(result.fix).toMatch(/key/i);
    expect(result.lines.join('\n')).toContain('401');
    expect(result.lines.join('\n')).not.toContain('key-value-abc-123');
  });

  it('negotiate uses the kerberos stand-in', async () => {
    const workspace = tempFolder();
    const home = tempFolder();
    const env: NodeJS.ProcessEnv = { APPLITOOLS_API_KEY: 'k-1234', APPLITOOLS_PROXY_AUTH: 'negotiate', HTTPS_PROXY: 'http://proxy.office.test:8080' };
    const ready = await checkApplitools(configOf(), workspace, () => undefined, {
      sdk: () => fakeSdk(async () => undefined),
      sources: { env, home },
      kerberos: { state: () => ({ installed: true, runsInside: true, appleSilicon: false }), ensure: () => null, loads: () => null },
    });
    expect(ready.status).toBe('ok');
    expect(ready.lines.join('\n')).toContain('Kerberos');

    const missing = await checkApplitools(configOf(), workspace, () => undefined, {
      sdk: () => fakeSdk(async () => undefined),
      sources: { env, home },
      kerberos: { state: () => ({ installed: false, runsInside: true, appleSilicon: false }), ensure: () => 'kerberos is not installed', loads: () => null },
    });
    expect(missing.status).toBe('problem');
    expect(missing.fix).toBeTruthy();
  });
});

describe('B-46 visualProviderFor', () => {
  const base = { workspaceRoot: '/tmp/ws', journeysRoot: '/tmp/ws/journeys', log: () => undefined };
  it('local screenshots when Applitools is off or --no-visual', () => {
    expect(visualProviderFor({ ...base, config: configOf(), noVisual: false })).toBeInstanceOf(LocalScreenshots);
    expect(visualProviderFor({ ...base, config: configOf('applitools:\n  enabled: yes\n'), noVisual: true })).toBeInstanceOf(LocalScreenshots);
  });
  it('Applitools when it is on', () => {
    expect(visualProviderFor({ ...base, config: configOf('applitools:\n  enabled: yes\n'), noVisual: false })).toBeInstanceOf(ApplitoolsScreenshots);
  });
});


// ---------------------------------------------------------------- B-47

function filesUnder(root: string, dir = root): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(root, full) : [path.relative(root, full)];
  });
}

function tarBlock(name: string, data: Buffer): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0, 'utf8');
  header.write('0000644\0', 100);
  header.write('0000000\0', 108);
  header.write('0000000\0', 116);
  header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124);
  header.write('00000000000\0', 136);
  header.write('        ', 148);
  header.write('0', 156);
  header.write('ustar\0', 257);
  header.write('00', 263);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  const padded = Buffer.alloc(Math.ceil(data.length / 512) * 512);
  data.copy(padded);
  return Buffer.concat([header, padded]);
}

describe('B-47 unpackTgz', () => {
  function packed(format: string, extra: Array<[string, Buffer | string]> = []): { source: string; archive: string } {
    const work = tempFolder();
    const source = path.join(work, 'src');
    const files: Array<[string, Buffer | string]> = [
      ['package/package.json', '{"name":"kerberos"}'],
      ['package/lib/index.js', 'module.exports = {};\n'],
      ['package/build/Release/kerberos.node', Buffer.from([0, 1, 2, 3, 254, 255, 0, 7, 8, 9])],
      ...extra,
    ];
    for (const [name, content] of files) {
      mkdirSync(path.dirname(path.join(source, name)), { recursive: true });
      writeFileSync(path.join(source, name), content);
    }
    const archive = path.join(work, 'k.tgz');
    execFileSync('tar', ['-czf', archive, `--format=${format}`, '-C', source, 'package']);
    return { source, archive };
  }

  function sameFiles(source: string, into: string): void {
    const expected = filesUnder(source).sort();
    expect(filesUnder(into).sort()).toEqual(expected);
    for (const file of expected) expect(readFileSync(path.join(into, file)).equals(readFileSync(path.join(source, file)))).toBe(true);
  }

  it('B-47 unpacks a package made by tar, every file byte for byte', () => {
    const { source, archive } = packed('gnu');
    const into = tempFolder();
    unpackTgz(archive, into);
    sameFiles(source, into);
  });

  for (const format of ['pax', 'gnu']) {
    it(`B-47 keeps a file name longer than 100 characters (${format} header)`, () => {
      const long = `package/lib/${'a-very-long-folder-name-'.repeat(5)}/${'b'.repeat(40)}.js`;
      expect(long.length).toBeGreaterThan(100);
      const { source, archive } = packed(format, [[long, 'long name\n']]);
      const into = tempFolder();
      unpackTgz(archive, into);
      expect(readFileSync(path.join(into, long), 'utf8')).toBe('long name\n');
      sameFiles(source, into);
    });
  }

  it('B-47 stops at an entry with ../ and writes nothing outside the folder', () => {
    const parent = tempFolder();
    const into = path.join(parent, 'target');
    mkdirSync(into);
    const tar = Buffer.concat([tarBlock('../evil.txt', Buffer.from('evil')), Buffer.alloc(1024)]);
    const archive = path.join(parent, 'evil.tgz');
    writeFileSync(archive, gzipSync(tar));
    expect(() => unpackTgz(archive, into)).toThrow(/outside/);
    expect(existsSync(path.join(parent, 'evil.txt'))).toBe(false);
    expect(readdirSync(parent).sort()).toEqual(['evil.tgz', 'target']);
    expect(statSync(into).isDirectory()).toBe(true);
    expect(readdirSync(into)).toEqual([]);
  });
});

describe('B-47 macOS refusal', () => {
  const gatekeeper = "dlopen(/x/kerberos.node, 0x0001): tried: '/x/kerberos.node' (code signature in <ABC> not valid for use in process: library load disallowed by system policy)";
  const wrongArch = "dlopen(/x/kerberos.node, 0x0001): tried: '/x/kerberos.node' (mach-o file, but is an incompatible architecture (have 'arm64', need 'x86_64'))";

  it('B-47 blockedByMacOs tells Gatekeeper from a wrong architecture', () => {
    expect(blockedByMacOs(gatekeeper)).toBe(true);
    expect(blockedByMacOs(wrongArch)).toBe(false);
  });

  it('B-47 kerberosLoadProblem gives the commands only when macOS blocked the file', () => {
    expect(kerberosLoadProblem(gatekeeper, true)).toContain(CLEAR_QUARANTINE);
    expect(kerberosLoadProblem(wrongArch, true)).not.toContain(CLEAR_QUARANTINE);
    expect(kerberosLoadProblem(wrongArch, true)).not.toContain('xattr');
  });

  it('B-47 checkApplitools turns a Gatekeeper refusal into a problem with the xattr fix', async () => {
    const workspace = tempFolder();
    const home = tempFolder();
    const env: NodeJS.ProcessEnv = { APPLITOOLS_API_KEY: 'k-1234', APPLITOOLS_PROXY_AUTH: 'negotiate', HTTPS_PROXY: 'http://proxy.office.test:8080' };
    const result = await checkApplitools(configOf(), workspace, () => undefined, {
      sdk: () => fakeSdk(async () => undefined),
      sources: { env, home },
      kerberos: { state: () => ({ installed: true, runsInside: true, appleSilicon: true }), ensure: () => null, loads: () => gatekeeper },
    });
    expect(result.status).toBe('problem');
    expect(result.fix).toContain('xattr -dr com.apple.quarantine node_modules/kerberos');
  });
});

describe('B-54 devices', () => {
  const require = createRequire(import.meta.url);
  const packageMain = require.resolve('@applitools/eyes-playwright');
  const packageExports = require(packageMain) as Record<string, unknown>;

  /** The installed package's DeviceName values (from the package itself, or from @applitools/eyes it builds on). */
  function packageDeviceNames(): string[] {
    let deviceName = packageExports['DeviceName'] as Record<string, string> | undefined;
    if (deviceName === undefined) deviceName = (createRequire(packageMain)('@applitools/eyes') as { DeviceName?: Record<string, string> }).DeviceName;
    expect(deviceName).toBeDefined();
    return Object.values(deviceName!);
  }

  it('B-54 the copied device list equals the installed package\'s DeviceName values', () => {
    const fromPackage = [...new Set(packageDeviceNames())].sort();
    expect(fromPackage.length).toBeGreaterThan(50);
    expect(new Set(APPLITOOLS_DEVICES).size).toBe(APPLITOOLS_DEVICES.length);
    expect([...APPLITOOLS_DEVICES].sort()).toEqual(fromPackage);
  });

  it('B-54 environmentName of a device is its letters and digits, an underscore and the orientation', () => {
    expect(environmentName({ device: 'iPhone XS', orientation: 'portrait' }, '')).toBe('iPhoneXS_portrait');
    expect(environmentName({ device: 'iPad', orientation: 'landscape' }, '')).toBe('iPad_landscape');
    expect(environmentName({ device: 'iPhone 5/SE', orientation: 'portrait' }, '')).toBe('iPhone5SE_portrait');
    expect(environmentName({ device: 'Pixel 5', orientation: 'landscape' }, '')).toBe('Pixel5_landscape');
  });

  it('B-54 a configured environment name wins over a device name, and desktop names are unchanged', () => {
    expect(environmentName({ device: 'iPad', orientation: 'portrait' }, 'figmaDesktop')).toBe('figmaDesktop');
    expect(environmentName({ name: 'chrome', width: 1440, height: 900 }, '')).toBe('chrome1440x900');
    expect(environmentName({ name: 'edge', width: 768, height: 1024 }, '')).toBe('edge768x1024');
    expect(environmentName({ name: 'chrome', width: 1, height: 2 }, 'figmaDesktop')).toBe('figmaDesktop');
  });

  it('B-54 gridBrowserInfo: a desktop browser keeps its size, edge becomes edgechromium, a device becomes chromeEmulationInfo', () => {
    expect(gridBrowserInfo({ name: 'chrome', width: 1440, height: 900 })).toEqual({ name: 'chrome', width: 1440, height: 900 });
    expect(gridBrowserInfo({ name: 'firefox', width: 1280, height: 720 })).toEqual({ name: 'firefox', width: 1280, height: 720 });
    expect(gridBrowserInfo({ name: 'edge', width: 768, height: 1024 })).toEqual({ name: 'edgechromium', width: 768, height: 1024 });
    expect(gridBrowserInfo({ device: 'iPhone XS', orientation: 'landscape' })).toEqual({
      chromeEmulationInfo: { deviceName: 'iPhone XS', screenOrientation: 'landscape' },
    });
  });

  it('B-54 classic mode with devices in browsers still draws only the laptop\'s chrome at the window size', () => {
    const classic = configOf('browser:\n  window size: 1280 x 800\napplitools:\n  mode: classic\n  browsers: [iPad portrait, iPhone XS landscape]\n');
    expect(classic.applitools.browsers).toHaveLength(2);
    expect(checkBrowsers(classic)).toEqual([{ name: 'chrome', width: 1280, height: 800 }]);
    expect(environmentName(checkBrowsers(classic)[0]!, '')).toBe('chrome1280x800');
    const grid = configOf('applitools:\n  browsers: [chrome 1440 x 900, iPad landscape]\n');
    expect(checkBrowsers(grid).map((browser) => environmentName(browser, ''))).toEqual(['chrome1440x900', 'iPad_landscape']);
  });

  it('B-54 the real package accepts the device shape gridBrowserInfo gives, offline', () => {
    const { Configuration, Eyes, ClassicRunner } = packageExports as unknown as {
      Configuration: new (config: unknown) => { getBrowsersInfo(): unknown[] };
      Eyes: new (runner: unknown, config: unknown) => { getConfiguration(): { getBrowsersInfo(): unknown[] } };
      ClassicRunner: new () => unknown;
    };
    const info = [
      gridBrowserInfo({ name: 'edge', width: 1440, height: 900 }),
      gridBrowserInfo({ device: 'iPhone XS', orientation: 'portrait' }),
      gridBrowserInfo({ device: 'Pixel 5', orientation: 'landscape' }),
    ];
    expect(new Configuration({ browsersInfo: info }).getBrowsersInfo()).toEqual(info);
    expect(new Eyes(new ClassicRunner(), { browsersInfo: info }).getConfiguration().getBrowsersInfo()).toEqual(info);
  });
});

describe('B-58 sharedTestNames', () => {
  const root = path.join(path.sep, 'ws', 'journeys');
  const at = (area: string, name: string, title: string) => ({ id: `${area}/${name}`, file: path.join(root, 'generated', area, `${name}.yaml`), title });
  const config = { appName: 'AutoExplore', appNames: {}, testNames: 'journey and screen' as const };

  it('B-58 the same title in one area is one group with both files', () => {
    const one = at('pay-and-transfer', 'a/main', 'Delete this transfer');
    const two = at('pay-and-transfer', 'b/main', 'Delete this transfer');
    const other = at('pay-and-transfer', 'c/main', 'Edit this recipient');
    const groups = sharedTestNames([one, two, other], root, config);
    expect(groups).toEqual([{ title: 'Delete this transfer', files: [one.file, two.file] }]);
  });

  it('B-58 titles that differ only in case and punctuation are grouped, as their camelCase is the same', () => {
    const one = at('pay-and-transfer', 'a/main', 'Delete this transfer');
    const two = at('pay-and-transfer', 'b/main', 'delete this - transfer!');
    expect(camelName(one.title, 'x')).toBe(camelName(two.title, 'x'));
    const groups = sharedTestNames([one, two], root, config);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.title).toBe('Delete this transfer');
    expect(groups[0]!.files).toEqual([one.file, two.file]);
  });

  it('B-58 the same title in two different areas is no group', () => {
    expect(sharedTestNames([at('pay-and-transfer', 'a/main', 'Successful'), at('wealth', 'a/main', 'Successful')], root, config)).toEqual([]);
  });

  it('B-58 two areas mapped to one name by app names are grouped', () => {
    const mapped = { ...config, appNames: { 'Pay & transfer': 'bank', Wealth: 'bank' } };
    const groups = sharedTestNames([at('pay-and-transfer', 'a/main', 'Successful'), at('wealth', 'a/main', 'Successful')], root, mapped);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.files).toHaveLength(2);
  });

  it('B-58 test names screen only gives no group', () => {
    const same = [at('pay-and-transfer', 'a/main', 'Successful'), at('pay-and-transfer', 'b/main', 'Successful')];
    expect(sharedTestNames(same, root, { ...config, testNames: 'screen only' })).toEqual([]);
  });

  it('B-58 the warning names both files and says same title', () => {
    const text = sharedTestNamesWarning({ title: 'Successful', files: ['/x/a.yaml', '/x/b.yaml'] }, (file) => path.basename(file));
    expect(text).toContain('a.yaml and b.yaml');
    expect(text).toContain('same title');
  });
});
