// The target grammar: how the text after `target:` is read.
// Full description for people: docs/YAML_COMMANDS.md, section 6.
//
//   testid=amount-input          id=loginButton           name=amount
//   name=notifyMode value=SMS    link=/payNow             type=password
//   button[2]   card[last]       form > textbox[2]        dialog
//   testid=payee-table > row[1] > icon button[1]
//   text=Next                    css=.anything
import { didYouMean } from '../text.js';
import { containerWords, isContainer, isKind, kindWords, type Container, type Kind } from './kinds.js';

/** A position: 1 is the first. `undefined` means "the only one". */
export type Position = number | 'last' | undefined;

export type Segment =
  | { type: 'testid'; value: string }
  | { type: 'id'; value: string }
  | { type: 'name'; value: string; withValue?: string }
  | { type: 'link'; path: string }
  | { type: 'inputType'; value: 'password' }
  | { type: 'kind'; kind: Kind; position: Position }
  | { type: 'container'; container: Container; position: Position }
  | { type: 'text'; text: string }
  | { type: 'css'; selector: string };

/**
 * How strong a target is, as in docs/ARCHITECTURE.md, section 6.3.
 * 1 test id, 2 id or name, 3 other stable attribute, 5 structure, 6 visible text.
 * 0 is a raw CSS selector, which the tool never writes. Tier 4 (React) is not built yet.
 */
export type Tier = 0 | 1 | 2 | 3 | 5 | 6;

export interface Target {
  /** The text as written, trimmed. */
  raw: string;
  segments: Segment[];
  tier: Tier;
}

export type ParsedTarget = { ok: true; target: Target } | { ok: false; message: string };

const WRITTEN_PREFIXES = ['testid=', 'id=', 'name=', 'link=', 'type=', 'text=', 'css='];
const NOT_A_TARGET = /^(placeholder|label|aria-label|arialabel|title|tooltip|alt)\s*=/i;
const WORD_WITH_POSITION = /^([a-z][a-z ]*?)\s*(?:\[\s*([^\]]*?)\s*\])?$/;

/** Splits `a > b > text=x > y` into parts. `text=` and `css=` take everything that follows them. */
function splitParts(raw: string): string[] {
  const parts: string[] = [];
  let rest = raw.trim();
  while (rest.length > 0) {
    if (rest.startsWith('text=') || rest.startsWith('css=')) {
      parts.push(rest);
      break;
    }
    const cut = rest.indexOf('>');
    if (cut < 0) {
      parts.push(rest.trim());
      break;
    }
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut + 1).trim();
    if (rest.length === 0) parts.push('');
  }
  return parts;
}

function parsePosition(text: string | undefined): { ok: true; position: Position } | { ok: false; message: string } {
  if (text === undefined) return { ok: true, position: undefined };
  if (text === 'last') return { ok: true, position: 'last' };
  if (text === 'first') return { ok: true, position: 1 };
  if (/^\d+$/.test(text)) {
    const position = Number(text);
    if (position < 1) return { ok: false, message: 'positions start at 1: the first one is [1]' };
    return { ok: true, position };
  }
  return { ok: false, message: `"[${text}]" is not a position. Write a number such as [2], or [last]` };
}

