// The text file `autoexplore probe` saves (docs/CLI_COMMANDS.md, section 3.3). Plain logic,
// no browser. Everything it prints comes from ProbeFacts, which holds how a page is built
// and nothing of what the page shows.
//
// The owner shares this file as a photo, so every line is at most 72 characters and carries
// a tag of its own: `E3` for the first line of an entry, `E3a`, `E3b` for the lines under it.
import type { Kind, ProbeElement, ProbeFacts, ProbeNode, ProbePopup, ProbeRepeated } from '../core/index.js';

export const PROBE_LINE_WIDTH = 72;
const TAG_WIDTH = 7;
/** A space that a line is never cut at. It is written as a plain space. */
const HARD_SPACE = String.fromCharCode(160);
const together = (text: string): string => text.replaceAll(' ', HARD_SPACE);
const plainSpaces = (text: string): string => text.replaceAll(HARD_SPACE, ' ');

/** What opening one dropdown, autocomplete or date picker showed (`--popups`). */
export interface PopupFinding {
  kind: Kind;
  /** Which one of its kind on the page, counted from 1. */
  position: number;
  /** How many of that kind the page has. */
  total: number;
  /** `opened`, or why it was not opened. */
  outcome: string;
  /** What the tool's own handling found in the popup, when it was opened. */
  found?: string;
  /** How the part of the page that appeared is built. */
  popup?: ProbePopup;
  /** Whether Escape closed it again. */
  closed?: boolean;
}

export interface ProbeReportInput {
  facts: ProbeFacts;
  /** Null when `--popups` was not asked for. */
  popups: PopupFinding[] | null;
  /** How the page was reached, as a few words: `after the journey x`. */
  reached: string;
  when: Date;
  browser: string;
  only: Kind | null;
  ownClasses: boolean;
}

/**
 * Cuts a line into pieces of at most `width` characters, at spaces where it can. The pieces
 * after the first are set in by two spaces, so they read as one sentence.
 */
export function wrapLine(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  const room = (): number => (lines.length === 0 ? width : width - 2);
  const push = (): void => {
    lines.push(plainSpaces(lines.length === 0 ? line : `  ${line}`));
    line = '';
  };
  for (let word of text.split(' ').filter((part) => part !== '')) {
    if (line !== '' && `${line} ${word}`.length > room()) push();
    // One word longer than a whole line: cut it.
    while (line === '' && word.length > room()) {
      const cut = room();
      line = word.slice(0, cut);
      word = word.slice(cut);
      push();
    }
    if (word !== '') line = line === '' ? word : `${line} ${word}`;
  }
  if (line !== '') push();
  return lines.length === 0 ? [''] : lines;
}

/** `a`, `b`, ... `z`, `aa`, `ab`, ... for the lines under the first line of an entry. */
function letters(index: number): string {
  let text = '';
  for (let rest = index; rest > 0; rest = Math.floor((rest - 1) / 26)) text = String.fromCharCode(97 + ((rest - 1) % 26)) + text;
  return text;
}

class Page {
  readonly lines: string[] = [];

  plain(text = ''): void {
    for (const line of wrapLine(text, PROBE_LINE_WIDTH)) this.lines.push(line);
  }

  /** One numbered entry. Every line it takes gets a tag of its own. */
  entry(tag: string, sentences: string[]): void {
    const pieces = sentences.flatMap((sentence) => wrapLine(sentence, PROBE_LINE_WIDTH - TAG_WIDTH));
    pieces.forEach((piece, index) => this.lines.push(`${`${tag}${letters(index)}`.padEnd(TAG_WIDTH)}${piece}`.trimEnd()));
  }
}

/** A page address with the parts that look like an account or a record number taken out. */
export function safePath(path: string): string {
  const parts = path.split('/').map((part) => {
    if (/^\d{4,}$/.test(part)) return `{digits(${part.length})}`;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(part)) return '{generated}';
    if (part.length >= 16 && /\d/.test(part) && /^[\w-]+$/.test(part)) return '{generated}';
    return part;
  });
  return parts.join('/') || '/';
}

