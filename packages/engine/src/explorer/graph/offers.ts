// What a screen offers to click, as plain data that outlives the crawl (docs/ARCHITECTURE.md,
// 18.6). It is read from a crawl state, so it is exactly what the crawl would click there: the
// do-not-click list, forms and lists count as in 7.13.
import { DATE_OR_TIME, type DoNotClick } from '../../core/index.js';
import { HEADING_MARK, type Observation } from './fingerprint.js';
import { emptyCrawl, SHELL_SCREEN, type Action, type CrawlState, type Screen } from './model.js';
import { recordState } from './update.js';

/** One thing to click, or a form (kind `form`). */
export interface Offer {
  key: string;
  kind: string;
  /** Page text. */
  label: string;
}

/** By place (`placeOf`). */
export type Offers = Record<string, Offer[]>;

/** A month next to a day or a year: `Dec 31`, `12 Jan`, `January 2027`. DATE_OR_TIME knows only whole dates. */
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const PART_OF_DATE = new RegExp(`\\b\\d{1,2}\\s+${MONTH}\\b|\\b${MONTH}\\.?\\s+\\d{1,4}\\b`, 'g');

/** The words of a label. Dates, digits, amounts, masked numbers and signs differ from one answer of the app to the next. */
export function wordsOf(label: string): string {
  return label.normalize('NFKC').toLowerCase().replace(DATE_OR_TIME, ' ').replace(PART_OF_DATE, ' ').replace(/[^\p{L}]+/gu, ' ').trim();
}

/**
 * Where an offer stands. The top menu is one place on every screen, a page is its route. A
 * dialog also counts by its heading: "Block card?" and "Unblock card?" can be built the same.
 */
export function placeOf(screen: Pick<Screen, 'id' | 'kind' | 'name'>): string {
  return screen.kind === 'dialog' ? `${screen.id.replace(HEADING_MARK, '')} ${wordsOf(screen.name)}`.trim() : screen.id;
}

/** A form's variants are the same form (7.6). */
export function offerOf(action: Pick<Action, 'key' | 'kind' | 'label'>): Offer {
  return { key: action.kind === 'form' ? (action.key.split(' | ')[0] as string) : action.key, kind: action.kind, label: action.label };
}

/** What a crawl met, clicked or not, by place. A white page offers nothing. */
export function offersIn(crawl: CrawlState): Offers {
  const offers: Offers = {};
  for (const screen of Object.values(crawl.screens)) {
    if (screen.kind === 'white') continue;
    const here = (offers[placeOf(screen)] ??= []);
    for (const action of Object.values(screen.actions)) if (!action.form?.variant) here.push(offerOf(action));
  }
  return offers;
}

/**
 * What the page offers now. An error screen offers only the top menu: nothing else on it is
 * clicked (7.15).
 */
export function offersOn(observation: Observation, title: string, rules: readonly DoNotClick[]): Offers {
  const seen = emptyCrawl(null);
  const { screen } = recordState(seen, observation, title, [], { rules, stepsPerJourney: 1, area: null, homeRoute: '', loginRoute: '', entryPoints: [] });
  if (observation.error) screen.actions = {};
  const offers = offersIn(seen);
  if (offers[SHELL_SCREEN]?.length === 0) delete offers[SHELL_SCREEN];
  return offers;
}
