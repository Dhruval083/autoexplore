// Saves a recording as a journey or a shared flow (docs/ARCHITECTURE.md, section 9.4).
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { formatJourney, inspectJourney, parseJourneyText, type Problem, type Workspace, type WrittenStep } from '../core/index.js';

export interface SaveRequest {
  workspace: Workspace;
  kind: 'journey' | 'flow';
  /** The path given to `--name` or `--flow`, without `.yaml`: `pay-and-transfer/paynow/mobile-happy`. */
  name: string;
  title?: string;
  /** Shared flows the journey runs first. */
  use: string[];
  /** Steps that come before the recorded ones: the `open` of a login flow, or the journey named by `--after`. */
  before: WrittenStep[];
  steps: WrittenStep[];
}

export interface SavedRecording {
  file: string;
  text: string;
  /** Where the file that was there before has been kept. */
  backup?: string;
  /** What `lint` says about the new file. */
  problems: Problem[];
}

/** `mobile-happy` becomes "Mobile happy". */
export function titleFromName(name: string): string {
  const last = name.split('/').pop() ?? name;
  const words = last.replace(/[-_]+/g, ' ').trim();
  return words === '' ? name : words.charAt(0).toUpperCase() + words.slice(1);
}

/** The folders of the path, and whether the name says it is a negative journey. */
export function tagsFromName(name: string): string[] {
  const parts = name.split('/');
  const file = parts.pop() ?? '';
  return [...parts, /(^|-)neg(-|$)/.test(file) ? 'negative' : 'positive'];
}

export function recordingFile(workspace: Workspace, kind: 'journey' | 'flow', name: string): string {
  const folder = kind === 'journey' ? workspace.paths.manual : workspace.paths.journeys;
  return path.join(folder, `${name}.yaml`);
}

export function saveRecording(request: SaveRequest): SavedRecording {
  const { workspace, kind, name } = request;
  const file = recordingFile(workspace, kind, name);
  const text = formatJourney({
    kind,
    title: request.title?.trim() || titleFromName(name),
    ...(kind === 'journey' ? { tags: tagsFromName(name) } : {}),
    use: request.use,
    steps: [...request.before, ...request.steps],
  });
  const parsed = parseJourneyText(text, file);
  const problems = [...parsed.problems, ...(parsed.journey ? inspectJourney(parsed.journey, workspace) : [])].sort((a, b) => a.line - b.line);

  mkdirSync(path.dirname(file), { recursive: true });
  let backup: string | undefined;
  if (existsSync(file)) {
    backup = `${file}.bak`;
    renameSync(file, backup);
  }
  writeFileSync(file, text, 'utf8');
  return { file, text, problems, ...(backup ? { backup } : {}) };
}
