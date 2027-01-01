// The journeys of what a mock brought (docs/ARCHITECTURE.md, 18.6): named after the journey
// they started from and the new thing they click, replayed once with the mock, and written
// next to that journey.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { formatJourney, LOGIN_FLOW, parseJourneyText, readJourneyFile, type WorkspacePaths, type WrittenStep } from '../../core/index.js';
import type { SessionMock } from '../../mocks/index.js';
import { ERROR_KIND_WORDS, pathText, samePath, type CrawlState } from '../graph/model.js';
import { offerOf, placeOf } from '../graph/offers.js';
import { planFound, slug, type Checkpoint, type FoundJourney } from '../journeys/plan.js';
import type { Verifier } from '../journeys/verify.js';
import { ERRORS, UNVERIFIED, whereWaysSplit } from '../journeys/write.js';
import { isMove } from './explore.js';
import { thingId } from './known.js';
import { stepsKey } from './state.js';

/** The journey the exploring started from. */
export interface FoundFrom {
  /** Relative to journeys/generated/. */
  file: string;
  title: string;
  tags: string[];
}

export interface WriteFoundOptions {
  paths: WorkspacePaths;
  crawl: CrawlState;
  mock: SessionMock;
  from: FoundFrom;
  /** Ids of the new things on the screens of the journey itself. */
  fresh: readonly string[];
  /** The files of an earlier time, by signature. A journey keeps its file. */
  files: Readonly<Record<string, string>>;
  verify: Verifier;
  /** How often the mock's call was made in the replay just done. */
  mockUsed: () => number;
  mask: (text: string) => string;
  log: (line: string) => void;
  /** False once the time is up or Ctrl+C was pressed: what is left is written the next time. */
  goOn: () => boolean;
}

export interface Found {
  /** By signature, relative to journeys/generated/ (for one that did not pass, without _unverified/ or _errors/). */
  files: Record<string, string>;
  /** What did not become a journey that runs, and why. Page text, masked. */
  notes: string[];
  /** True when it stopped before every journey was written. */
  cut: boolean;
}

/** The ids of everything the crawl met that is new, clicked or not. */
export function thingsOf(crawl: CrawlState): string[] {
  const ids = new Set<string>();
  for (const screen of Object.values(crawl.screens)) {
    for (const action of Object.values(screen.actions)) if (action.status !== 'known') ids.add(thingId(placeOf(screen), offerOf(action)));
  }
  return Array.from(ids);
}

