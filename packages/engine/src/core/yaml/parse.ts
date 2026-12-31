// Reads a journey, shared flow or guide file and checks it against the command registry.
// Every mistake comes back with its line and a way to fix it; nothing here throws.
import { isMap, isScalar, isSeq, type Node, type Pair, type YAMLMap } from 'yaml';
import { findCommand, commandNames, IGNORE_LINE, linesFor, stepLines } from '../commands/registry.js';
import type { CommandDef } from '../commands/types.js';
import { hasErrors, type Problem } from '../problems.js';
import { parseTarget } from '../selectors/grammar.js';
import { didYouMean, parseDuration, parseYesNo } from '../text.js';
import type { FileKind, JourneyFile, Step, StepTarget } from './model.js';
import { MOCK_NAME, stepLabel } from './model.js';
import { readYaml, type YamlFile } from './read.js';

export interface ParsedFile {
  /** Present when the file could be read well enough to run or to inspect. */
  journey?: JourneyFile;
  problems: Problem[];
}

const HEADER_KEYS: Record<FileKind, string[]> = {
  journey: ['journey', 'about', 'tags', 'use', 'run with', 'steps', 'meta'],
  flow: ['flow', 'about', 'tags', 'use', 'steps', 'meta'],
  guide: ['guide', 'about', 'use', 'go through', 'save as', 'meta'],
};

function scalarText(node: unknown): string | undefined {
  return isScalar(node) ? String(node.value ?? '').trim() : undefined;
}

function keyText(pair: Pair): string {
  return (scalarText(pair.key) ?? '').replace(/\s+/g, ' ').toLowerCase();
}

/** Reads `x`, `[a, b]` or a block list as a list of texts. */
function textList(node: unknown): string[] | undefined {
  const single = scalarText(node);
  if (single !== undefined) return single === '' ? [] : [single];
  if (isSeq(node)) {
    const items = node.items.map((item) => scalarText(item));
    return items.every((item): item is string => item !== undefined) ? items : undefined;
  }
  return undefined;
}

class Reader {
  readonly problems: Problem[];
  private readonly yaml: YamlFile;

  constructor(yaml: YamlFile) {
    this.yaml = yaml;
    this.problems = [...yaml.problems];
  }

  line(node: unknown): number {
    return this.yaml.lineOf(node as Node);
  }

  error(node: unknown, message: string, hint?: string): void {
    this.problems.push({ file: this.yaml.file, line: this.line(node), severity: 'error', message, ...(hint ? { hint } : {}) });
  }

  errorAt(line: number, message: string, hint?: string): void {
    this.problems.push({ file: this.yaml.file, line, severity: 'error', message, ...(hint ? { hint } : {}) });
  }

  targets(node: unknown, what: string): StepTarget[] {
    const entries: Array<{ text: string; node: unknown }> = [];
    if (isSeq(node)) {
      for (const item of node.items) {
        const text = scalarText(item);
        if (text === undefined) this.error(item, `each entry under "${what}:" must be one target on one line.`);
        else entries.push({ text, node: item });
      }
    } else {
      const text = scalarText(node);
      if (text === undefined) this.error(node, `"${what}:" must be one target, or a list of targets.`);
      else entries.push({ text, node });
    }
    const targets: StepTarget[] = [];
    for (const entry of entries) {
      if (entry.text === '') {
        this.error(entry.node, `"${what}:" is empty.`, 'Write a target after it, such as testid=amount-input. See docs/YAML_COMMANDS.md, section 6.');
        continue;
      }
      const parsed = parseTarget(entry.text);
      if (parsed.ok) targets.push({ target: parsed.target, line: this.line(entry.node) });
      else this.error(entry.node, `target "${entry.text}": ${parsed.message}.`);
    }
    return targets;
  }

  private checkValue(node: unknown, what: string, text: string, check: CommandDef['nameCheck']): void {
    if (!check) return;
    const result = check.safeParse(text);
    if (!result.success) this.error(node, `${what} ${result.error.issues[0]?.message ?? 'is not written correctly'}.`);
  }

  private bareStep(item: unknown, word: string): Step | undefined {
    const command = findCommand(word);
    if (!command) {
      this.error(item, `unknown command "${word}".${didYouMean(word, commandNames)}`);
      return undefined;
    }
    if (command.form === 'named') {
      this.error(item, `"${command.name}" needs something after it.`, `Write it as "- ${command.docs[0]?.example[0]?.replace(/^- /, '') ?? `${command.name}: ...`}".`);
      return undefined;
    }
    return { command: command.name, name: '', line: this.line(item), targets: [], ignore: [], details: {}, detailLines: {}, optional: false };
  }

