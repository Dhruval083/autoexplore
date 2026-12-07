// Reads YAML written by people, with every value kept as text.
//
// The text-only schema matters: `25.00` stays "25.00" and `yes` stays "yes", exactly as typed
// (docs/ARCHITECTURE.md, section 3). Line numbers are kept so a mistake can be pointed at.
import { isMap, isScalar, LineCounter, parseDocument, type Document, type Node } from 'yaml';
import type { Problem } from '../problems.js';

export interface YamlFile {
  file: string;
  text: string;
  document: Document.Parsed;
  /** Syntax problems. When there is an error here the content cannot be trusted. */
  problems: Problem[];
  lineOf(node: Node | null | undefined): number;
  /** Line of the value at a path such as ['app', 'base url']. 0 when there is none. */
  lineAt(path: ReadonlyArray<string | number>): number;
  /** Line of a key inside the map at `path`. */
  lineOfKey(path: ReadonlyArray<string | number>, key: string): number;
}

/** Says a YAML syntax error in plain words, with a way to fix it. */
function friendly(code: string, message: string): { message: string; hint?: string } {
  switch (code) {
    case 'TAB_AS_INDENT':
      return { message: 'a tab is used to indent this line.', hint: 'Indent with two spaces, never tabs.' };
    case 'BAD_INDENT':
      return { message: 'the indentation is wrong.', hint: 'Detail lines sit two spaces under their step.' };
    case 'DUPLICATE_KEY':
      return { message: 'this line is written twice in the same step or section.' };
    case 'BLOCK_AS_IMPLICIT_KEY':
    case 'MULTILINE_IMPLICIT_KEY':
      return {
        message: 'this line cannot be read. It may hold a second ": " or be indented wrongly.',
        hint: 'Put a name that contains a colon in double quotes: - click: "Step 2: Details"',
      };
    case 'MISSING_CHAR':
      return { message: 'something is missing on this line, usually a ":" after the command or a closing quote.' };
    default: {
      const first = message.split('\n')[0] ?? message;
      return { message: first.replace(/ at line \d+, column \d+:?$/, '.') };
    }
  }
}

export function readYaml(text: string, file: string): YamlFile {
  const lineCounter = new LineCounter();
  const document = parseDocument(text, { lineCounter, schema: 'failsafe', uniqueKeys: true, prettyErrors: true });
  const seen = new Set<number>();
  const problems: Problem[] = [];
  for (const error of document.errors) {
    const line = error.linePos?.[0].line ?? 0;
    // One broken line often produces several errors. The first one per line is enough.
    if (seen.has(line)) continue;
    seen.add(line);
    problems.push({ file, line, severity: 'error', ...friendly(error.code, error.message) });
  }

  const lineOf = (node: Node | null | undefined): number => {
    const start = node?.range?.[0];
    return start === undefined ? 0 : lineCounter.linePos(start).line;
  };

  return {
    file,
    text,
    document,
    problems,
    lineOf,
    lineAt: (path) => lineOf(document.getIn(path, true) as Node | undefined),
    lineOfKey: (path, key) => {
      const parent = path.length === 0 ? document.contents : document.getIn(path, true);
      if (!isMap(parent)) return 0;
      const pair = parent.items.find((item) => isScalar(item.key) && String(item.key.value) === key);
      return pair ? lineOf(pair.key as Node) : 0;
    },
  };
}
