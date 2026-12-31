// Reads mocks.yaml (docs/ARCHITECTURE.md, 18.1). Every mistake comes back with its line; what
// needs the front end's folder (names, files, codes) is checked in book.ts.
import { isMap, isScalar, type Node, type Pair, type Scalar, type YAMLMap } from 'yaml';
import { DEFAULT_DATA, didYouMean, hasErrors, MOCK_NAME, MOCK_SCOPES, parseYesNo, readYaml, type MockScope, type Problem } from '../core/index.js';
import { PLAIN_NAME, type CodeText, type MockApi, type MockEntry } from './model.js';

/** The words of a mock that are not names of APIs. */
export const MOCK_KEYS = ['main api', 'try on', 'skip', 'note'] as const;
/** The lines under an API. */
export const API_KEYS = ['file', 'response code', 'response description', 'status'] as const;

export interface MocksFile {
  mocks: MockEntry[];
  problems: Problem[];
}

/** One word without quotes is a name of constant.ts. Quotes, a number or several words are the text itself. */
function codeText(node: Scalar): CodeText {
  if (node.type !== 'PLAIN') return { kind: 'text', value: String(node.value ?? '').trim() };
  // As written: YAML reads 00000 as the number 0.
  const value = (node.source ?? String(node.value ?? '')).trim();
  return { kind: PLAIN_NAME.test(value) ? 'name' : 'text', value };
}

export function parseMocks(text: string, file: string): MocksFile {
  const yaml = readYaml(text, file);
  const problems: Problem[] = [...yaml.problems];
  const mocks: MockEntry[] = [];
  if (hasErrors(problems)) return { mocks, problems };
  const lineOf = (node: unknown): number => yaml.lineOf(node as Node);
  const error = (node: unknown, message: string, hint?: string): void => {
    problems.push({ file, line: lineOf(node), severity: 'error', message, ...(hint ? { hint } : {}) });
  };
  const root = yaml.document.contents;
  if (root === null || (isScalar(root) && String(root.value ?? '') === '')) return { mocks, problems };
  if (!isMap(root)) {
    problems.push({ file, line: 1, severity: 'error', message: 'the file must be a list of mocks by name, such as "card-empty:" with its APIs under it.', hint: 'See docs/ARCHITECTURE.md, section 18.1.' });
    return { mocks, problems };
  }
  const textOf = (node: unknown): string | undefined => (isScalar(node) ? String(node.value ?? '').trim() : undefined);
  const keyOf = (pair: Pair): string => textOf(pair.key) ?? '';

  const readApi = (api: string, pair: Pair): MockApi | undefined => {
    const line = lineOf(pair.key);
    const short = textOf(pair.value);
    if (short !== undefined) {
      if (short !== '') return { api, file: short, line };
      error(pair.key, `"${api}:" needs a JSON file after it, such as accounts/mocks/card-empty.json.`);
      return undefined;
    }
    if (!isMap(pair.value)) {
      error(pair.key, `"${api}:" must be followed by a JSON file, or by the lines file, response code and response description.`);
      return undefined;
    }
    const result: MockApi = { api, file: '', line };
    let good = true;
    for (const entry of (pair.value as YAMLMap).items) {
      const key = keyOf(entry).replace(/\s+/g, ' ').toLowerCase();
      const value = textOf(entry.value);
      if (!(API_KEYS as readonly string[]).includes(key)) {
        error(entry.key, `"${keyOf(entry)}:" is not a line an API can have.${didYouMean(key, API_KEYS)}`, `It can have: ${API_KEYS.join(', ')}.`);
        good = false;
      } else if (value === undefined || value === '') {
        error(entry.key, `"${key}:" must be followed by its value on the same line.`);
        good = false;
      } else if (key === 'file') result.file = value;
      else if (key === 'response code') result.code = codeText(entry.value as Scalar);
      else if (key === 'response description') result.description = codeText(entry.value as Scalar);
      else if (/^[1-5]\d\d$/.test(value)) result.status = Number(value);
      else {
        error(entry.key, `"status: ${value}" is not an HTTP status, such as 500.`);
        good = false;
      }
    }
    if (good && result.file === '') {
      error(pair.key, `"${api}:" has no "file:" line.`);
      return undefined;
    }
    return good ? result : undefined;
  };

  for (const pair of root.items) {
    const name = keyOf(pair);
    if (name === DEFAULT_DATA || !MOCK_NAME.test(name)) {
      error(pair.key, name === DEFAULT_DATA ? '"default" means the app\'s own data, so a mock cannot have that name.' : `"${name}" is not a name for a mock. Use letters, digits, - and _ only, such as card-empty.`);
      continue;
    }
    if (!isMap(pair.value)) {
      error(pair.key, `the mock "${name}" has no APIs under it.`, 'Write one line per API: its name in API_ROUTE, then the JSON file.');
      continue;
    }
    const entry: MockEntry = { name, line: lineOf(pair.key), apis: [], skip: false };
    let good = true;
    for (const item of pair.value.items) {
      const key = keyOf(item);
      const word = key.replace(/\s+/g, ' ').toLowerCase();
      if (!(MOCK_KEYS as readonly string[]).includes(word)) {
        if (/\s/.test(key)) {
          error(item.key, `"${key}:" is not a line a mock can have.${didYouMean(word, MOCK_KEYS)}`, `It can have names of APIs, and: ${MOCK_KEYS.join(', ')}.`);
          good = false;
          continue;
        }
        const api = readApi(key, item);
        if (api) entry.apis.push(api);
        else good = false;
        continue;
      }
      const value = textOf(item.value) ?? '';
      if (word === 'main api') entry.mainApi = value;
      else if (word === 'skip') {
        const yes = parseYesNo(value);
        if (yes === undefined) {
          error(item.key, `"skip: ${value}" must be yes or no.`);
          good = false;
        } else entry.skip = yes;
      } else if (word === 'try on') {
        if ((MOCK_SCOPES as readonly string[]).includes(value.toLowerCase())) entry.tryOn = value.toLowerCase() as MockScope;
        else {
          error(item.key, `"try on: ${value}" must be one of: ${MOCK_SCOPES.join(', ')}.`);
          good = false;
        }
      }
    }
    if (good && entry.apis.length === 0) {
      error(pair.key, `the mock "${name}" has no APIs under it.`, 'Write one line per API: its name in API_ROUTE, then the JSON file.');
      good = false;
    }
    if (good && entry.mainApi !== undefined && !entry.apis.some((api) => api.api === entry.mainApi)) {
      error(pair.key, `"main api: ${entry.mainApi}" is not one of the APIs of "${name}".${didYouMean(entry.mainApi, entry.apis.map((api) => api.api))}`);
      good = false;
    }
    if (good) mocks.push(entry);
  }
  return { mocks, problems };
}