  private mapStep(item: YAMLMap): Step | undefined {
    const first = item.items[0];
    if (!first) {
      this.error(item, 'this step is empty.');
      return undefined;
    }
    const word = keyText(first);
    const command = findCommand(word);
    if (!command) {
      this.error(first.key, `unknown command "${word}".${didYouMean(word, commandNames)}`);
      return undefined;
    }
    const name = scalarText(first.value);
    if (name === undefined) {
      this.error(first.key, `the words after "${command.name}:" must be on the same line.`);
      return undefined;
    }
    const step: Step = { command: command.name, name, line: this.line(first.key), targets: [], ignore: [], details: {}, detailLines: {}, optional: false };
    const label = stepLabel(step);

    if (command.form === 'bare' && name !== '') {
      this.error(first.key, `"${command.name}" takes nothing after it. Write it as "- ${command.name}".`);
    }
    if (command.form === 'named' && name === '') {
      this.error(first.key, `"${command.name}:" needs something after the colon.`, `For example "${command.docs[0]?.example[0] ?? `- ${command.name}: ...`}".`);
    } else if (name !== '') {
      this.checkValue(first.key, `"${label}":`, name, command.nameCheck);
    }

    let hasTargetLine = false;
    for (const pair of item.items.slice(1)) {
      const key = keyText(pair);
      const text = scalarText(pair.value);
      if (key === 'target') {
        hasTargetLine = true;
        if (command.target === 'none') {
          this.problems.push({ file: this.yaml.file, line: this.line(pair.key), severity: 'warning', message: `"${command.name}" does not use a target. The "target:" line is ignored.` });
        } else {
          step.targets = this.targets(pair.value, 'target');
        }
        continue;
      }
      if (key === IGNORE_LINE && command.name === 'snapshot') {
        step.ignore = this.targets(pair.value, IGNORE_LINE);
        continue;
      }
      const shared = stepLines.find((line) => line.name === key);
      const own = command.details[key];
      if (!shared && !own) {
        this.error(pair.key, `"${key}:" is not a line that "${command.name}" can have.${didYouMean(key, linesFor(command))}`);
        continue;
      }
      if (text === undefined) {
        this.error(pair.key, `"${key}:" must be followed by its value on the same line.`);
        continue;
      }
      if (shared) {
        this.checkValue(pair.value ?? pair.key, `"${key}: ${text}"`, text, shared.check);
        if (key === 'optional') step.optional = parseYesNo(text) ?? false;
        if (key === 'timeout') {
          const ms = parseDuration(text);
          if (ms !== undefined) step.timeoutMs = ms;
        }
        if (key === 'note') step.note = text;
        continue;
      }
      if (own) {
        this.checkValue(pair.value ?? pair.key, `"${key}: ${text}"`, text, own.check);
        step.details[key] = text;
        step.detailLines[key] = this.line(pair.key);
      }
    }

    for (const [key, detail] of Object.entries(command.details)) {
      const instead = detail.neededUnless;
      if (detail.needed && step.details[key] === undefined && (instead === undefined || step.details[instead] === undefined)) {
        this.errorAt(
          step.line,
          instead === undefined ? `step "${label}" has no "${key}:" line.` : `step "${label}" has neither an "${key}:" nor a "${instead}:" line.`,
          `Add it under the step. For example:\n  ${(command.docs[0]?.example ?? []).join('\n  ')}`,
        );
      }
    }
    if (command.target === 'needed' && step.targets.length === 0 && !hasTargetLine) {
      this.errorAt(step.line, `step "${label}" has no target.`, 'Add a "target:" line under it, or record the step with "autoexplore record".');
    }
    if (command.target === 'route or target' && step.details['route'] === undefined && step.targets.length === 0 && !hasTargetLine) {
      this.errorAt(step.line, `step "${label}" has neither a "route:" nor a "target:" line.`, 'Add "route:" with the address the page must be on. For a dialog add "target: dialog".');
    }
    return step;
  }

  steps(node: unknown): Step[] {
    if (!isSeq(node)) {
      this.error(node, '"steps:" must be followed by a list of steps, each starting with "- ".');
      return [];
    }
    const steps: Step[] = [];
    for (const item of node.items) {
      let step: Step | undefined;
      const word = scalarText(item);
      if (word !== undefined) step = this.bareStep(item, word.replace(/\s+/g, ' ').toLowerCase());
      else if (isMap(item)) step = this.mapStep(item);
      else this.error(item, 'a step must be a command, such as "- click: Next".');
      if (step) steps.push(step);
    }
    return steps;
  }
}

