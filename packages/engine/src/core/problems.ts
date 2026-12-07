// A problem found in a file a person wrote: a journey, a flow, a guide or a settings file.
// Every problem names the file and the line, and says what to do about it.

export type Severity = 'error' | 'warning';

export interface Problem {
  file: string;
  /** Line in the file, counted from 1. 0 when the problem is about the whole file. */
  line: number;
  severity: Severity;
  message: string;
  /** One extra line that tells the person how to fix it. */
  hint?: string;
}

export function hasErrors(problems: readonly Problem[]): boolean {
  return problems.some((problem) => problem.severity === 'error');
}

/**
 * The text shown in a terminal, in the form used by docs/YAML_COMMANDS.md, section 5:
 *   mobile-happy.yaml, line 14: unknown command "clik". Did you mean "click"?
 */
export function formatProblem(problem: Problem, displayFile: string = problem.file): string {
  const where = problem.line > 0 ? `${displayFile}, line ${problem.line}` : displayFile;
  const prefix = problem.severity === 'warning' ? 'warning: ' : '';
  const first = `${where}: ${prefix}${problem.message}`;
  return problem.hint ? `${first}\n  ${problem.hint}` : first;
}

/** Thrown when the tool cannot go on because of a setup mistake. The CLI ends with code 2. */
export class SetupError extends Error {
  readonly problems: Problem[];

  constructor(message: string, problems: Problem[] = []) {
    super(message);
    this.name = 'SetupError';
    this.problems = problems;
  }
}
