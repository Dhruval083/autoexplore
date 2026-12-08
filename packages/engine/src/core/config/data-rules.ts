// data-rules.yaml: the values the explorer types and picks (docs/ARCHITECTURE.md, 7.14 and
// section 15). Read strictly, like the seed: a mistake is reported with its line.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { z } from 'zod';
import { hasErrors, SetupError, type Problem } from '../problems.js';
import { didYouMean } from '../text.js';
import { readYaml, type YamlFile } from '../yaml/read.js';

/** One rule of data-rules.yaml. */
export interface DataRule {
  /** Line of the rule in the file, for messages. */
  line: number;
  /** Set together with `field`: the rule is for one field of one screen. */
  screen?: string;
  /** The field's English label, for a rule of one screen. */
  field?: string;
  /** Words looked for in a field's test id, name, id or English label. */
  looksLike: string[];
  /** As the step writes it: `with:` text, `option:`, `date:`, yes or no, or a file. */
  use: string;
  /** Bad values, kept for negative journeys (Phase 6). */
  invalid: string[];
}

const words = z.array(z.string().transform((text) => text.trim())).transform((list) => list.filter((word) => word !== ''));

/** A value as written: `use: 25.00` and `use: yes` are text too, not a number or a yes. */
const written = z.union([z.string(), z.number(), z.boolean()]);

const ruleSchema = z.strictObject({
  'field looks like': z.union([words, z.string().transform((text) => [text.trim()])]).optional(),
  'on screen': z.string().optional(),
  field: z.string().optional(),
  use: written,
  invalid: z.array(written).optional(),
});

const schema = z.strictObject({ rules: z.array(ruleSchema).optional() });

const KNOWN_KEYS = ['rules', 'field looks like', 'on screen', 'field', 'use', 'invalid'];

export interface LoadedDataRules {
  rules?: DataRule[];
  problems: Problem[];
}

/** True when rule number `index` has no `use:` line at all. */
function useMissing(raw: object, index: string | number | undefined): boolean {
  const rules = (raw as { rules?: unknown }).rules;
  if (!Array.isArray(rules) || typeof index !== 'number') return false;
  const rule: unknown = rules[index];
  return typeof rule === 'object' && rule !== null && (rule as { use?: unknown }).use === undefined;
}

export function parseDataRules(yaml: YamlFile): LoadedDataRules {
  const problems: Problem[] = [...yaml.problems];
  if (hasErrors(problems)) return { problems };
  const raw: unknown = yaml.document.toJS() ?? {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    problems.push({ file: yaml.file, line: 1, severity: 'error', message: 'the data rules file must start with "rules:".', hint: 'Run "autoexplore init" in an empty folder to see a starter file.' });
    return { problems };
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const path = issue.path.map((part) => (typeof part === 'number' ? part : String(part)));
      if (issue.code === 'unrecognized_keys') {
        for (const key of issue.keys) problems.push({ file: yaml.file, line: yaml.lineOfKey(path, key), severity: 'error', message: `unknown setting "${key}".${didYouMean(key, KNOWN_KEYS)}` });
      } else if (path[path.length - 1] === 'use' && useMissing(raw, path[1])) {
        problems.push({ file: yaml.file, line: yaml.lineAt(path.slice(0, 2)), severity: 'error', message: 'each rule needs a "use:" line with the value to type or pick.' });
      } else {
        problems.push({ file: yaml.file, line: yaml.lineAt(path), severity: 'error', message: `${path.filter((part) => typeof part === 'string').join(' > ') || 'rules'}: ${issue.message}.` });
      }
    }
    return { problems };
  }

  // The text as the file has it: YAML would read 25.00 as 25 and yes as true.
  const textAt = (path: Array<string | number>, value: string | number | boolean): string => {
    if (typeof value === 'string') return value;
    const node = yaml.document.getIn(path, true);
    return isScalar(node) && typeof node.source === 'string' ? node.source : String(value);
  };

  const rules: DataRule[] = [];
  (result.data.rules ?? []).forEach((entry, index) => {
    const line = yaml.lineAt(['rules', index]);
    const looksLike = entry['field looks like'] ?? [];
    const screen = entry['on screen']?.trim();
    const field = entry.field?.trim();
    if ((screen === undefined) !== (field === undefined)) {
      problems.push({ file: yaml.file, line, severity: 'error', message: 'a rule for one field of one screen needs both "on screen:" and "field:".' });
      return;
    }
    if (looksLike.length === 0 && field === undefined) {
      problems.push({ file: yaml.file, line, severity: 'error', message: 'each rule needs "field looks like: [words]", or "on screen:" with "field:".' });
      return;
    }
    if (screen === '' || field === '') {
      problems.push({ file: yaml.file, line, severity: 'error', message: '"on screen:" and "field:" cannot be empty.' });
      return;
    }
    rules.push({
      line,
      ...(screen !== undefined ? { screen } : {}),
      ...(field !== undefined ? { field } : {}),
      looksLike: looksLike.map((word) => word.toLowerCase()),
      use: textAt(['rules', index, 'use'], entry.use),
      invalid: (entry.invalid ?? []).map((value, position) => textAt(['rules', index, 'invalid', position], value)),
    });
  });
  if (hasErrors(problems)) return { problems };
  return { rules, problems };
}

/** Reads the data rules of a workspace. A missing file gives no rules: the built-in ones still apply. */
export function loadDataRules(file: string): DataRule[] {
  if (!existsSync(file)) return [];
  const loaded = parseDataRules(readYaml(readFileSync(file, 'utf8'), file));
  if (!loaded.rules || hasErrors(loaded.problems)) throw new SetupError('The data rules file has mistakes.', loaded.problems);
  return loaded.rules;
}

const plainWords = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

const NEW_FILE = `# Sample values for form fields. The explorer reads this file (docs/ARCHITECTURE.md, 7.14).
rules:
`;

/**
 * Saves values a person gave for fields of one screen as rules of that screen (5.3): a rule
 * for the same field of the same screen is replaced, a new one is added at the end. The rest
 * of the file, comments included, is kept as it was.
 */
export function saveScreenRules(file: string, screen: string, values: ReadonlyArray<{ field: string; use: string }>): void {
  if (values.length === 0) return;
  const text = existsSync(file) ? readFileSync(file, 'utf8') : NEW_FILE;
  let document = parseDocument(text);
  if (document.errors.length > 0) throw new SetupError(`${file} has a YAML mistake, so the values could not be saved in it. Fix the file, then answer again.`);
  // An empty file has no map to add to: it starts like a new one.
  if (!isMap(document.contents)) document = parseDocument(NEW_FILE);
  if (!isSeq(document.get('rules', true))) document.set('rules', document.createNode([]));
  const rules = document.get('rules', true);
  if (!isSeq(rules)) return;
  for (const value of values) {
    const known = rules.items.find(
      (item) => isMap(item) && plainWords(String(item.get('on screen') ?? '')) === plainWords(screen) && plainWords(String(item.get('field') ?? '')) === plainWords(value.field),
    );
    if (isMap(known)) {
      known.set('use', value.use);
      continue;
    }
    rules.items.push(document.createNode({ 'on screen': screen, field: value.field, use: value.use }));
  }
  writeFileSync(file, document.toString({ lineWidth: 0 }), 'utf8');
}
