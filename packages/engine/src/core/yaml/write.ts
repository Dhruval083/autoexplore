// Writes a journey or shared flow as YAML text, in the layout of docs/YAML_COMMANDS.md,
// section 2. Used by the recorder now, and by the explorer and the guide compiler later, so
// every tool writes files that look the same.
//
// Journey files are read with every value kept as text (read.ts). So a value is written
// plain whenever it reads back unchanged, and in double quotes otherwise. That is tested by
// reading it back, not by a list of rules that could miss a case.
import { parseDocument } from 'yaml';
import { findCommand } from '../commands/registry.js';
import { formatTarget } from '../selectors/grammar.js';
import { DEFAULT_DATA, type FileKind, type JourneyFile, type Step } from './model.js';

/** One step as a tool writes it. Targets are in their written form, such as `testid=amount`. */
export interface WrittenStep {
  command: string;
  /** The words after the colon. Empty for a bare step such as `- snapshot`. */
  name: string;
  targets: string[];
  /** The command's own lines, such as `with` or `route`, in the order to write them. */
  details: Record<string, string>;
  /** Targets left out of a `snapshot`. */
  ignore?: string[];
  optional?: boolean;
  /** As written, such as `30 seconds`. */
  timeout?: string;
  note?: string;
}

export interface WrittenJourney {
  kind: Exclude<FileKind, 'guide'>;
  title: string;
  about?: string;
  tags?: string[];
  /** Shared flows to run first. Left out of a flow when empty. */
  use: string[];
  /** `default` and names of mocks (docs/ARCHITECTURE.md, 18.4). Left out when it is only the default. */
  runWith?: readonly string[];
  steps: WrittenStep[];
}

function readsBackAs(written: string, text: string): boolean {
  const document = parseDocument(`k: ${written}\n`, { schema: 'failsafe' });
  return document.errors.length === 0 && document.get('k') === text;
}

/** A value for the right-hand side of `key: value`, quoted only when it has to be. */
export function yamlText(text: string): string {
  const plain = text.trim() === text && text !== '' && !/[\n\r\t]/.test(text);
  if (plain && readsBackAs(text, text)) return text;
  const quoted = JSON.stringify(text);
  return readsBackAs(quoted, text) ? quoted : JSON.stringify(Array.from(text, (character) => (character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? ' ' : character)).join(''));
}

/** `[a, b]` for short words, as tags are written. */
function inlineList(items: readonly string[]): string {
  const simple = items.every((item) => /^[\w./-]+$/.test(item));
  return simple ? `[${items.join(', ')}]` : `[${items.map((item) => JSON.stringify(item)).join(', ')}]`;
}

/** The `run with:` line, or null when the journey is played with the default data only. */
export function runWithLine(names: readonly string[] | undefined): string | null {
  if (names === undefined || names.length === 0 || (names.length === 1 && names[0] === DEFAULT_DATA)) return null;
  return `run with: ${inlineList(names)}`;
}

/**
 * The text of a journey file with another `run with:` line. Every other line stays as it was,
 * with its comments. The line stands under `use:`.
 */
export function withRunWith(text: string, names: readonly string[]): string {
  const lines = text.split('\n');
  /** The lines that belong to a header key: its own, and the indented or listed ones under it. */
  const blockOf = (key: RegExp): { start: number; end: number } | null => {
    const start = lines.findIndex((line) => key.test(line));
    if (start < 0) return null;
    let end = start + 1;
    while (end < lines.length && /^(\s+\S|-\s)/.test(lines[end] as string)) end += 1;
    return { start, end };
  };
  const old = blockOf(/^run with\s*:/i);
  if (old) lines.splice(old.start, old.end - old.start);
  const line = runWithLine(names);
  if (line !== null) {
    const after = blockOf(/^use\s*:/i) ?? blockOf(/^journey\s*:/i);
    lines.splice(after ? after.end : 0, 0, line);
  }
  return lines.join('\n');
}

function targetLines(key: string, targets: readonly string[]): string[] {
  if (targets.length === 1) return [`    ${key}: ${yamlText(targets[0] as string)}`];
  return [`    ${key}:`, ...targets.map((target) => `      - ${yamlText(target)}`)];
}

function stepLines(step: WrittenStep): string[] {
  const lines: string[] = [];
  const head = step.name === '' ? step.command : `${step.command}: ${yamlText(step.name)}`;
  const hasMore = step.targets.length > 0 || Object.keys(step.details).length > 0 || (step.ignore?.length ?? 0) > 0 || step.optional || step.timeout || step.note;
  // A bare word with lines under it must end in a colon to be a step with details.
  lines.push(`  - ${step.name === '' && hasMore ? `${step.command}:` : head}`);
  // `route:` reads best right under `on screen:`; everything else comes after the target.
  const first = step.command === 'on screen' ? ['route'] : [];
  for (const key of first) if (step.details[key] !== undefined) lines.push(`    ${key}: ${yamlText(step.details[key])}`);
  if (step.targets.length > 0) lines.push(...targetLines('target', step.targets));
  for (const [key, value] of Object.entries(step.details)) {
    if (!first.includes(key)) lines.push(`    ${key}: ${yamlText(value)}`);
  }
  if (step.ignore && step.ignore.length > 0) lines.push(...targetLines('ignore', step.ignore));
  if (step.optional) lines.push('    optional: yes');
  if (step.timeout) lines.push(`    timeout: ${yamlText(step.timeout)}`);
  if (step.note) lines.push(`    note: ${yamlText(step.note)}`);
  return lines;
}

/** The whole file as text, ending with a line break. */
export function formatJourney(journey: WrittenJourney): string {
  const lines: string[] = [`${journey.kind}: ${yamlText(journey.title)}`];
  if (journey.about) lines.push(`about: ${yamlText(journey.about)}`);
  if (journey.tags && journey.tags.length > 0) lines.push(`tags: ${inlineList(journey.tags)}`);
  if (journey.kind === 'journey' || journey.use.length > 0) {
    lines.push(`use: ${journey.use.length === 1 ? (journey.use[0] as string) : inlineList(journey.use)}`);
  }
  const runWith = runWithLine(journey.runWith);
  if (journey.kind === 'journey' && runWith !== null) lines.push(runWith);
  if (journey.kind === 'journey') lines.push('');
  lines.push('steps:');
  for (const step of journey.steps) lines.push(...stepLines(step));
  return `${lines.join('\n')}\n`;
}

/** A step that was read from a file, in the form the writer takes. Comments are not kept. */
export function toWrittenStep(step: Step): WrittenStep {
  const command = findCommand(step.command);
  const details: Record<string, string> = {};
  for (const key of Object.keys(command?.details ?? {})) {
    const value = step.details[key];
    if (value !== undefined) details[key] = value;
  }
  for (const [key, value] of Object.entries(step.details)) if (details[key] === undefined) details[key] = value;
  return {
    command: step.command,
    name: step.name,
    targets: step.targets.map((entry) => formatTarget(entry.target)),
    details,
    ...(step.ignore.length > 0 ? { ignore: step.ignore.map((entry) => formatTarget(entry.target)) } : {}),
    ...(step.optional ? { optional: true } : {}),
    ...(step.timeoutMs !== undefined ? { timeout: step.timeoutMs % 1000 === 0 ? `${step.timeoutMs / 1000} seconds` : `${step.timeoutMs} ms` } : {}),
    ...(step.note ? { note: step.note } : {}),
  };
}

/** The steps of a file that was read, ready to be written again at the start of another. */
export function toWrittenSteps(file: Pick<JourneyFile, 'steps'>): WrittenStep[] {
  return file.steps.map(toWrittenStep);
}