function parseSegment(part: string): { ok: true; segment: Segment } | { ok: false; message: string } {
  if (part.length === 0) return { ok: false, message: 'something is missing before or after ">"' };

  if (part.startsWith('text=')) {
    const text = part.slice('text='.length).trim();
    if (text.length === 0) return { ok: false, message: '"text=" needs the visible text after it' };
    return { ok: true, segment: { type: 'text', text } };
  }
  if (part.startsWith('css=')) {
    const selector = part.slice('css='.length).trim();
    if (selector.length === 0) return { ok: false, message: '"css=" needs a selector after it' };
    return { ok: true, segment: { type: 'css', selector } };
  }
  if (part.startsWith('testid=')) {
    const value = part.slice('testid='.length).trim();
    if (value.length === 0) return { ok: false, message: '"testid=" needs the test id after it' };
    return { ok: true, segment: { type: 'testid', value } };
  }
  if (part.startsWith('id=')) {
    const value = part.slice('id='.length).trim();
    if (value.length === 0) return { ok: false, message: '"id=" needs the id after it' };
    return { ok: true, segment: { type: 'id', value } };
  }
  if (part.startsWith('name=')) {
    const body = part.slice('name='.length).trim();
    const split = /^(.+?)\s+value=(.*)$/.exec(body);
    const value = (split ? split[1] : body)?.trim() ?? '';
    if (value.length === 0) return { ok: false, message: '"name=" needs the name after it' };
    if (split) {
      const withValue = (split[2] ?? '').trim();
      if (withValue.length === 0) return { ok: false, message: '"value=" needs a value after it' };
      return { ok: true, segment: { type: 'name', value, withValue } };
    }
    return { ok: true, segment: { type: 'name', value } };
  }
  if (part.startsWith('link=')) {
    const path = part.slice('link='.length).trim();
    if (path.length === 0) return { ok: false, message: '"link=" needs the address the link goes to, such as link=/payNow' };
    if (!path.startsWith('/')) return { ok: false, message: `"link=${path}" must be an address inside the app that starts with "/", such as link=/payNow` };
    return { ok: true, segment: { type: 'link', path } };
  }
  if (part.startsWith('type=')) {
    const value = part.slice('type='.length).trim();
    if (value !== 'password') return { ok: false, message: `"type=${value}" does not exist. The only one is type=password` };
    return { ok: true, segment: { type: 'inputType', value: 'password' } };
  }

  if (NOT_A_TARGET.test(part)) {
    return { ok: false, message: 'targets based on placeholder, tooltip or aria-label do not exist. Use a test id, id, name, position or text=' };
  }
  const equals = part.indexOf('=');
  if (equals > 0 && !part.includes('[')) {
    const prefix = `${part.slice(0, equals).trim()}=`;
    return { ok: false, message: `unknown kind of target "${prefix}".${didYouMean(prefix, WRITTEN_PREFIXES)}` };
  }

  const match = WORD_WITH_POSITION.exec(part);
  if (!match) return { ok: false, message: `"${part}" is not a target` };
  const word = (match[1] ?? '').replace(/\s+/g, ' ').trim();
  const position = parsePosition(match[2]);
  if (!position.ok) return position;
  if (isKind(word)) return { ok: true, segment: { type: 'kind', kind: word, position: position.position } };
  if (isContainer(word)) return { ok: true, segment: { type: 'container', container: word, position: position.position } };
  return { ok: false, message: `unknown word "${word}".${didYouMean(word, [...kindWords, ...containerWords])}` };
}

function tierOf(segments: readonly Segment[]): Tier {
  const last = segments[segments.length - 1];
  if (!last) return 5;
  if (last.type === 'css') return 0;
  if (last.type === 'text') return 6;
  if (segments.length > 1) return 5;
  switch (last.type) {
    case 'testid':
      return 1;
    case 'id':
      return 2;
    case 'name':
      return last.withValue === undefined ? 2 : 3;
    case 'link':
    case 'inputType':
      return 3;
    default:
      return 5;
  }
}

/** Reads one target. Never throws: a mistake comes back as a message for the person. */
export function parseTarget(raw: string): ParsedTarget {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: false, message: 'the target is empty' };
  const segments: Segment[] = [];
  for (const part of splitParts(trimmed)) {
    const parsed = parseSegment(part);
    if (!parsed.ok) return { ok: false, message: parsed.message };
    segments.push(parsed.segment);
  }
  return { ok: true, target: { raw: trimmed, segments, tier: tierOf(segments) } };
}

function formatPosition(position: Position): string {
  return position === undefined ? '' : `[${position}]`;
}

function formatSegment(segment: Segment): string {
  switch (segment.type) {
    case 'testid':
      return `testid=${segment.value}`;
    case 'id':
      return `id=${segment.value}`;
    case 'name':
      return segment.withValue === undefined ? `name=${segment.value}` : `name=${segment.value} value=${segment.withValue}`;
    case 'link':
      return `link=${segment.path}`;
    case 'inputType':
      return `type=${segment.value}`;
    case 'kind':
      return `${segment.kind}${formatPosition(segment.position)}`;
    case 'container':
      return `${segment.container}${formatPosition(segment.position)}`;
    case 'text':
      return `text=${segment.text}`;
    case 'css':
      return `css=${segment.selector}`;
  }
}

/** Writes a target in its standard spelling: single spaces around `>`, no stray blanks. */
export function formatTarget(target: Pick<Target, 'segments'>): string {
  return target.segments.map(formatSegment).join(' > ');
}

/** The standard spelling of a target as typed, or the trimmed text when it cannot be read. */
export function normaliseTarget(raw: string): string {
  const parsed = parseTarget(raw);
  return parsed.ok ? formatTarget(parsed.target) : raw.trim();
}

export function isTextTarget(target: Pick<Target, 'tier'>): boolean {
  return target.tier === 6;
}
