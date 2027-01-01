// State and screen identity from what the page script saw (docs/ARCHITECTURE.md, 6.4 and 7.13).
// No text goes into either: the same screen has the same identity in every language.
import { createHash } from 'node:crypto';
import { targetsToWrite } from '../../core/index.js';
import { safePath } from '../../runner/index.js';
import type { PageError, PageLook, Region } from '../actions/inpage.js';
import type { ScreenKind } from './model.js';

/** One element of the page, ready for the crawl: its key and the targets a step would carry. */
export interface FoundItem {
  /**
   * The same on every visit: the first text-free target, or the kind and its place. When that
   * is only a place (`main > card[2]`), the label is added, because two tabs of one page can
   * show different cards in the same place (B-33).
   */
  key: string;
  /** The key with no text in it, for the state fingerprint. */
  textFreeKey: string;
  label: string;
  kind: string;
  /** As written on a journey step, best first. Empty when nothing finds it. */
  targets: string[];
  region: Region;
  field: boolean;
  enabled: boolean;
  testId: boolean;
  textOnly: boolean;
  link: { newTab: boolean; external: boolean; path: string | null; address: string } | null;
  list: { id: string; size: number } | null;
  /** A `contained` or submit button: the last one of a region is its form's main button (7.14). */
  primary: boolean;
  /** For a text field: what it allows, with no text. Part of a dialog's identity. */
  limits?: string;
  /** True for the chosen tab: part of the state, so a tab that shows cards like another tab's is a state of its own (B-63). */
  selected?: boolean;
}

export interface Observation {
  /** Path of the address as the page shows it. */
  path: string;
  /** The same with record numbers replaced. */
  route: string;
  overlay: 'dialog' | 'menu' | null;
  /** The error the screen shows instead of its content, if any (7.15, B-49). Page text. */
  error: PageError | null;
  shell: boolean;
  stateId: string;
  screenId: string;
  screenKind: ScreenKind;
  items: FoundItem[];
  /** Later items of lists, left out. */
  listed: number;
  /** True when a box of text on the screen is not scrolled to its end (B-55). Not part of the state. Left out when false. */
  unread?: boolean;
}

const hash = (text: string, length: number): string => createHash('sha1').update(text).digest('hex').slice(0, length);

/** The address as the crawl compares it: no trailing slash, record numbers replaced. */
export function routePattern(path: string): string {
  return safePath(path.split(/[?#]/)[0]!.replace(/\/+$/, '') || '/');
}

/** The end of a dialog's screen id that stands for its heading, in a crawl under a mock. */
export const HEADING_MARK = /~[0-9a-f]{8}$/;

/**
 * `heading`: the words of a dialog's heading, given only by a crawl under a mock (18.6). There
 * two dialogs built alike are two screens, so that the Confirm of each is clicked. Its state is
 * its own, so the text in the identity meets no crawl in another language.
 */
export function observe(look: PageLook, writeFallbacks: 'when weak' | 'always', heading?: string): Observation {
  const unnamed = new Map<string, number>();
  const items: FoundItem[] = look.items.map((item) => {
    const targets = targetsToWrite(item.description, writeFallbacks);
    const textFree = targets.find((target) => !target.startsWith('text='));
    let key = textFree;
    if (key === undefined) {
      // Nothing text-free finds it: its kind and its place among such elements of its region.
      const counter = `${item.region}:${item.kind}`;
      const count = (unnamed.get(counter) ?? 0) + 1;
      unnamed.set(counter, count);
      key = `${item.region} > ${item.kind}#${count}`;
    }
    // Any item of a list stands for the list: which item came first must not change the key.
    let list: FoundItem['list'] = null;
    let textFreeKey = key;
    if (item.list) {
      const id = `list: ${key.replace(/\d+/g, '#')}`;
      // With "rows per list" above 1, the later rows kept are told apart by their place.
      key = item.list.index > 0 ? `${id} (item ${item.list.index + 1})` : id;
      textFreeKey = key;
      list = { id, size: item.list.size };
    } else if (item.region === 'shell' && !/^testid=[^>[]*$/.test(key)) {
      // The header and menu are the same on every screen, but how a target finds them changes
      // with what else the screen holds. Their key is what they are, not how they are found.
      const leadsTo = item.link && !item.link.newTab && !item.link.external ? (item.link.path ?? '') : '';
      key = `shell > ${item.kind}${leadsTo ? ` ${leadsTo}` : ''} "${item.description.label}"`;
      textFreeKey = key;
    } else if (/\[\d+\]|#\d+$/.test(key) && !/^(testid|link)=[^>]*$/.test(key)) {
      key = `${key} "${item.description.label}"`;
    }
    return {
      key,
      textFreeKey,
      label: item.description.label,
      kind: item.kind,
      targets,
      region: item.region,
      field: item.field,
      enabled: item.enabled,
      testId: item.testId,
      textOnly: item.description.targets.length === 0,
      link: item.link,
      list,
      primary: item.primary,
      ...(item.limits !== undefined ? { limits: item.limits } : {}),
      ...(item.selected ? { selected: true } : {}),
    };
  });

  const route = routePattern(look.path);
  const content = items.filter((item) => item.region !== 'shell');
  // In a dialog, what a text field allows is part of its identity: one dialog component opened
  // by several buttons (edit the mobile number, the email address) differs only there (B-40).
  const keyOf = (item: FoundItem): string => (look.overlay && item.limits !== undefined ? `${item.textFreeKey} {${item.limits}}` : item.textFreeKey);
  // Which tab is chosen is part of the state: two tabs can show cards of the same shape (B-63).
  const entries = Array.from(new Set(content.map((item) => `${item.region}:${item.kind}:${keyOf(item)}${item.selected ? ' (chosen)' : ''}`))).sort();
  // An error screen is never the same state as the working screen. Only its kind counts, no
  // text, and states without an error keep the ids they had before B-49.
  const error = look.error ?? null;
  const errorPart = error ? `|error:${error.kind}` : '';
  const headingPart = heading !== undefined && look.overlay === 'dialog' ? `~${hash(heading, 8)}` : '';
  const stateId = `s-${hash(`${route}|${look.overlay ?? 'page'}${errorPart}${headingPart}|${entries.join('\n')}`, 12)}`;
  let screenId: string;
  let screenKind: ScreenKind;
  if (look.overlay) {
    const inside = Array.from(new Set(content.map((item) => `${item.kind}:${keyOf(item)}`))).sort();
    screenId = `${look.overlay}:${route}:${hash(inside.join('\n'), 8)}${error && look.overlay === 'dialog' ? ':error' : ''}${headingPart}`;
    screenKind = look.overlay;
  } else {
    screenId = `page:${route}`;
    screenKind = 'page';
  }
  return { path: look.path, route, overlay: look.overlay, error, shell: look.shell, stateId, screenId, screenKind, items, listed: look.listed, ...(look.unread ? { unread: true } : {}) };
}

export function whiteScreenId(route: string): string {
  return `white:${route}`;
}