/** The file name a probe of this page is saved under, without the folder. */
export function probeFileName(path: string, dialog: boolean, only: Kind | null): string {
  const page = safePath(path)
    .split('/')
    .map((part) => part.replace(/[^\w-]+/g, ''))
    .filter((part) => part !== '')
    .join('-');
  return `${page || 'home'}${dialog ? '-dialog' : ''}${only ? `-${only.replace(/ /g, '-')}` : ''}.txt`;
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

const yesNo = (value: boolean): string => (value ? 'yes' : 'no');

/** `input role=combobox .MuiSelect-select +2 own classes` */
function nodeText(node: ProbeNode): string {
  const parts = [node.tag];
  if (node.role) parts.push(`role=${node.role}`);
  for (const name of node.classes) parts.push(`.${name}`);
  if (node.hiddenClasses > 0) parts.push(`+${plural(node.hiddenClasses, 'own class', 'own classes')}`);
  return parts.join(' ');
}

/** Puts several shapes of one attribute into one: `text(6-13)`, or `empty/text(4)`. */
function mergeShapes(shapes: string[]): string {
  const different = Array.from(new Set(shapes));
  if (different.length === 1) return different[0] as string;
  const sized = different.map((shape) => /^([a-z ]+)\((\d+)\)$/.exec(shape));
  const word = sized[0]?.[1];
  if (word && sized.every((match) => match?.[1] === word)) {
    const sizes = sized.map((match) => Number(match?.[2]));
    return `${word}(${Math.min(...sizes)}-${Math.max(...sizes)})`;
  }
  return different.length <= 3 ? different.sort().join('/') : `${different.length} shapes`;
}

/** The attributes of one node, or of several nodes built the same way: `name=value` or `name:shape`. */
function attributeText(nodes: ProbeNode[]): string {
  const seen = new Map<string, { values: string[]; shapes: string[] }>();
  for (const node of nodes) {
    for (const attribute of node.attributes) {
      const entry = seen.get(attribute.name) ?? { values: [], shapes: [] };
      if (attribute.value !== undefined) entry.values.push(attribute.value);
      else entry.shapes.push(attribute.shape ?? 'empty');
      seen.set(attribute.name, entry);
    }
  }
  const parts: string[] = [];
  for (const [name, entry] of Array.from(seen.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    const values = Array.from(new Set(entry.values)).sort();
    const shown: string[] = [];
    if (values.length > 0) shown.push(values.length <= 4 ? values.join('/') : `${values.length} values`);
    if (entry.shapes.length > 0) shown.push(`:${mergeShapes(entry.shapes)}`);
    // `tabindex=0`, `id:generated`, and both for an attribute that holds a word here and something else there.
    parts.push(shown.length === 2 ? `${name}=${shown[0]}/${(shown[1] as string).slice(1)}` : values.length > 0 ? `${name}=${shown[0]}` : `${name}${shown[0]}`);
  }
  return parts.length === 0 ? 'attrs: none' : `attrs: ${parts.join(' ')}`;
}

/** `div .MuiFormControl-root [data-uds-component:text(9)]`: a wrapper, with its attributes in brackets. */
function wrapperText(node: ProbeNode): string {
  const attributes = attributeText([node]);
  return attributes === 'attrs: none' ? nodeText(node) : `${nodeText(node)} [${attributes.slice('attrs: '.length)}]`;
}

function signature(node: ProbeNode): string {
  return `${node.tag}|${node.role ?? ''}|${node.classes.join('.')}|${node.hiddenClasses}|${node.attributes.map((attribute) => attribute.name).join(',')}`;
}

interface Group {
  kind: Kind | null;
  members: ProbeElement[];
}

/** Elements built the same way share one entry. */
function grouped(elements: ProbeElement[]): Group[] {
  const groups = new Map<string, Group>();
  for (const element of elements) {
    const wrapper = element.wrappers[0];
    const key = `${element.kind ?? ''}#${signature(element.node)}#${wrapper ? `${wrapper.tag}|${wrapper.classes.join('.')}` : ''}`;
    const group = groups.get(key);
    if (group) group.members.push(element);
    else groups.set(key, { kind: element.kind, members: [element] });
  }
  return Array.from(groups.values());
}

/** `test id (2), position (1)`, most frequent first. */
function counted(words: string[]): string {
  const counts = new Map<string, number>();
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([word, count]) => together(`${word} (${count})`))
    .join(', ');
}

function groupLines(group: Group): string[] {
  const { members } = group;
  const first = members[0] as ProbeElement;
  const enabled = members.filter((member) => member.enabled).length;
  const lines = [
    `${group.kind ?? 'no kind'} x${members.length} | target: ${counted(members.map((member) => member.target))} | enabled: ${enabled} of ${members.length}`,
    nodeText(first.node),
    attributeText(members.map((member) => member.node)),
  ];
  for (const wrapper of first.wrappers) lines.push(`inside: ${wrapperText(wrapper)}`);
  for (const part of first.parts) lines.push(`${part.what}: ${wrapperText(part.node)}`);
  const checks = members.flatMap((member) => member.checks);
  if (checks.length > 0) lines.push(`checks: ${counted(checks)}`);
  for (const inner of first.holds ?? []) lines.push(...repeatedLines('holds', inner));
  return lines;
}

/** `holds, x31: div role=option +1 own class`, its attributes, and how many react to clicks. */
function repeatedLines(what: string, repeated: ProbeRepeated): string[] {
  return [`${what}, x${repeated.count}: ${nodeText(repeated.node)}`, attributeText([repeated.node]), `react to clicks: ${repeated.reacting} of ${repeated.count}`];
}

function popupLines(finding: PopupFinding): string[] {
  const lines = [`${finding.kind} ${finding.position} of ${finding.total} | ${finding.outcome}${finding.found ? ` | ${finding.found}` : ''}`];
  const roots = finding.popup?.roots ?? [];
  if (finding.popup && roots.length === 0) lines.push('nothing new appeared on the page');
  roots.forEach((root, index) => {
    root.chain.forEach((node, depth) => lines.push(`${depth === 0 ? `new part ${index + 1}:` : `${'>'.repeat(Math.min(depth, 5))}`} ${wrapperText(node)}`));
    if (root.repeated) lines.push(...repeatedLines('most repeated inside', root.repeated));
  });
  if (finding.closed !== undefined) lines.push(`closed with Escape: ${yesNo(finding.closed)}`);
  return lines;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

/** The lines of the summary, `S1` and on. They fit one screen. */
export function probeSummary(input: ProbeReportInput): string[] {
  return summarySentences(input).map(plainSpaces);
}

function summarySentences(input: ProbeReportInput): string[] {
  const { facts } = input;
  const { page } = facts;
  const share = page.interactive === 0 ? 0 : Math.round((page.withTestId / page.interactive) * 100);
  const kinds = Object.entries(page.kinds)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([kind, count]) => together(`${count} ${kind}`))
    .join(', ');
  const summary: string[] = [
    `React: ${yesNo(page.react)} | Material UI: ${yesNo(page.materialUi)} | click handlers readable: ${yesNo(facts.handlersReadable)}`,
    `Elements a person can use: ${page.interactive}. With a test id: ${page.withTestId} (${share}%)`,
    `Kinds: ${kinds === '' ? 'none recognised' : kinds}`,
    `Clickable only through a click handler or a pointer cursor: ${page.unclassified}`,
    `Field-like things the tool gives no kind: ${input.only ? 'not looked for with --only' : facts.unknown.length}`,
    `Open dialogs: ${facts.dialogs} | forms: ${facts.forms} | page busy: ${yesNo(facts.busy)} | blank page: ${yesNo(facts.blank)}`,
  ];
  if (page.duplicateTestIds.length > 0 || page.emptyTestIds > 0) {
    summary.push(`Test ids used more than once: ${page.duplicateTestIds.length} | empty test ids: ${page.emptyTestIds}`);
  }
  // One verdict for each kind that needs special handling.
  const byKind = new Map<string, ProbeElement[]>();
  for (const element of facts.elements) {
    if (element.kind === null || element.checks.length === 0) continue;
    byKind.set(element.kind, [...(byKind.get(element.kind) ?? []), element]);
  }
  for (const [kind, elements] of byKind) summary.push(`${kind} x${elements.length}: ${counted(elements.flatMap((element) => element.checks))}`);
  return summary;
}

export function formatProbeReport(input: ProbeReportInput): string {
  const { facts, when } = input;
  const page = new Page();
  page.plain('AutoExplore probe: how one page is built');
  page.plain(`Page: ${safePath(facts.path)}${facts.dialogs > 0 ? ' (a dialog is open)' : ''}`);
  page.plain(`Reached: ${input.reached}`);
  page.plain(`When: ${when.getFullYear()}-${twoDigits(when.getMonth() + 1)}-${twoDigits(when.getDate())} ${twoDigits(when.getHours())}:${twoDigits(when.getMinutes())} | browser: ${input.browser}`);
  if (input.only) page.plain(`Only this kind is listed: ${input.only}`);
  page.plain();
  page.plain('This file holds no text shown on the page, no typed values and no test ids, names or ids. An attribute is written as name=value only when the value is a technical word such as true or text. Otherwise it is written as name:shape, such as digits(13) or text(8).');
  page.plain(input.ownClasses ? "The app's own class names are listed, because --own-classes was given." : "Only Mui class names are listed. The app's own class names are counted (\"+2 own classes\").");
  page.plain();

  page.plain('SUMMARY');
  summarySentences(input).forEach((sentence, index) => page.entry(`S${index + 1}`, [sentence]));
  page.plain();

  page.plain('ELEMENTS (elements built the same way share one entry)');
  const groups = grouped(facts.elements);
  if (groups.length === 0) page.plain(input.only ? `The page has no ${input.only}.` : 'The page has nothing the tool recognises.');
  groups.forEach((group, index) => page.entry(`E${index + 1}`, groupLines(group)));
  if (facts.elements.length >= 400) page.plain('Only the first 400 elements are listed.');
  page.plain();

  if (!input.only) {
    page.plain('NOT RECOGNISED (looks like a field or a control, has no kind)');
    const unknown = grouped(facts.unknown);
    if (unknown.length === 0) page.plain('Nothing.');
    unknown.forEach((group, index) => page.entry(`U${index + 1}`, groupLines(group)));
    page.plain();
  }

  if (input.popups) {
    page.plain('POPUPS (each was opened once and closed with Escape)');
    if (input.popups.length === 0) page.plain('The page has no dropdown, autocomplete or date picker to open.');
    input.popups.forEach((finding, index) => page.entry(`P${index + 1}`, popupLines(finding)));
    page.plain();
  }
  return `${page.lines.join('\n').trimEnd()}\n`;
}
