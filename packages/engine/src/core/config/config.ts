// autoexplore.config.yaml: the settings of one workspace.
// The file is described for people in docs/ARCHITECTURE.md, section 15.
import { z } from 'zod';
import { hasErrors, type Problem } from '../problems.js';
import { parseTarget, type Target } from '../selectors/grammar.js';
import { didYouMean, parseDuration, parseYesNo } from '../text.js';
import type { YamlFile } from '../yaml/read.js';

export interface Config {
  app: {
    /** Without a trailing slash. */
    baseUrl: string;
    loginPage: string;
    homePage: string;
    /** When true the tool moves only by clicking after login. */
    backAndReloadLogOut: boolean;
  };
  browser: {
    use: 'chromium' | 'chrome';
    showWindow: boolean;
    windowSize: { width: number; height: number };
    /** Stop every request to a host other than the app's and this computer's before it leaves the browser. */
    blockOtherSites: boolean;
    /** Hosts allowed even so: `cdn.example.com`, or `*.example.com` for every host under it. */
    allowSites: string[];
  };
  testIdAttributes: string[];
  targets: { writeFallbacks: 'when weak' | 'always' };
  timeouts: { step: number; firstVisit: number; settleQuiet: number };
  busyIndicators: Target[];
  run: { oneAtATime: boolean; reuseLogin: boolean; traceOnFailure: boolean };
  /** Visual checks in Applitools, to the team's standard (docs/ARCHITECTURE.md, section 12; DECISIONS B-46). */
  applitools: {
    enabled: boolean;
    mode: 'ultrafast grid' | 'classic';
    /** Browsers Applitools draws the page in. Ultrafast Grid only; classic uses the laptop's browser. */
    browsers: ApplitoolsBrowser[];
    /** Used when APPLITOOLS_SERVER_URL is not set. */
    serverUrl: string;
    /** Picks the key in ~/.netrc (`machine applitools.<team>`) when APPLITOOLS_API_KEY is not set. */
    team: string;
    /** In batch names and the `Platform` property, like `Web`. */
    platform: string;
    /** The application name of a journey outside an area folder. */
    appName: string;
    /** Area (top menu item, as written in the config) and its application name. */
    appNames: Record<string, string>;
    testNames: 'journey and screen' | 'screen only';
    /** Empty: the browser and its size, like `chrome1440x900`. */
    environmentName: string;
    /** Empty: no branch. */
    branch: string;
    matchLevel: ApplitoolsMatchLevel;
    /** null when switched off. */
    accessibility: { level: 'AA' | 'AAA'; guidelinesVersion: 'WCAG_2_0' | 'WCAG_2_1' } | null;
    saveNewTests: boolean;
    /** Ultrafast Grid tests drawn at the same time. */
    atOnce: number;
  };
}

export interface ApplitoolsBrowser {
  /** As written in the config, lower case: `chrome`, `firefox`, `safari`, `edge`. */
  name: string;
  width: number;
  height: number;
}

export type ApplitoolsMatchLevel = 'Strict' | 'Layout' | 'Content' | 'IgnoreColors' | 'Exact' | 'Dynamic';

const MATCH_LEVELS: Record<string, ApplitoolsMatchLevel> = {
  strict: 'Strict',
  layout: 'Layout',
  content: 'Content',
  ignorecolors: 'IgnoreColors',
  exact: 'Exact',
  dynamic: 'Dynamic',
};

/** Browser words the Ultrafast Grid knows. */
export const APPLITOOLS_BROWSERS = ['chrome', 'firefox', 'safari', 'edge'];

type Check = { addIssue: (issue: { code: 'custom'; message: string }) => void };

const yesNo = z.string().transform((text, check: Check) => {
  const value = parseYesNo(text);
  if (value === undefined) {
    check.addIssue({ code: 'custom', message: `"${text}" must be yes or no` });
    return z.NEVER;
  }
  return value;
});

