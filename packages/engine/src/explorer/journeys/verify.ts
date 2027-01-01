// Replaying a planned journey once from a fresh login, and reading the texts that tell which
// regions of a screen change (docs/ARCHITECTURE.md, 7.11 and 7.14). The journey is replayed
// through the runner's own steps, the way `autoexplore run` does it. At each snapshot the small
// texts of the screen are compared, as hashes, with the crawl's first visit.
import { createHash } from 'node:crypto';
import path from 'node:path';
import type { SessionMock } from '../../mocks/index.js';
import { asPageScript, DATE_OR_TIME, formatJourney, isNavigationNoise, LOGIN_FLOW, parseJourneyText, type JourneyFile, type Seed, type Workspace, type WrittenStep } from '../../core/index.js';
import type { JourneyRunner, Session } from '../../runner/index.js';
import { discoverMain } from '../actions/inpage.js';
import { observe } from '../graph/fingerprint.js';
import type { CrawlState } from '../graph/model.js';
import { offersOn, wordsOf, type Offers } from '../graph/offers.js';
import { lookAt } from '../look.js';
import { textsMain, type TextMark } from './inpage.js';
import type { PlannedJourney } from './plan.js';

const DISCOVER = asPageScript(discoverMain);
const TEXTS = asPageScript(textsMain);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type Texts = { __autoexploreTexts?: () => TextMark[] | null };

/** The small texts of the screen, as hashes. Null when the page scripts cannot be loaded. */
export async function readTexts(session: Session): Promise<TextMark[] | null> {
  for (let attempt = 0; ; attempt += 1) {
    const { page } = session.current;
    try {
      const read = (): TextMark[] | null => (window as unknown as Texts).__autoexploreTexts?.() ?? null;
      let marks = await page.evaluate(read);
      if (marks === null) {
        await page.evaluate(DISCOVER);
        await page.evaluate(TEXTS);
        marks = await page.evaluate(read);
      }
      return marks;
    } catch (error) {
      if (attempt >= 4 || !isNavigationNoise(error)) throw error;
      await sleep(400);
    }
  }
}

/** The hashes of a state's first visit, kept in the crawl state. */
export function textsOfVisit(marks: readonly TextMark[]): { texts: Record<string, string>; dated: string[] } {
  const texts: Record<string, string> = {};
  for (const mark of marks) texts[mark.target] = mark.hash;
  return { texts, dated: marks.filter((mark) => mark.dated).map((mark) => mark.target).sort() };
}

/** What a replay saw, for the mocks (docs/ARCHITECTURE.md, 18.5 and 18.6). */
export interface Replay {
  /** The API calls made until the login had finished, the home page's among them. */
  login: string[];
  /** The API calls made by the journey's own steps. */
  own: string[];
  /** At each snapshot reached: one hash of the texts on the screen, without dates and times. */
  looks: string[];
  /** What the screens offer to click: the page after the login, and each snapshot reached. */
  offers: Offers;
}

export type VerifyResult =
  /** `ignores`: for each snapshot step, the targets whose text changed. */
  | { ok: true; ignores: Map<number, string[]>; replay: Replay }
  /**
   * `at`: the step that could not be done, by its place in `steps`, or the login. The page is
   * left as it was then. `renamed`: it was not done, because its button has other words now.
   */
  | { ok: false; reason: string; at: 'login' | number; renamed?: true; replay: Replay };

export interface ReplayedJourney extends Pick<PlannedJourney, 'steps' | 'checkpoints'> {
  /**
   * True for a label the app itself shows on such a kind of element. With it, a replay with a
   * mock stops before a button that has other words now: "Block card" that became "Unblock card"
   * does another thing, although it stands in the same place (18.6).
   */
  isLabel?: (kind: string, label: string) => boolean;
}

/** Things that do what their words say. A link, a card or a row can show data. */
const DOES_WHAT_IT_SAYS = new Set(['button', 'icon button', 'tab', 'menu item']);

/** Replays one journey from a fresh login, with the app's own data or with a mock. */
export type Verifier = (journey: ReplayedJourney, mock?: SessionMock) => Promise<VerifyResult>;

/** One hash of every text the content of the screen shows. Dates and times differ from run to run, so they are left out. */
async function lookOf(session: Session): Promise<string> {
  type Region = { __autoexploreRegion?: () => { element: Element } | null };
  const text = await session.current.page.evaluate(() => {
    const element = (window as unknown as Region).__autoexploreRegion?.()?.element;
    return element instanceof HTMLElement ? element.innerText : '';
  });
  return createHash('sha1').update(text.replace(DATE_OR_TIME, '').replace(/\s+/g, ' ')).digest('hex').slice(0, 12);
}