/** The new thing in a file name. A label with no Latin letter gives none, so its test id or its kind does. */
function nameFor(journey: FoundJourney): string {
  const first = journey.did[0];
  const testId = /^testid=([^>[]*)$/.exec(first?.key ?? '')?.[1];
  return slug(first?.label ?? '') || slug(testId ?? '') || slug(`new ${first?.kind ?? 'thing'}`);
}

/** `main-with-card-blocked` for `main.yaml`, and for the journey that itself ends where the mock leads. */
function baseOf(file: string, mock: string): string {
  const base = file.replace(/\.ya?ml$/i, '');
  const own = `-with-${mock}`;
  return base.endsWith(own) ? base : `${base}${own}`;
}

interface Named {
  file: string;
  title: string;
}

/** The screen the new thing is on, and its label: the title says what the journey does, not which one it started from. */
function titleFor(crawl: CrawlState, journey: FoundJourney, from: FoundFrom): string {
  const first = journey.did[0];
  const screen = crawl.screens[crawl.states[first?.from ?? '']?.screen ?? '']?.name ?? from.title;
  const label = first?.label.trim() ?? '';
  return `${screen}, ${label === '' ? nameFor(journey).replace(/-/g, ' ') : label}`;
}

/** Names: the file a journey had before, else the new thing it clicks, then where its way splits from the one that has that name. */
function namesFor(journeys: readonly FoundJourney[], options: WriteFoundOptions): Map<string, Named> {
  const names = new Map<string, Named>();
  // Until the crawl is at its end, a file that is in no journey yet can still be. After it, its
  // name is free: a way that changed a little keeps its file, and with it its pictures.
  const reserved = options.crawl.status === 'finished' ? [] : Object.values(options.files);
  const holders = new Map<string, FoundJourney | undefined>(reserved.map((file) => [file, undefined]));
  for (const journey of journeys) {
    const file = options.files[journey.signature];
    if (file !== undefined) holders.set(file, journey);
  }
  const base = baseOf(options.from.file, options.mock.name);
  for (const journey of journeys) {
    const title = titleFor(options.crawl, journey, options.from);
    const before = options.files[journey.signature];
    if (before !== undefined) {
      names.set(journey.signature, { file: before, title });
      continue;
    }
    const plain = `${base}-${nameFor(journey)}`;
    let named: Named = { file: `${plain}.yaml`, title };
    if (holders.has(named.file)) {
      const holder = holders.get(named.file);
      const split = holder ? whereWaysSplit(journey.way, holder.way) : '';
      const words = slug(split, 3);
      if (words !== '') named = { file: `${plain}-${words}.yaml`, title: `${title}, ${split}` };
      for (let count = 2; holders.has(named.file); count += 1) named = { file: `${plain}-${count}.yaml`, title: `${title} ${count}` };
    }
    holders.set(named.file, journey);
    names.set(journey.signature, named);
  }
  return names;
}

/**
 * The texts a replay is compared with: those of the crawl's first visit, when the journey comes
 * to the screen the way that visit did. Come back to after something was done, the screen says
 * so in other words, and those are what the picture is for.
 */
function withTexts(crawl: CrawlState, steps: readonly WrittenStep[], checkpoints: readonly Checkpoint[]): Checkpoint[] {
  return checkpoints.map((checkpoint) => {
    const state = crawl.states[checkpoint.state];
    const way = steps.slice(0, checkpoint.step).filter(isMove).map((step) => ({ command: step.command, label: step.name, targets: step.targets, details: step.details, on: '' }));
    return { ...checkpoint, texts: state && samePath(way, state.path) ? (state.texts ?? {}) : {} };
  });
}

/** What the new things came to when that is no journey, in words. */
function notesOn(crawl: CrawlState, fresh: readonly string[], journeys: readonly FoundJourney[]): string[] {
  const notes: string[] = [];
  const done = new Set(journeys.flatMap((journey) => journey.did));
  for (const screen of Object.values(crawl.screens).sort((a, b) => a.order - b.order)) {
    for (const action of Object.values(screen.actions).sort((a, b) => a.order - b.order)) {
      const shown = `"${action.label}" on ${screen.name}`;
      if (action.form && action.status === 'stuck') notes.push(`The form with ${shown} could not be passed: ${action.note ?? ''}`);
      else if (action.status === 'white page') notes.push(`${shown} leads to a white page, ${crawl.screens[action.to ?? '']?.route ?? ''}.`);
      else if (['failed', 'ended session', 'left the app', 'unreachable', 'too deep'].includes(action.status)) notes.push(`${shown}: ${action.status}. ${action.note ?? ''}`.trim());
      else if (action.status === 'done' && !done.has(action) && fresh.includes(thingId(placeOf(screen), offerOf(action)))) notes.push(`${shown} leads back to a screen that has its picture.`);
    }
  }
  return notes;
}

export async function writeFound(options: WriteFoundOptions): Promise<Found> {
  const { paths, crawl, mock, from, log, mask } = options;
  const journeys = planFound(crawl);
  const names = namesFor(journeys, options);
  const at = (file: string, folder = ''): string => path.join(paths.generated, folder, ...file.split('/'));
  const put = (file: string, text: string): void => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text, 'utf8');
  };
  const files: Record<string, string> = {};
  const notes = notesOn(crawl, options.fresh, journeys);
  for (const journey of journeys) {
    if (!options.goOn()) return { files, notes: notes.map(mask), cut: true };
    const { file, title } = names.get(journey.signature) as Named;
    if (existsSync(path.join(paths.manual, ...file.split('/')))) {
      files[journey.signature] = file;
      continue;
    }
    const button = journey.did[0]?.label.trim() ?? '';
    const about = `Written by autoexplore: ${button === '' ? 'what it clicks' : `"${button}"`} is there only with the mock ${mock.name}.`;
    const text = (steps: WrittenStep[], more: string): string => formatJourney({ kind: 'journey', title, about: `${about} ${more}`, ...(from.tags.length > 0 ? { tags: from.tags } : {}), use: [LOGIN_FLOW], runWith: [mock.name], steps });
    const own = 'To change it, copy it to the same place under journeys/manual/.';

    if (journey.error) {
      const { kind, phrase, route } = journey.error;
      put(at(file, ERRORS), text(journey.steps, `It reaches an error screen (${ERROR_KIND_WORDS[kind]} on ${route}${phrase ? `: ${phrase}` : ''}), so autoexplore run skips it.`));
      for (const folder of ['', UNVERIFIED]) rmSync(at(file, folder), { force: true });
      files[journey.signature] = file;
      notes.push(`"${button}" leads to an error screen, ${ERROR_KIND_WORDS[kind]} on ${route}${phrase ? ` ("${phrase}")` : ''}: see ${ERRORS}/${file}.`);
      continue;
    }
    // The same steps as in the file that is there: it stays as it is, with the ignore lines it has.
    const planned = parseJourneyText(text(journey.steps, own), at(file)).journey;
    const there = existsSync(at(file)) ? readJourneyFile(at(file)).journey : undefined;
    if (planned && there && stepsKey(planned) === stepsKey(there)) {
      files[journey.signature] = file;
      continue;
    }
    log(`  Replaying ${file} with ${mock.name}`);
    const result = await options.verify({ steps: journey.steps, checkpoints: withTexts(crawl, journey.steps, journey.checkpoints) }, mock);
    // Ctrl+C can take the page away in the middle of it, so a failure then tells nothing.
    if (!result.ok && !options.goOn()) return { files, notes: notes.map(mask), cut: true };
    files[journey.signature] = file;
    if (!result.ok || options.mockUsed() === 0) {
      const why = result.ok ? 'the call of the mock was not made' : result.reason;
      put(at(file, UNVERIFIED), text(journey.steps, own));
      rmSync(at(file, ERRORS), { force: true });
      notes.push(`${UNVERIFIED}/${file} did not pass a second time: ${why}`);
      log(`    did not pass: ${why}`);
      continue;
    }
    const steps = journey.steps.map((step, index) => {
      const ignore = Array.from(new Set([...(step.ignore ?? []), ...(result.ignores.get(index) ?? [])])).sort();
      return ignore.length > 0 ? { ...step, ignore } : step;
    });
    put(at(file), text(steps, own));
    for (const folder of [UNVERIFIED, ERRORS]) rmSync(at(file, folder), { force: true });
    log(`    written: ${pathText(journey.did.map((action) => ({ label: action.label, targets: [], on: '' })))}`);
  }
  return { files, notes: notes.map(mask), cut: false };
}

