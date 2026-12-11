// Replaying a planned journey once from a fresh login, and reading the texts that tell which
// regions of a screen change (docs/ARCHITECTURE.md, 7.11 and 7.14). The journey is replayed
// through the runner's own steps, the way `autoexplore run` does it. At each snapshot the small
// texts of the screen are compared, as hashes, with the crawl's first visit.
import path from 'node:path';
import { asPageScript, formatJourney, isNavigationNoise, LOGIN_FLOW, parseJourneyText, type JourneyFile, type Workspace, type WrittenStep } from '../../core/index.js';
import type { JourneyRunner, Session } from '../../runner/index.js';
import { discoverMain } from '../actions/inpage.js';
import type { CrawlState } from '../graph/model.js';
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

export type VerifyResult = { ok: true; ignores: Map<number, string[]> } | { ok: false; reason: string };

/** Replays one planned journey; gives, for each snapshot step, the targets whose text changed. */
export type Verifier = (journey: PlannedJourney) => Promise<VerifyResult>;

export function makeVerifier(options: { workspace: Workspace; session: Session; runner: JourneyRunner; crawl: CrawlState }): Verifier {
  const { workspace, session, runner, crawl } = options;
  const mask = (text: string): string => workspace.values.mask(text);
  let count = 0;
  const stepsFile = (steps: WrittenStep[]): JourneyFile => {
    count += 1;
    const text = formatJourney({ kind: 'flow', title: 'Replay', use: [], steps });
    const parsed = parseJourneyText(text, path.join(workspace.paths.journeys, `verify-step-${count}.yaml`));
    if (!parsed.journey) throw new Error(`The replay could not write its steps:\n${text}`);
    return parsed.journey;
  };

  return async (journey) => {
    const login = await runner.tryFlows([LOGIN_FLOW], true);
    if (!login.ok) return { ok: false, reason: mask(`The login failed. ${login.failure.reason}: ${login.failure.message}`) };
    const run = async (steps: WrittenStep[]): Promise<string | null> => {
      if (steps.length === 0) return null;
      const result = await runner.trySteps(stepsFile(steps), false);
      if (result.ok) return null;
      const { failure } = result;
      const at = failure.step.label ? ` at "${failure.step.label}"` : '';
      return mask(`${failure.reason}${at}: ${failure.message}`);
    };
    const ignores = new Map<number, string[]>();
    /** What changed at the last snapshot of each state, for the snapshot of its form filled in. */
    const onArrival = new Map<string, string[]>();
    let start = 0;
    for (const checkpoint of journey.checkpoints) {
      const failed = await run(journey.steps.slice(start, checkpoint.step));
      if (failed) return { ok: false, reason: failed };
      const marks = (await readTexts(session).catch(() => null)) ?? [];
      let changed: string[];
      if (checkpoint.filled) {
        // The crawl saw this form empty, so its texts are not compared with that visit (B-52).
        changed = Array.from(new Set([...marks.filter((mark) => mark.dated).map((mark) => mark.target), ...(onArrival.get(checkpoint.state) ?? [])]));
      } else {
        const before = crawl.states[checkpoint.state]?.texts ?? {};
        changed = marks.filter((mark) => mark.dated || (before[mark.target] !== undefined && before[mark.target] !== mark.hash)).map((mark) => mark.target);
        onArrival.set(checkpoint.state, changed);
      }
      ignores.set(checkpoint.step, changed);
      start = checkpoint.step + 1;
    }
    const failed = await run(journey.steps.slice(start));
    if (failed) return { ok: false, reason: failed };
    return { ok: true, ignores };
  };
}
