// The Applitools provider (docs/ARCHITECTURE.md, section 12; DECISIONS B-46). Every picture is
// saved locally first; then, for a `snapshot` in a journey, one Applitools test per browser or
// device in the config (B-54) is opened, checked and closed without waiting. One batch per journey, or one for the run when the config
// names it (B-53). The results are collected at the
// end of the run, or before a pause. An upload error never fails a journey: it is a remark;
// after an error that would repeat on every picture, nothing more is sent in the run.
import { randomUUID } from 'node:crypto';
import type { ApplitoolsBrowser, Config, VisualRecord, VisualResult } from '../../core/index.js';
import { LocalScreenshots } from '../local.js';
import type { CaptureJourney, CaptureOutcome, CaptureRequest, VisualProvider } from '../provider.js';
import { ensureKerberos, kerberosLoadProblem, kerberosLoads } from './kerberos.js';
import { applicationName, areaFolder, batchAreaPart, batchName, checkBrowsers, environmentName, gridBrowserInfo, TestNames, testProperties } from './names.js';
import { loadEyesSdk, type EyesConfiguration, type EyesRunner, type EyesSdk, type EyesTestResult } from './sdk.js';
import { applitoolsSettings, exportProxyAuth, redactor, type ApplitoolsSettings, type SettingsSources } from './settings.js';

export interface ApplitoolsOptions {
  config: Config;
  workspaceRoot: string;
  /** The workspace's journeys folder: the area is the first folder under generated/ or manual/. */
  journeysRoot: string;
  log: (line: string) => void;
  /** A stand-in for the package, for checks. */
  sdk?: () => EyesSdk;
  sources?: SettingsSources;
  /** Sets up Kerberos; returns why it cannot, or null. A stand-in for checks. */
  kerberos?: (log: (line: string) => void) => string | null;
  /** How long the end of the run waits for results. */
  resultWaitMs?: number;
}

/** After this many upload errors in a row the run stops sending. */
const ERRORS_BEFORE_STOP = 3;
const RESULT_WAIT_MS = 30 * 60_000;

/** Errors that come back for every picture: nothing more is sent after one of them. */
const REPEATS =
  /api ?key|unauthori[sz]ed|\b401\b|\b403\b|forbidden|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|getaddrinfo|proxy|kerberos|negotiate|certificate|self[- ]signed|not installed/i;