export function makeVerifier(options: { workspace: Workspace; seed: Seed; session: Session; runner: JourneyRunner; crawl: CrawlState }): Verifier {
  const { workspace, seed, session, runner, crawl } = options;
  const mask = (text: string): string => workspace.values.mask(text);
  let count = 0;
  const stepsFile = (steps: WrittenStep[]): JourneyFile => {
    count += 1;
    const text = formatJourney({ kind: 'flow', title: 'Replay', use: [], steps });
    const parsed = parseJourneyText(text, path.join(workspace.paths.journeys, `verify-step-${count}.yaml`));
    if (!parsed.journey) throw new Error(`The replay could not write its steps:\n${text}`);
    return parsed.journey;
  };

  const replay = async (journey: ReplayedJourney, mock?: SessionMock): Promise<VerifyResult> => {
    const looks: string[] = [];
    const offers: Offers = {};
    /** Notes what the screen offers. One that cannot be read is left out: nothing new is found on it. */
    const noteOffers = async (): Promise<void> => {
      const seen = await lookAt(session, seed).catch(() => null);
      if (!seen) return;
      const here = offersOn(observe(seen.look, workspace.config.targets.writeFallbacks), seen.title, seed.doNotClick);
      for (const [place, found] of Object.entries(here)) offers[place] = [...(offers[place] ?? []), ...found];
    };
    let loginCalls: number | null = null;
    const seen = (): Replay => ({ login: Array.from(new Set(session.calls.slice(0, loginCalls ?? undefined))), own: loginCalls === null ? [] : Array.from(new Set(session.calls.slice(loginCalls))), looks, offers });
    const login = await runner.tryFlows([LOGIN_FLOW], true, mock);
    if (!login.ok) return { ok: false, at: 'login', reason: mask(`The login failed. ${login.failure.reason}: ${login.failure.message}`), replay: seen() };
    loginCalls = session.calls.length;
    await noteOffers();
    /** The words of the button a step would click, when they are no longer those of the step. */
    const otherWords = async (step: WrittenStep, isLabel: NonNullable<ReplayedJourney['isLabel']>): Promise<string | null> => {
      const [target] = step.targets;
      const now = await lookAt(session, seed).catch(() => null);
      if (!now || target === undefined) return null;
      const item = observe(now.look, workspace.config.targets.writeFallbacks).items.find((one) => one.targets.includes(target));
      if (!item || !DOES_WHAT_IT_SAYS.has(item.kind) || wordsOf(item.label) === wordsOf(step.name)) return null;
      return isLabel(item.kind, step.name) ? item.label : null;
    };
    /** Runs the steps from one place in the journey to another. Answers why, and at which step, it stopped. */
    const run = async (from: number, to = journey.steps.length): Promise<VerifyResult | null> => {
      let start = from;
      if (mock && journey.isLabel) {
        for (let index = from; index < to; index += 1) {
          const step = journey.steps[index] as WrittenStep;
          if (step.command !== 'click') continue;
          const failed = await runSteps(start, index);
          if (failed) return failed;
          start = index;
          const words = await otherWords(step, journey.isLabel);
          if (words !== null) return { ok: false, at: index, renamed: true, reason: mask(`"${step.name}" is "${words}" with it.`), replay: seen() };
        }
      }
      return runSteps(start, to);
    };
    const runSteps = async (from: number, to: number): Promise<VerifyResult | null> => {
      const steps = journey.steps.slice(from, to);
      if (steps.length === 0) return null;
      const file = stepsFile(steps);
      const result = await runner.trySteps(file, false);
      if (result.ok) return null;
      const { failure } = result;
      const at = failure.step.label ? ` at "${failure.step.label}"` : '';
      const stopped = Math.max(0, file.steps.findIndex((step) => step.line === failure.step.line));
      return { ok: false, at: from + stopped, reason: mask(`${failure.reason}${at}: ${failure.message}`), replay: seen() };
    };
    const ignores = new Map<number, string[]>();
    /** What changed at the last snapshot of each state, for the snapshot of its form filled in. */
    const onArrival = new Map<string, string[]>();
    let start = 0;
    for (const checkpoint of journey.checkpoints) {
      const failed = await run(start, checkpoint.step);
      if (failed) return failed;
      const marks = (await readTexts(session).catch(() => null)) ?? [];
      looks.push(await lookOf(session).catch(() => ''));
      await noteOffers();
      let changed: string[];
      if (checkpoint.filled) {
        // The crawl saw this form empty, so its texts are not compared with that visit (B-52).
        changed = Array.from(new Set([...marks.filter((mark) => mark.dated).map((mark) => mark.target), ...(onArrival.get(checkpoint.state) ?? [])]));
      } else {
        const before = checkpoint.texts ?? crawl.states[checkpoint.state]?.texts ?? {};
        changed = marks.filter((mark) => mark.dated || (before[mark.target] !== undefined && before[mark.target] !== mark.hash)).map((mark) => mark.target);
        onArrival.set(checkpoint.state, changed);
      }
      ignores.set(checkpoint.step, changed);
      start = checkpoint.step + 1;
    }
    const failed = await run(start);
    if (failed) return failed;
    return { ok: true, ignores, replay: seen() };
  };

  return async (journey, mock) => {
    session.recordCalls = true;
    try {
      return await replay(journey, mock);
    } finally {
      session.recordCalls = false;
    }
  };
}
