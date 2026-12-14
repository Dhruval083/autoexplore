// The part of Applitools' Playwright package the provider uses, behind a small interface, so the
// provider can be checked with a stand-in that records what it was asked to send
// (e2e/habits/applitools.ts). The package is loaded only when a run uploads (B-46).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { ElementHandle, Page } from 'playwright';
import type * as Applitools from '@applitools/eyes-playwright';

/** What one Applitools test is opened with. A subset of the package's own configuration. */
export interface EyesConfiguration {
  apiKey: string;
  serverUrl: string;
  proxy?: { url: string };
  appName: string;
  testName: string;
  batch: { id: string; name: string; sequenceName: string; startedAt: string };
  baselineEnvName: string;
  branchName?: string;
  matchLevel: 'Strict' | 'Layout' | 'Content' | 'IgnoreColors' | 'Exact' | 'Dynamic';
  saveNewTests: boolean;
  accessibilityValidation?: { level: 'AA' | 'AAA'; guidelinesVersion: 'WCAG_2_0' | 'WCAG_2_1' };
  properties: Array<{ name: string; value: string }>;
  /** Ultrafast Grid only: the browser, or the phone or tablet (B-54), Applitools draws the page in. */
  browsersInfo?: EyesBrowserInfo[];
}

/** A desktop browser at a size, or a device drawn in Chrome set up as that device. */
export type EyesBrowserInfo =
  | { name: 'chrome' | 'firefox' | 'safari' | 'edgechromium'; width: number; height: number }
  | { chromeEmulationInfo: { deviceName: string; screenOrientation: 'portrait' | 'landscape' } };

export interface EyesCheck {
  name: string;
  fully: boolean;
  matchLevel: EyesConfiguration['matchLevel'];
  ignoreRegions: Array<ElementHandle<Element>>;
}

export interface EyesTestResult {
  status?: string;
  isNew?: boolean;
  isDifferent?: boolean;
  isAborted?: boolean;
  url?: string;
  accessibilityStatus?: { status?: string };
}

export interface EyesTest {
  open(page: Page): Promise<unknown>;
  check(settings: EyesCheck): Promise<unknown>;
  closeAsync(): Promise<void>;
  abortAsync(): Promise<void>;
  /** Waits until Applitools has the result. Never throws for a visual difference. */
  getResults(throwErr: false): Promise<EyesTestResult[]>;
}

export interface EyesRunner {
  /** Waits for every test of the run and closes their batches. */
  getAllTestResults(throwErr: false): Promise<unknown>;
}

export interface EyesSdk {
  version: string;
  makeRunner(mode: 'ultrafast grid' | 'classic', atOnce: number): EyesRunner;
  makeTest(runner: EyesRunner, configuration: EyesConfiguration): EyesTest;
  /** Asks the server for the account's settings: proves the key, the server and the proxy. Makes no test. */
  checkAccount(server: { serverUrl: string; apiKey: string; proxyUrl?: string }): Promise<void>;
}

/**
 * The package spells each device name as a type of its own. The config accepts only names from
 * its list (core/config/devices.ts, kept equal to the package's by test/applitools.test.ts).
 */
function packageBrowserInfo(info: EyesBrowserInfo): Applitools.DesktopBrowserInfo | Applitools.ChromeEmulationInfo {
  if (!('chromeEmulationInfo' in info)) return info;
  const { deviceName, screenOrientation } = info.chromeEmulationInfo;
  return { chromeEmulationInfo: { deviceName: deviceName as Applitools.DeviceNamePlain, screenOrientation } };
}

/** Thrown when the package is not installed. */
export class SdkMissing extends Error {}

/** The installed `@applitools/eyes-playwright`. */
export function loadEyesSdk(): EyesSdk {
  const require = createRequire(import.meta.url);
  let main: string;
  try {
    main = require.resolve('@applitools/eyes-playwright');
  } catch {
    throw new SdkMissing('the Applitools package (@applitools/eyes-playwright) is not installed. Run "npm install" in the AutoExplore folder.');
  }
  const eyes = require(main) as typeof Applitools;
  const manifest = JSON.parse(readFileSync(path.resolve(path.dirname(main), '..', 'package.json'), 'utf8')) as { version?: string };
  // The account check comes from the package's own core, the same code the uploads go through.
  const core = createRequire(main)('@applitools/core') as {
    makeCore: () => { getAccountInfo(options: { settings: { eyesServerUrl: string; apiKey: string; proxy?: { url: string } } }): Promise<unknown> };
  };
  return {
    version: manifest.version ?? 'unknown',
    makeRunner: (mode, atOnce) => (mode === 'classic' ? new eyes.ClassicRunner() : new eyes.VisualGridRunner({ testConcurrency: atOnce })),
    makeTest: (runner, configuration) => {
      const test = new eyes.Eyes(runner as Applitools.EyesRunner, { ...configuration, browsersInfo: configuration.browsersInfo?.map(packageBrowserInfo) });
      return {
        open: (page) => test.open(page),
        check: (settings) => test.check(settings),
        closeAsync: () => test.closeAsync(),
        abortAsync: () => test.abortAsync(),
        getResults: async (throwErr) => (await test.getResults(throwErr)).map((result) => ({
          status: result.status,
          isNew: result.isNew,
          isDifferent: result.isDifferent,
          isAborted: result.isAborted,
          url: result.url,
          accessibilityStatus: result.accessibilityStatus ? { status: result.accessibilityStatus.status } : undefined,
        })),
      };
    },
    checkAccount: async ({ serverUrl, apiKey, proxyUrl }) => {
      await core.makeCore().getAccountInfo({ settings: { eyesServerUrl: serverUrl, apiKey, ...(proxyUrl ? { proxy: { url: proxyUrl } } : {}) } });
    },
  };
}