const duration = z.string().transform((text, check: Check) => {
  const value = parseDuration(text);
  if (value === undefined) {
    check.addIssue({ code: 'custom', message: `"${text}" is not a time. Write it like "15 seconds" or "300 ms"` });
    return z.NEVER;
  }
  return value;
});

const windowSize = z.string().transform((text, check: Check) => {
  const match = /^(\d{3,5})\s*[x×]\s*(\d{3,5})$/i.exec(text.trim());
  if (!match) {
    check.addIssue({ code: 'custom', message: `"${text}" is not a window size. Write it like "1440 x 900"` });
    return z.NEVER;
  }
  return { width: Number(match[1]), height: Number(match[2]) };
});

const address = z.string().transform((text, check: Check) => {
  if (!/^https?:\/\/[^\s/]+/i.test(text.trim())) {
    check.addIssue({ code: 'custom', message: `"${text}" is not an address. It must start with http:// or https://` });
    return z.NEVER;
  }
  return text.trim().replace(/\/+$/, '');
});

const pagePath = z.string().transform((text, check: Check) => {
  if (!text.trim().startsWith('/')) {
    check.addIssue({ code: 'custom', message: `"${text}" must be an address inside the app that starts with "/"` });
    return z.NEVER;
  }
  return text.trim();
});

const target = z.string().transform((text, check: Check) => {
  const parsed = parseTarget(text);
  if (!parsed.ok) {
    check.addIssue({ code: 'custom', message: `target "${text}": ${parsed.message}` });
    return z.NEVER;
  }
  return parsed.target;
});

/** Text that may be left empty (`branch:` with nothing after it). */
const optionalText = z
  .union([z.string(), z.null()])
  .transform((text) => (text ?? '').trim());

const applitoolsBrowser = z.string().transform((text, check: Check) => {
  const match = /^([a-z][a-z-]*)\s+(\d{3,5})\s*[x×]\s*(\d{3,5})$/i.exec(text.trim());
  const name = match?.[1]?.toLowerCase() ?? '';
  if (!match || !APPLITOOLS_BROWSERS.includes(name)) {
    check.addIssue({ code: 'custom', message: `"${text}" is not a browser and size. Write it like "chrome 1440 x 900"; the browser is one of ${APPLITOOLS_BROWSERS.join(', ')}` });
    return z.NEVER;
  }
  return { name, width: Number(match[2]), height: Number(match[3]) };
});

const matchLevel = z.string().transform((text, check: Check) => {
  const level = MATCH_LEVELS[text.toLowerCase().replace(/[\s_-]+/g, '')];
  if (!level) {
    check.addIssue({ code: 'custom', message: `"${text}" is not a match level. Use one of: Layout, Strict, Content, Ignore colors, Exact` });
    return z.NEVER;
  }
  return level;
});

const accessibility = z.string().transform((text, check: Check) => {
  if (parseYesNo(text) === false) return null;
  const match = /^wcag\s*2\.([01])\s+(aaa?)$/i.exec(text.trim());
  if (!match) {
    check.addIssue({ code: 'custom', message: `"${text}" is not an accessibility level. Write "WCAG 2.1 AA", "WCAG 2.1 AAA", "WCAG 2.0 AA", "WCAG 2.0 AAA" or "no"` });
    return z.NEVER;
  }
  return { level: (match[2] as string).toUpperCase() as 'AA' | 'AAA', guidelinesVersion: match[1] === '1' ? ('WCAG_2_1' as const) : ('WCAG_2_0' as const) };
});

/** Names that go into Applitools: no spaces (the team's standard). */
const plainName = z.string().transform((text, check: Check) => {
  const value = text.trim();
  if (!/^[\p{L}\p{N}_]+$/u.test(value)) {
    check.addIssue({ code: 'custom', message: `"${text}" must be one word: letters, digits or _, no spaces` });
    return z.NEVER;
  }
  return value;
});

