// Pieces every command-line command uses.
import path from 'node:path';
import type { Command } from 'commander';
import {
  findByName,
  formatProblem,
  hasErrors,
  loadWorkspace,
  LOGIN_FLOW,
  readJourneyFile,
  SetupError,
  type JourneyFile,
  type Problem,
  type Workspace,
} from '../core/index.js';

export interface CommonOptions {
  workspace?: string;
  headless?: boolean;
  headed?: boolean;
}

/** Adds the options that work on every command (docs/CLI_COMMANDS.md, section 2). */
export function withCommonOptions(command: Command, browser: boolean): Command {
  command.option('--workspace <folder>', "which app's workspace to use (default: the folder you are in)");
  if (browser) {
    command.option('--headless', 'run the browser with no window on screen');
    command.option('--headed', 'show the browser window');
  }
  return command;
}

export function workspaceFolder(options: CommonOptions): string {
  return path.resolve(options.workspace ?? process.cwd());
}

export function openWorkspace(options: CommonOptions): Workspace {
  return loadWorkspace(workspaceFolder(options));
}

/** undefined means: follow "show window" in the config. */
export function headlessChoice(options: CommonOptions): boolean | undefined {
  if (options.headless && options.headed) throw new SetupError('Give --headless or --headed, not both.');
  if (options.headless) return true;
  if (options.headed) return false;
  return undefined;
}

export function say(line = ''): void {
  process.stdout.write(`${line}\n`);
}

/** A path as a person would write it from the workspace folder. */
export function shortPath(root: string, file: string): string {
  const relative = path.relative(root, file);
  return relative === '' ? '.' : relative.startsWith('..') ? file : relative.split(path.sep).join('/');
}

export function printProblems(problems: readonly Problem[], root: string): void {
  for (const problem of problems) say(formatProblem(problem, shortPath(root, problem.file)));
}

/** Prints a setup mistake the way every command does, and answers exit code 2. */
export function reportSetupError(error: SetupError, root: string): number {
  say(error.message);
  printProblems(error.problems, root);
  return 2;
}

/** A journey or a shared flow that is replayed to bring the browser somewhere (`--after`). */
export interface StartingPoint {
  /** The name it is run by: `common/login`, or `manual/pay-and-transfer/paynow/mobile-happy`. */
  flowName: string;
  journey: JourneyFile;
}

/** Reads the journey or flow named after `--after`. Says what is wrong when it cannot be replayed. */
export function findStartingPoint(workspace: Workspace, name: string): StartingPoint {
  const { paths } = workspace;
  const found = findByName(paths, name);
  if (!found) {
    throw new SetupError(`"--after ${name}" names no journey or shared flow. It is looked for under journeys/manual/, journeys/generated/ and journeys/.`);
  }
  const parsed = readJourneyFile(found.file);
  if (!parsed.journey || hasErrors(parsed.problems) || parsed.journey.kind === 'guide') {
    const lines = parsed.problems.filter((problem) => problem.severity === 'error').map((problem) => formatProblem(problem, shortPath(paths.root, found.file)));
    throw new SetupError(`"--after ${name}" cannot be replayed, because the file has mistakes.\n${lines.join('\n')}`);
  }
  return { flowName: found.flowName, journey: parsed.journey };
}

/**
 * What to run, from a fresh browser, to stand where the starting point ends. A journey
 * brings its own `use:` flows, the login among them. A shared flow needs the login first.
 */
export function flowsToReach(after: StartingPoint | undefined): string[] {
  if (!after) return [LOGIN_FLOW];
  if (after.journey.kind === 'journey' || after.flowName === LOGIN_FLOW) return [after.flowName];
  return [LOGIN_FLOW, after.flowName];
}
