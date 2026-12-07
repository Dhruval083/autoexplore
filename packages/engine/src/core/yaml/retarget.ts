// `autoexplore retarget`: changes one target into another in every journey that uses it
// (owner decision D-43). Only the target text on its own line is rewritten, so comments,
// order and spacing of the files stay exactly as they were.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { WorkspacePaths } from '../config/workspace.js';
import { formatTarget, parseTarget } from '../selectors/grammar.js';
import { listYamlFiles, readJourneyFile } from './files.js';

export interface RetargetOptions {
  from: string;
  to: string;
  /** Limit the change to this folder. Default: every journey and shared flow. */
  folder?: string;
  dryRun: boolean;
  includeManual: boolean;
}

export interface RetargetHit {
  file: string;
  lines: number[];
}

export interface RetargetResult {
  /** Files that were changed, or would be with --dry-run. */
  changed: RetargetHit[];
  /** Files in journeys/manual/ that use the target and were left alone. */
  leftAlone: RetargetHit[];
  /** Lines that use the target but are written in a way that could not be rewritten safely. */
  unreadable: RetargetHit[];
  steps: number;
}

/** Quotes a target for YAML when it would otherwise be misread. */
function yamlSafe(target: string): string {
  const risky = /: | #|^[-#*&[{!|>'"%@`]/.test(target);
  return risky ? `"${target.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : target;
}

export function retarget(paths: WorkspacePaths, options: RetargetOptions): RetargetResult {
  const from = parseTarget(options.from);
  const to = parseTarget(options.to);
  if (!from.ok) throw new Error(`--from "${options.from}": ${from.message}.`);
  if (!to.ok) throw new Error(`--to "${options.to}": ${to.message}.`);
  const wanted = formatTarget(from.target);
  const replacement = formatTarget(to.target);

  const result: RetargetResult = { changed: [], leftAlone: [], unreadable: [], steps: 0 };
  const folder = options.folder ? path.resolve(options.folder) : paths.journeys;
  for (const file of listYamlFiles(folder)) {
    const parsed = readJourneyFile(file);
    if (!parsed.journey) continue;
    const hits = parsed.journey.steps
      .flatMap((step) => [...step.targets, ...step.ignore])
      .filter((entry) => formatTarget(entry.target) === wanted);
    if (hits.length === 0) continue;

    const manual = !path.relative(paths.manual, file).startsWith('..');
    if (manual && !options.includeManual) {
      result.leftAlone.push({ file, lines: hits.map((hit) => hit.line) });
      continue;
    }

    const text = readFileSync(file, 'utf8');
    const newline = text.includes('\r\n') ? '\r\n' : '\n';
    const lines = text.split(/\r?\n/);
    const done: number[] = [];
    const failed: number[] = [];
    for (const hit of hits) {
      const current = lines[hit.line - 1] ?? '';
      const at = current.indexOf(hit.target.raw);
      if (at < 0) {
        failed.push(hit.line);
        continue;
      }
      const quoted = current[at - 1] === '"' || current[at - 1] === "'";
      const written = quoted ? replacement.replace(/"/g, '\\"') : yamlSafe(replacement);
      lines[hit.line - 1] = `${current.slice(0, at)}${written}${current.slice(at + hit.target.raw.length)}`;
      done.push(hit.line);
    }
    if (failed.length > 0) result.unreadable.push({ file, lines: failed });
    if (done.length === 0) continue;
    result.changed.push({ file, lines: done });
    result.steps += done.length;
    if (!options.dryRun) writeFileSync(file, lines.join(newline), 'utf8');
  }
  return result;
}