const atOnce = z.union([z.number(), z.string()]).transform((value, check: Check) => {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 50) {
    check.addIssue({ code: 'custom', message: `"${value}" must be a whole number from 1 to 50` });
    return z.NEVER;
  }
  return number;
});

const oneOf = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.string().transform((text, check: Check) => {
    const value = text.trim().toLowerCase();
    if (!(values as readonly string[]).includes(value)) {
      check.addIssue({ code: 'custom', message: `"${text}" is not allowed here. Use one of: ${values.join(', ')}` });
      return z.NEVER;
    }
    return value as T[number];
  });

const schema = z.strictObject({
  app: z.strictObject({
    'base url': address,
    'login page': pagePath,
    'home page': pagePath,
    'back and reload log out': yesNo.default(true),
  }),
  browser: z
    .strictObject({
      use: oneOf(['chromium', 'chrome']).default('chromium'),
      'show window': yesNo.default(true),
      'window size': windowSize.default({ width: 1440, height: 900 }),
      'block other sites': yesNo.default(true),
      'allow sites': z.array(z.string().trim().min(1)).default([]),
    })
    .prefault({}),
  'test id attributes': z.array(z.string().min(1)).min(1).default(['data-testid']),
  targets: z.strictObject({ 'write fallbacks': oneOf(['when weak', 'always']).default('when weak') }).prefault({}),
  timeouts: z
    .strictObject({
      step: duration.default(15_000),
      'first visit to an area': duration.default(60_000),
      'settle quiet time': duration.default(300),
    })
    .prefault({}),
  'busy indicators': z.array(target).default([]),
  run: z
    .strictObject({
      'one at a time': yesNo.default(true),
      'reuse login across journeys': yesNo.default(true),
      'save a trace on failure': yesNo.default(true),
    })
    .prefault({}),
  applitools: z
    .strictObject({
      enabled: yesNo.default(false),
      mode: oneOf(['ultrafast grid', 'classic']).default('ultrafast grid'),
      browsers: z.array(applitoolsBrowser).min(1).prefault(['chrome 1440 x 900']),
      'server url': address.default('https://eyesapi.applitools.com'),
      team: plainName.default('playground'),
      platform: plainName.default('Web'),
      'app name': z.string().trim().min(1).default('AutoExplore'),
      'app names': z.record(z.string(), plainName).default({}),
      'test names': oneOf(['journey and screen', 'screen only']).default('journey and screen'),
      'environment name': optionalText.default(''),
      branch: optionalText.default(''),
      'match level': matchLevel.default('Layout'),
      accessibility: accessibility.prefault('WCAG 2.1 AA'),
      'save new tests': yesNo.default(true),
      'at once': atOnce.default(5),
    })
    .prefault({}),
});

/** Every setting name, for "did you mean". */
const KNOWN_KEYS = [
  'app', 'base url', 'login page', 'home page', 'back and reload log out',
  'browser', 'use', 'show window', 'window size', 'block other sites', 'allow sites', 'test id attributes',
  'targets', 'write fallbacks', 'timeouts', 'step', 'first visit to an area', 'settle quiet time',
  'busy indicators', 'run', 'one at a time', 'reuse login across journeys', 'save a trace on failure',
  'applitools', 'enabled', 'mode', 'browsers', 'server url', 'team', 'platform', 'app name', 'app names', 'test names',
  'environment name', 'branch', 'match level', 'accessibility', 'save new tests', 'at once',
];

export interface LoadedConfig {
  config?: Config;
  /** The settings as plain text values, for ${...} lookups. */
  raw: unknown;
  problems: Problem[];
}

