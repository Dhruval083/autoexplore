// Every name a check carries in Applitools, worked out from the journey and the config, to the
// team's standard (docs/ARCHITECTURE.md, section 12; DECISIONS B-46). No SDK here, so all of it
// is unit-tested.
import path from 'node:path';
import { isApplitoolsDevice, playsOf, type ApplitoolsBrowser, type Config } from '../../core/index.js';
import type { EyesBrowserInfo } from './sdk.js';

type ApplitoolsConfig = Config['applitools'];

/** Words of a text: runs of letters and digits. */
function words(text: string): string[] {
  return text.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');
}

/**
 * camelCase, the way the standard writes test names: `Transfer result (PayNow)` becomes
 * `transferResultPayNow`. The first word is lower case (`OTP` becomes `otp`, `PayNow` becomes
 * `payNow`); every other word starts with a capital and keeps the rest as written.
 */
export function camelName(text: string, fallback: string): string {
  const parts = words(text);
  if (parts.length === 0) return fallback;
  return parts
    .map((word, index) => {
      if (index > 0) return word.charAt(0).toUpperCase() + word.slice(1);
      return word === word.toUpperCase() ? word.toLowerCase() : word.charAt(0).toLowerCase() + word.slice(1);
    })
    .join('');
}

/** `Pay to cards – happy (PayNow)` and `Web` become `Pay_to_cards_happy_PayNow_Web`. */
export function batchName(title: string, platform: string): string {
  const flow = words(title).join('_') || 'Journey';
  return `${flow}_${platform}`;
}

/**
 * The part a run's batch name gets for an area with `batch split: area` (B-60): the area
 * folder's words in camelCase, so `pay-and-transfer` gives `payAndTransfer`.
 */
export function batchAreaPart(area: string): string {
  return camelName(area, area);
}

/**
 * The properties of every test: `Platform` and `Application Name`, then the config's `tags`
 * in order. A tag named like a built-in property (any case) replaces it (B-53).
 */
export function testProperties(app: string, config: Pick<ApplitoolsConfig, 'platform' | 'tags'>): Array<{ name: string; value: string }> {
  const tags = Object.entries(config.tags).map(([name, value]) => ({ name, value }));
  const taken = new Set(tags.map((tag) => tag.name.toLowerCase()));
  const builtIn = [
    { name: 'Platform', value: config.platform },
    { name: 'Application Name', value: app },
  ].filter((property) => !taken.has(property.name.toLowerCase()));
  return [...builtIn, ...tags];
}

/** How an area is compared: `Pay & transfer`, `pay-and-transfer` and `pay-transfer` are the same area. */
function areaKey(text: string): string {
  return text
    .replace(/\([^)]*\)/g, ' ')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '' && word !== 'and')
    .join('');
}

/**
 * The journey's area: the first folder under `journeys/generated/` or `journeys/manual/`.
 * `null` for a journey that sits directly in one of them, or anywhere else.
 */
export function areaFolder(journeyFile: string, journeysRoot: string): string | null {
  const relative = path.relative(journeysRoot, journeyFile).split(path.sep);
  if (relative.length < 3) return null;
  const [top, area] = relative;
  if ((top !== 'generated' && top !== 'manual') || !area || area.startsWith('_')) return null;
  return area;
}

/**
 * The application name: the area looked up in `app names`, else the area's words in camelCase,
 * else (outside an area) `app name`.
 */
export function applicationName(area: string | null, config: Pick<ApplitoolsConfig, 'appName' | 'appNames'>): string {
  if (area === null) return config.appName;
  const wanted = areaKey(area);
  for (const [label, name] of Object.entries(config.appNames)) {
    if (areaKey(label) === wanted) return name;
  }
  return camelName(area, config.appName);
}

/**
 * `chrome 1440 x 900` becomes `chrome1440x900`, and `iPhone XS portrait` becomes
 * `iPhoneXS_portrait` (B-54), unless the config names the environment.
 */
export function environmentName(browser: ApplitoolsBrowser, configured: string): string {
  if (configured !== '') return configured;
  if (isApplitoolsDevice(browser)) return `${words(browser.device).join('')}_${browser.orientation}`;
  return `${browser.name}${browser.width}x${browser.height}`;
}