/** Reads the text of a journey, flow or guide file. */
export function parseJourneyText(text: string, file: string): ParsedFile {
  const yaml = readYaml(text, file);
  const reader = new Reader(yaml);
  // A file that cannot be read as YAML would only produce misleading follow-up messages.
  if (hasErrors(yaml.problems)) return { problems: reader.problems };
  const root = yaml.document.contents;
  if (!isMap(root)) {
    reader.errorAt(1, 'the file must start with "journey:", "flow:" or "guide:".', 'See docs/YAML_COMMANDS.md, section 2.');
    return { problems: reader.problems };
  }

  const pairs = new Map<string, Pair>();
  for (const pair of root.items) pairs.set(keyText(pair), pair);
  const kind: FileKind | undefined = pairs.has('journey') ? 'journey' : pairs.has('flow') ? 'flow' : pairs.has('guide') ? 'guide' : undefined;
  if (!kind) {
    reader.errorAt(1, 'the file must start with "journey:", "flow:" or "guide:".', 'See docs/YAML_COMMANDS.md, section 2.');
    return { problems: reader.problems };
  }
  for (const [key, pair] of pairs) {
    if (!HEADER_KEYS[kind].includes(key)) reader.error(pair.key, `"${key}:" is not a line a ${kind} file can start with.${didYouMean(key, HEADER_KEYS[kind])}`);
  }

  const titlePair = pairs.get(kind) as Pair;
  const title = scalarText(titlePair.value) ?? '';
  if (title === '') reader.error(titlePair.key, `"${kind}:" needs a title after it.`);

  const about = scalarText(pairs.get('about')?.value);
  const tags = pairs.has('tags') ? textList(pairs.get('tags')?.value) : [];
  if (tags === undefined) reader.error(pairs.get('tags')?.key, '"tags:" must be a list of words, such as [paynow, positive].');

  let use: string[] = [];
  const usePair = pairs.get('use');
  if (usePair) {
    const list = textList(usePair.value);
    if (list === undefined) reader.error(usePair.key, '"use:" must be one shared flow, or a list of them.');
    else use = list;
    for (const name of use) {
      if (!/^[\w-]+(\/[\w-]+)*$/.test(name)) reader.error(usePair.key, `"use: ${name}" is not the name of a shared flow. Write it like common/login.`);
    }
  } else if (kind === 'journey') {
    reader.errorAt(reader.line(titlePair.key), 'the journey has no "use:" line.', 'Add "use: common/login". Write "use: []" only for a journey that must start logged out.');
  }

  let runWith: string[] | undefined;
  const runWithPair = kind === 'journey' ? pairs.get('run with') : undefined;
  if (runWithPair) {
    const list = textList(runWithPair.value);
    if (list === undefined || list.length === 0) reader.error(runWithPair.key, '"run with:" must be a list of names, such as [default, card-empty].', '"default" is the app\'s own data. The other names are mocks from mocks.yaml.');
    else runWith = list;
    for (const name of runWith ?? []) {
      if (!MOCK_NAME.test(name)) reader.error(runWithPair.key, `"run with: ${name}" is not the name of a mock. Names have letters, digits, - and _ only.`);
    }
  }

  let steps: Step[] = [];
  if (kind === 'guide') {
    // Guides are turned into journeys by `autoexplore guide`, which is built in a later phase.
    // Only their outline is checked here.
    const through = pairs.get('go through');
    if (!through || !isSeq(through.value)) reader.errorAt(reader.line(through?.key ?? titlePair.key), 'a guide needs a "go through:" list of waypoints.');
    if (!scalarText(pairs.get('save as')?.value)) reader.errorAt(reader.line(pairs.get('save as')?.key ?? titlePair.key), 'a guide needs a "save as:" line with the path of the journey to write.');
  } else {
    const stepsPair = pairs.get('steps');
    if (!stepsPair) reader.errorAt(reader.line(titlePair.key), `the ${kind} has no "steps:" list.`);
    else steps = reader.steps(stepsPair.value);
    if (stepsPair && steps.length === 0 && !hasErrors(reader.problems)) reader.error(stepsPair.key, 'the "steps:" list is empty.');
  }

  const journey: JourneyFile = { kind, file, title, ...(about ? { about } : {}), tags: tags ?? [], use, ...(runWith ? { runWith } : {}), steps, text };
  return { journey, problems: reader.problems };
}