export function parseConfig(yaml: YamlFile): LoadedConfig {
  const problems: Problem[] = [...yaml.problems];
  const raw: unknown = hasErrors(problems) ? {} : yaml.document.toJS();
  if (hasErrors(problems)) return { raw, problems };
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    problems.push({ file: yaml.file, line: 1, severity: 'error', message: 'the settings file is empty or is not a list of settings.', hint: 'Run "autoexplore init" to get a starter file.' });
    return { raw: {}, problems };
  }

  const result = schema.safeParse(raw);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const path = issue.path.map((part) => (typeof part === 'number' ? part : String(part)));
      const name = path.filter((part) => typeof part === 'string').join(' > ');
      if (issue.code === 'unrecognized_keys') {
        for (const key of issue.keys) {
          problems.push({ file: yaml.file, line: yaml.lineOfKey(path, key), severity: 'error', message: `unknown setting "${key}".${didYouMean(key, KNOWN_KEYS)}` });
        }
      } else if (issue.code === 'invalid_type' && yaml.lineAt(path) === 0) {
        // Point at the section the setting belongs in, or at the top of the file.
        const section = path.slice(0, -1);
        const line = section.length === 0 ? 1 : yaml.lineOfKey(section.slice(0, -1), String(section[section.length - 1])) || yaml.lineAt(section);
        problems.push({ file: yaml.file, line, severity: 'error', message: `the setting "${name}" is missing.` });
      } else if (issue.code === 'invalid_type') {
        problems.push({ file: yaml.file, line: yaml.lineAt(path), severity: 'error', message: `the setting "${name}" is not written the way it is expected. See docs/ARCHITECTURE.md, section 15.` });
      } else {
        problems.push({ file: yaml.file, line: yaml.lineAt(path), severity: 'error', message: `setting "${name}": ${issue.message}.` });
      }
    }
    return { raw, problems };
  }

  const data = result.data;
  const config: Config = {
    app: {
      baseUrl: data.app['base url'],
      loginPage: data.app['login page'],
      homePage: data.app['home page'],
      backAndReloadLogOut: data.app['back and reload log out'],
    },
    browser: {
      use: data.browser.use,
      showWindow: data.browser['show window'],
      windowSize: data.browser['window size'],
      blockOtherSites: data.browser['block other sites'],
      allowSites: data.browser['allow sites'].map((host) => host.toLowerCase()),
    },
    testIdAttributes: data['test id attributes'],
    targets: { writeFallbacks: data.targets['write fallbacks'] },
    timeouts: { step: data.timeouts.step, firstVisit: data.timeouts['first visit to an area'], settleQuiet: data.timeouts['settle quiet time'] },
    busyIndicators: data['busy indicators'],
    run: { oneAtATime: data.run['one at a time'], reuseLogin: data.run['reuse login across journeys'], traceOnFailure: data.run['save a trace on failure'] },
    applitools: {
      enabled: data.applitools.enabled,
      mode: data.applitools.mode,
      browsers: data.applitools.browsers,
      serverUrl: data.applitools['server url'],
      team: data.applitools.team,
      platform: data.applitools.platform,
      appName: data.applitools['app name'],
      appNames: data.applitools['app names'],
      testNames: data.applitools['test names'],
      environmentName: data.applitools['environment name'],
      branch: data.applitools.branch,
      matchLevel: data.applitools['match level'],
      accessibility: data.applitools.accessibility,
      saveNewTests: data.applitools['save new tests'],
      atOnce: data.applitools['at once'],
    },
  };
  // One environment name for several browsers would mix their baselines (B-46).
  const applitools = config.applitools;
  if (applitools.environmentName !== '' && applitools.mode === 'ultrafast grid' && applitools.browsers.length > 1) {
    problems.push({
      file: yaml.file,
      line: yaml.lineAt(['applitools', 'environment name']),
      severity: 'error',
      message: 'setting "applitools > environment name" works only with one browser: each browser keeps its own baselines.',
      hint: 'Leave it empty to name each browser by its size, like chrome1440x900, or list one browser.',
    });
    return { raw, problems };
  }
  return { config, raw, problems };
}