/** The browsers a check is drawn in: the configured list in the Ultrafast Grid, the laptop's browser in classic. */
export function checkBrowsers(config: Pick<Config, 'applitools' | 'browser'>): ApplitoolsBrowser[] {
  if (config.applitools.mode === 'ultrafast grid') return config.applitools.browsers;
  // Classic takes the picture in the laptop's own browser: Chromium or Chrome, at the window size.
  return [{ name: 'chrome', ...config.browser.windowSize }];
}

/** Journeys whose Applitools tests would get the same names, and so share one baseline each. */
export interface SharedTestNames {
  /** The title as the first of them writes it. */
  title: string;
  /** Their files, in the order given. */
  files: string[];
}

/**
 * Journeys whose Applitools tests get the same names (B-58): the same application name and
 * the same title in camelCase, so a picture of one is compared with the other's baseline.
 * None when test names are the screen's alone, where a shared baseline is the point.
 */
export function sharedTestNames(
  journeys: ReadonlyArray<{ id: string; file: string; title: string; runWith?: string[] }>,
  journeysRoot: string,
  config: Pick<ApplitoolsConfig, 'appName' | 'appNames' | 'testNames'>,
): SharedTestNames[] {
  if (config.testNames === 'screen only') return [];
  const groups = new Map<string, SharedTestNames>();
  for (const journey of journeys) {
    const title = journey.title || journey.id;
    const { withDefault, mocks } = playsOf(journey);
    // Two journeys share names only where both are played with the same data (18.4).
    for (const data of [...(withDefault ? [''] : []), ...mocks.map((mock) => camelName(mock, 'mock'))]) {
      const key = `${applicationName(areaFolder(journey.file, journeysRoot), config)}\u0000${camelName(title, 'journey')}\u0000${data}`;
      const group = groups.get(key) ?? { title, files: [] };
      group.files.push(journey.file);
      groups.set(key, group);
    }
  }
  const shared = new Map([...groups.values()].filter((group) => group.files.length > 1).map((group) => [group.files.join('\u0000'), group]));
  return [...shared.values()];
}

/** What `lint` and `run` say about journeys that share their Applitools test names (B-58). */
export function sharedTestNamesWarning(group: SharedTestNames, shown: (file: string) => string): string {
  return (
    `${group.files.map(shown).join(' and ')} have the same title, "${group.title}", so their Applitools tests get the same names and their pictures are compared with one baseline. ` +
    'Give each its own title: copy a generated journey to the same place under journeys/manual/ and change the title there, or delete the generated file and explore again to have it named anew.'
  );
}

/** Gives each snapshot of one run of a journey its test name, with 2, 3 … for a repeat. */
export class TestNames {
  private readonly used = new Map<string, number>();
  private readonly given = new Set<string>();

  constructor(
    private readonly journeyTitle: string,
    private readonly style: ApplitoolsConfig['testNames'],
    /** The mock of this play: its name ends every test name, so it has baselines of its own (18.4). */
    private readonly mock?: string,
  ) {}

  next(snapshot: string): string {
    const screen = camelName(snapshot, 'screen');
    const base = this.style === 'screen only' ? screen : `${camelName(this.journeyTitle, 'journey')}_${screen}`;
    let count = this.used.get(base) ?? 0;
    let name: string;
    do {
      count += 1;
      name = count === 1 ? base : `${base}${count}`;
    } while (this.given.has(name));
    this.used.set(base, count);
    this.given.add(name);
    return this.mock === undefined ? name : `${name}_${camelName(this.mock, 'mock')}`;
  }
}

/** The Ultrafast Grid's own word for a browser. */
export function gridBrowserName(name: string): 'chrome' | 'firefox' | 'safari' | 'edgechromium' {
  if (name === 'edge') return 'edgechromium';
  if (name === 'firefox' || name === 'safari') return name;
  return 'chrome';
}

/** What the grid is asked to draw in: a desktop browser at its size, or a device in Chrome (B-54). */
export function gridBrowserInfo(browser: ApplitoolsBrowser): EyesBrowserInfo {
  if (isApplitoolsDevice(browser)) return { chromeEmulationInfo: { deviceName: browser.device, screenOrientation: browser.orientation } };
  return { name: gridBrowserName(browser.name), width: browser.width, height: browser.height };
}
