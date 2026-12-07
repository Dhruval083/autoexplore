// Writes the reports of a run into the workspace: the HTML page, results.json and the
// test-id worklist.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderRunReport } from './html.js';
import type { RunRecord } from './results.js';
import { worklistFromRun, worklistMarkdown } from './worklist.js';

export interface ReportPaths {
  folder: string;
  html: string;
  json: string;
  worklist: string;
}

export function reportPaths(reportsFolder: string, runId: string): ReportPaths {
  const folder = path.join(reportsFolder, runId);
  return { folder, html: path.join(folder, 'index.html'), json: path.join(folder, 'results.json'), worklist: path.join(reportsFolder, 'testid-worklist.md') };
}

/** Writes a file in one move, so a crash can never leave half a file behind. */
export function writeWhole(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, content, 'utf8');
  renameSync(temporary, file);
}

/** Deep copy of a value with every text passed through `mask`. */
function masked<T>(value: T, mask: (text: string) => string): T {
  if (typeof value === 'string') return mask(value) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => masked(item, mask)) as unknown as T;
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, masked(item, mask)])) as T;
  }
  return value;
}

export function writeRunReport(run: RunRecord, options: { workspaceRoot: string; reportsFolder: string; mask: (text: string) => string }): ReportPaths {
  const paths = reportPaths(options.reportsFolder, run.id);
  const safe = masked(run, options.mask);
  writeWhole(paths.json, `${JSON.stringify(safe, null, 2)}\n`);
  writeWhole(paths.html, renderRunReport(safe, { workspaceRoot: options.workspaceRoot, reportFolder: paths.folder, mask: options.mask }));
  writeWhole(paths.worklist, worklistMarkdown(worklistFromRun(safe, options.workspaceRoot), `run ${run.id}`));
  return paths;
}