export function firstLine(error: unknown): string {
  const text = (error instanceof Error ? error.message : String(error)).split('\n')[0]?.trim() ?? '';
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

/** What one Applitools result means for the report. */
export function outcomeOf(result: EyesTestResult, saveNewTests: boolean): Pick<VisualResult, 'outcome' | 'accessibilityFailed' | 'url'> {
  const outcome: VisualResult['outcome'] = result.isAborted
    ? 'not sent'
    : result.isNew
      ? saveNewTests
        ? 'new baseline'
        : 'new, not saved'
      : result.isDifferent || result.status === 'Unresolved' || result.status === 'Failed'
        ? 'different'
        : 'matched';
  return {
    outcome,
    ...(result.accessibilityStatus?.status === 'Failed' ? { accessibilityFailed: true } : {}),
    ...(result.url ? { url: result.url } : {}),
  };
}

interface Ready {
  sdk: EyesSdk;
  runner: EyesRunner;
  settings: ApplitoolsSettings & { apiKey: string };
}

interface JourneyBatch {
  app: string;
  batch: EyesConfiguration['batch'];
  names: TestNames;
}

type Base = Omit<VisualResult, 'outcome'>;

export class ApplitoolsScreenshots implements VisualProvider {
  readonly name = 'Applitools';
  private readonly local = new LocalScreenshots();
  private ready?: Promise<Ready>;
  /** Why nothing more is sent in this run. */
  private stopped?: string;
  private errorsInARow = 0;
  private readonly batches = new Map<string, JourneyBatch>();
  /** The one batch of the whole run, when the config names it (`batch name`, B-53). */
  private runBatch?: EyesConfiguration['batch'];
  /** With `batch split`: the run's batch of each area or application (B-59, B-60). */
  private readonly splitBatches = new Map<string, EyesConfiguration['batch']>();
  private results: VisualResult[] = [];
  private pending: Array<{ base: Base; result: Promise<VisualResult[]> }> = [];
  /** Hides the key and the addresses from the environment in any error text. */
  private redact: (text: string) => string = (text) => text;

  constructor(private readonly options: ApplitoolsOptions) {}

  private get settings(): Config['applitools'] {
    return this.options.config.applitools;
  }

  async capture(request: CaptureRequest): Promise<CaptureOutcome | void> {
    await this.local.capture(request);
    if (!request.upload || !request.journey || this.stopped) return;
    const journey = this.batchOf(request.journey);
    const test = journey.names.next(request.name);
    let ready: Ready;
    try {
      ready = await this.prepare();
    } catch (error) {
      this.stop(this.redact(firstLine(error)));
      return { remark: `The visual check "${request.name}" was not sent to Applitools: ${this.stopped}` };
    }

    const handles = [];
    for (const ref of request.ignore) {
      const handle = await request.inpage.handle(ref).catch(() => null);
      if (handle) handles.push(handle);
    }
    try {
      for (const browser of checkBrowsers(this.options.config)) {
        const environment = environmentName(browser, this.settings.environmentName);
        const base: Base = { journey: request.journey.id, snapshot: request.name, test, app: journey.app, environment };
        const eyes = ready.sdk.makeTest(ready.runner, this.configuration(ready, journey, test, environment, browser));
        try {
          await eyes.open(request.inpage.page);
          await eyes.check({ name: request.name, fully: true, matchLevel: this.settings.matchLevel, ignoreRegions: handles });
          await eyes.closeAsync();
          this.errorsInARow = 0;
        } catch (error) {
          await eyes.abortAsync().catch(() => undefined);
          const raw = firstLine(error);
          const reason = this.redact(raw);
          this.results.push({ ...base, outcome: 'not sent', note: reason });
          this.errorsInARow += 1;
          if (REPEATS.test(raw) || this.errorsInARow >= ERRORS_BEFORE_STOP) this.stop(reason);
          return { remark: `The visual check "${request.name}" could not be sent to Applitools: ${reason}` };
        }
        // The result is asked for at once and kept as a promise; the run does not wait for it.
        const result = eyes
          .getResults(false)
          .then((list) => (list.length > 0 ? list : [{ isAborted: true }]).map((one) => ({ ...base, ...outcomeOf(one, this.settings.saveNewTests) })))
          .catch((error: unknown) => [{ ...base, outcome: 'not sent' as const, note: `no result came back: ${this.redact(firstLine(error))}` }]);
        this.pending.push({ base, result });
      }
    } finally {
      await Promise.all(handles.map((handle) => handle.dispose().catch(() => undefined)));
    }
  }

  async finish(): Promise<VisualRecord> {
    const pending = this.pending;
    this.pending = [];
    const slots: Array<VisualResult[] | undefined> = pending.map(() => undefined);
    if (pending.length > 0) {
      const { log } = this.options;
      log(`Waiting for Applitools to finish ${pending.length} visual check${pending.length === 1 ? '' : 's'}.`);
      let done = 0;
      const all = Promise.all(
        pending.map((entry, index) =>
          entry.result.then((list) => {
            slots[index] = list;
            done += 1;
          }),
        ),
      );
      let timer: NodeJS.Timeout | undefined;
      const limit = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, this.options.resultWaitMs ?? RESULT_WAIT_MS);
      });
      const ticker = setInterval(() => log(`Still waiting for Applitools: ${done} of ${pending.length} results are in.`), 30_000);
      await Promise.race([all, limit]);
      clearTimeout(timer);
      clearInterval(ticker);
    }
    pending.forEach((entry, index) => {
      this.results.push(...(slots[index] ?? [{ ...entry.base, outcome: 'not sent' as const, note: 'no result came back in time; the batch in Applitools shows it' }]));
    });
    // Closes the run's batches. The results are already in, so this does not wait long.
    if (this.ready) {
      const ready = await this.ready.catch(() => undefined);
      if (ready && pending.length > 0) {
        await Promise.race([ready.runner.getAllTestResults(false).catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 60_000))]);
      }
    }
    const results = this.results;
    this.results = [];
    return { provider: this.name, ...(this.stopped ? { note: `Applitools uploads stopped in this run: ${this.stopped}` } : {}), results };
  }

  private stop(reason: string): void {
    if (this.stopped) return;
    this.stopped = reason;
    this.options.log(`Applitools: nothing more is sent in this run. ${reason}`);
  }

  private batchOf(journey: CaptureJourney): JourneyBatch {
    const key = `${journey.id}@${journey.startedAt}`;
    let found = this.batches.get(key);
    if (!found) {
      const area = areaFolder(journey.file, this.options.journeysRoot);
      const app = applicationName(area, this.settings);
      const named = this.settings.batchName;
      const split = this.settings.batchSplit;
      let shared: EyesConfiguration['batch'] | undefined;
      if (named !== '' && split !== 'no') {
        // A batch name and one batch per application, `<batch name>_<application name>` (B-59), or per
        // area, `<batch name>_<area>` (B-60). A journey outside an area folder: the batch name alone.
        const part = split === 'application' ? app : area === null ? null : batchAreaPart(area);
        const key = part ?? '';
        shared = this.splitBatches.get(key);
        if (!shared) {
          shared = {
            id: randomUUID(),
            name: part === null ? named : `${named}_${part}`,
            sequenceName: `autoExplore_${part ?? this.settings.platform}`,
            startedAt: journey.startedAt,
          };
          this.splitBatches.set(key, shared);
        }
      } else if (named !== '') {
        // A batch name in the config: every journey of the run in one batch of that name (B-53).
        this.runBatch ??= { id: randomUUID(), name: named, sequenceName: `autoExplore_${this.settings.platform}`, startedAt: journey.startedAt };
        shared = this.runBatch;
      }
      found = {
        app,
        batch: shared ?? { id: randomUUID(), name: batchName([journey.title || journey.id, journey.mock ?? ''].join(' '), this.settings.platform), sequenceName: `autoExplore_${app}`, startedAt: journey.startedAt },
        names: new TestNames(journey.title || journey.id, this.settings.testNames, journey.mock),
      };
      this.batches.set(key, found);
    }
    return found;
  }

  private configuration(ready: Ready, journey: JourneyBatch, testName: string, environment: string, browser: ApplitoolsBrowser): EyesConfiguration {
    const settings = this.settings;
    return {
      apiKey: ready.settings.apiKey,
      serverUrl: ready.settings.serverUrl,
      ...(ready.settings.proxyUrl ? { proxy: { url: ready.settings.proxyUrl } } : {}),
      appName: journey.app,
      testName,
      batch: journey.batch,
      baselineEnvName: environment,
      ...(settings.branch !== '' ? { branchName: settings.branch } : {}),
      matchLevel: settings.matchLevel,
      saveNewTests: settings.saveNewTests,
      ...(settings.accessibility ? { accessibilityValidation: settings.accessibility } : {}),
      properties: testProperties(journey.app, settings),
      ...(settings.mode === 'ultrafast grid' ? { browsersInfo: [gridBrowserInfo(browser)] } : {}),
    };
  }

  private prepare(): Promise<Ready> {
    this.ready ??= this.load();
    return this.ready;
  }

  /** Done once, before the first upload of the run. Every error here repeats, so it stops the uploads. */
  private async load(): Promise<Ready> {
    const { config, workspaceRoot, log } = this.options;
    const settings = applitoolsSettings(config.applitools, workspaceRoot, this.options.sources);
    this.redact = redactor(settings);
    if (!settings.apiKey) {
      throw new Error(`no Applitools key was found. Set APPLITOOLS_API_KEY in the terminal or in a .env file next to the config, or add "machine applitools.${config.applitools.team}" to ~/.netrc.`);
    }
    if (settings.negotiate) {
      exportProxyAuth(settings, this.options.sources?.env);
      const problem = (
        this.options.kerberos ??
        ((say) => {
          const why = ensureKerberos(say);
          if (why) return why;
          // Loaded once here, so a refusal by macOS is reported with its fix, not as a failed upload (B-47).
          const loadError = kerberosLoads();
          return loadError ? kerberosLoadProblem(loadError, process.platform === 'darwin' && process.arch === 'arm64') : null;
        })
      )(log);
      if (problem) throw new Error(problem);
    }
    const sdk = (this.options.sdk ?? loadEyesSdk)();
    try {
      await sdk.checkAccount({ serverUrl: settings.serverUrl, apiKey: settings.apiKey, ...(settings.proxyUrl ? { proxyUrl: settings.proxyUrl } : {}) });
    } catch (error) {
      throw new Error(`Applitools could not be reached with this key (${this.redact(firstLine(error))}). "autoexplore doctor" checks the key, the server and the proxy.`, { cause: error });
    }
    const runner = sdk.makeRunner(config.applitools.mode, config.applitools.atOnce);
    const proxy = settings.proxyUrl ? `, through the proxy from ${settings.proxyFrom}${settings.negotiate ? ' with a Kerberos login' : ''}` : '';
    log(`Visual checks go to Applitools (${config.applitools.mode}, team ${config.applitools.team}; the key from ${settings.keyFrom}, the server from ${settings.serverFrom}${proxy}).`);
    return { sdk, runner, settings: { ...settings, apiKey: settings.apiKey } };
  }
}
