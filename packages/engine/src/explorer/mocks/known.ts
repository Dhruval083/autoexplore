// What the app shows by itself, and what is new when a mock is used (docs/ARCHITECTURE.md,
// 18.6). Plain logic: no browser, no files, so unit tests cover it.
import { createHash } from 'node:crypto';
import type { CrawlState } from '../graph/model.js';
import { offersIn, wordsOf, type Offer, type Offers } from '../graph/offers.js';
import { routeForStep } from '../journeys/plan.js';

/** A key without what differs from visit to visit: numbers, the label, and which item of a list it is. */
function shapeOf(offer: Offer): string {
  // The hash of a form's fields is no number.
  const [key, fields = ''] = offer.kind === 'form' ? offer.key.split(/ (?=\[[0-9a-f]{8}\]$)/) : [offer.key];
  return `${(key as string)
    .replace(/^list: /, '')
    .replace(/ \(item \d+\)$/, '')
    .replace(/ ".*"$/s, '')
    .replace(/\d+/g, '#')}${fields}`;
}

const inList = (offer: Offer): boolean => offer.key.startsWith('list: ');
/** True for a key that says what the thing is, its test id or where it leads, and not only where it stands. */
const isName = (offer: Offer): boolean => /^(testid|link)=[^>[]*$/.test(offer.key.replace(/^list: /, ''));
/** Cards and rows show data: other words on one are no other thing when it is one of a list. */
const isData = (offer: Offer): boolean => offer.kind === 'card' || offer.kind === 'row';
const fieldsOf = (offer: Offer): string => offer.key.slice(offer.key.lastIndexOf('['));

/** The same thing gets the same id on every journey and with every number it can show. */
export function thingId(place: string, offer: Offer): string {
  return createHash('sha1').update([place, offer.kind, shapeOf(offer), inList(offer) ? '' : wordsOf(offer.label)].join('\n')).digest('hex').slice(0, 12);
}

/** Something a mock shows that the app does not show by itself. */
export interface NewThing {
  id: string;
  place: string;
  offer: Offer;
}

export class KnownApp {
  private readonly places = new Map<string, Offer[]>();
  private readonly routes = new Set<string>();

  constructor(offers: Offers = {}) {
    this.add(offers);
  }

  /** What a replay with the app's own data saw. */
  add(offers: Offers): void {
    for (const [place, list] of Object.entries(offers)) {
      const here = this.places.get(place) ?? [];
      this.places.set(place, here);
      for (const { key, kind, label } of list) {
        if (!here.some((one) => one.key === key && one.kind === kind && wordsOf(one.label) === wordsOf(label))) here.push({ key, kind, label });
      }
    }
  }

  /** What a crawl with the app's own data met. */
  addCrawl(crawl: CrawlState): void {
    this.add(offersIn(crawl));
  }

  /**
   * A page a journey with the app's own data checks by its address. While nothing else is
   * remembered of it, as on a machine that never crawled, nothing on it counts as new.
   */
  addRoute(route: string): void {
    this.routes.add(route.replace(/\/+$/, '') || '/');
  }

  /** To keep it. */
  offers(): Offers {
    return Object.fromEntries(this.places);
  }

  /** True when the app itself shows these words on such an element, on any screen. */
  hasLabel(kind: string, label: string): boolean {
    const words = wordsOf(label);
    return Array.from(this.places.values()).some((list) => list.some((one) => one.kind === kind && wordsOf(one.label) === words));
  }

  /** True when the app shows this there by itself. */
  shows(place: string, offer: Offer): boolean {
    const here = this.places.get(place);
    if (!here) return place.startsWith('page:') && this.routes.has(routeForStep(place.slice('page:'.length)));
    const alike = here.filter((one) => one.kind === offer.kind);
    const words = wordsOf(offer.label);
    const sameWords = alike.filter((one) => wordsOf(one.label) === words);
    const samePlace = alike.filter((one) => shapeOf(one) === shapeOf(offer));
    // A form is its fields and the words of its main button.
    if (offer.kind === 'form') return sameWords.some((one) => fieldsOf(one) === fieldsOf(offer));
    // Any item of a list stands for the list. An answer with a single card or row makes no list of it.
    if (inList(offer) && samePlace.some(inList)) return true;
    if (isData(offer) && samePlace.length > 0 && (inList(offer) || samePlace.some(inList))) return true;
    if (isData(offer) && !isName(offer) && alike.some(inList)) return true;
    // A link leads to the same page whatever it says. A button that has another word does another
    // thing: "Block card" became "Unblock card". One with no word at all has only its place.
    if (samePlace.length > 0 && (offer.key.startsWith('link=') || words === '' || samePlace.some((one) => sameWords.includes(one)))) return true;
    // The same words elsewhere on the screen: it only moved, unless its name says it is another one.
    return sameWords.length > 0 && !isName(offer);
  }

  /** What is new among these, each thing once. */
  newIn(offers: Offers): NewThing[] {
    const found = new Map<string, NewThing>();
    for (const [place, list] of Object.entries(offers)) {
      for (const offer of list) {
        if (this.shows(place, offer)) continue;
        const id = thingId(place, offer);
        if (!found.has(id)) found.set(id, { id, place, offer });
      }
    }
    return Array.from(found.values());
  }
}
