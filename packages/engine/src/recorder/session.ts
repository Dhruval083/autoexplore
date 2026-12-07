// One recording: puts the listener into the page, collects its messages, and hands back the
// steps when the person is done (docs/ARCHITECTURE.md, section 9). It works on a page that
// someone else opened and brought to its starting point, so it needs nothing but the core.
import type { BrowserContext, Page } from 'playwright';
import { asPageScript, isNavigationNoise, type InPage, type ScreenFacts, type WrittenStep } from '../core/index.js';
import type { RecorderEvent } from './events.js';
import { RECORD_BINDING, recorderMain } from './inpage.js';
import { StepBuilder, type MissingSecret, type StepBuilderOptions } from './steps.js';

export interface RecordingOptions extends StepBuilderOptions {
  context: BrowserContext;
  page: Page;
  inpage: InPage;
  /**
   * True when the steps should begin with `on screen` for the screen the recording starts
   * on. False when that screen is already checked by the steps before, or when the flow
   * being recorded may be run from any screen.
   */
  nameFirstScreen: boolean;
}

export interface RecordingResult {
  steps: WrittenStep[];
  /** Passwords that were typed and are in no secrets file. */
  missingSecrets: MissingSecret[];
  /** True when the person did something, apart from arriving on screens. */
  hasActions: boolean;
}

export class Recording {
  /** Resolves when the person closes the page or the browser. */
  readonly closed: Promise<void>;
  private readonly builder: StepBuilder;
  private readonly page: Page;
  private readonly inpage: InPage;
  private stopped = false;

  private constructor(options: RecordingOptions) {
    this.builder = new StepBuilder(options);
    this.page = options.page;
    this.inpage = options.inpage;
    this.closed = new Promise((resolve) => {
      options.page.once('close', () => resolve());
      options.context.once('close', () => resolve());
    });
  }

  private async screen(): Promise<ScreenFacts | undefined> {
    if (this.page.isClosed()) return undefined;
    try {
      return await this.inpage.call('screen');
    } catch (error) {
      if (isNavigationNoise(error)) return undefined;
      throw error;
    }
  }

  static async start(options: RecordingOptions): Promise<Recording> {
    const recording = new Recording(options);
    const first = await recording.screen();
    if (first) {
      if (options.nameFirstScreen) recording.builder.push({ type: 'screen', screen: first });
      else recording.builder.startOn(first);
    }
    await options.context.exposeBinding(RECORD_BINDING, (source, event: RecorderEvent) => {
      // Only the window the recording started in is recorded. A link may open another tab:
      // what the person does there is not part of the journey (new tabs are not followed yet).
      if (!recording.stopped && source.page === options.page) recording.builder.push(event);
    });
    const script = asPageScript(recorderMain);
    // For every page loaded from now on, and for the one that is already open.
    await options.context.addInitScript({ content: script });
    await options.page.evaluate(script);
    return recording;
  }

  /** Ends the recording. Works after the window was closed too: the steps heard so far are kept. */
  async stop(): Promise<RecordingResult> {
    if (!this.page.isClosed()) {
      await this.page
        .evaluate(() => (window as unknown as { __autoexploreRecorder?: { flush(): void } }).__autoexploreRecorder?.flush())
        .catch(() => undefined);
    }
    const last = await this.screen().catch(() => undefined);
    this.stopped = true;
    const steps = this.builder.finish(last);
    return { steps, missingSecrets: this.builder.missingSecrets, hasActions: this.builder.hasActions };
  }
}
