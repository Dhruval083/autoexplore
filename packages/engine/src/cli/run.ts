// autoexplore run: replays journeys and reports pass or fail (docs/CLI_COMMANDS.md, section 3.5).
import { formatDuration } from '../core/index.js';
import { playTitle, type JourneyResult } from '../report/index.js';
import { runJourneys, summaryLine, type RunControl } from '../runner/index.js';
import { headlessChoice, openWorkspace, say, shortPath, type CommonOptions } from './shared.js';

export interface RunCliOptions extends CommonOptions {
  all?: boolean;
  tag?: string;
  failed?: boolean;
  resume?: boolean;
  /** False when --no-visual was given. */
  visual?: boolean;
  /** False when --no-mocks was given. */
  mocks?: boolean;
  freshLogin?: boolean;
}

const SIGN: Record<JourneyResult['status'], string> = { passed: '✓', failed: '✗', blocked: '✗', skipped: '-' };

export async function runCommand(paths: string[], options: RunCliOptions): Promise<number> {
  const workspace = openWorkspace(options);
  const root = workspace.paths.root;
  const headless = headlessChoice(options);
  const control: RunControl = { pause: false, stop: false };

  const onSignal = (): void => {
    if (!control.pause) {
      control.pause = true;
      say('\nPausing after the journey in progress. Press Ctrl+C again to stop at once.');
    } else if (!control.stop) {
      control.stop = true;
      say('\nStopping now.');
      control.abort?.();
    }
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  try {
    const outcome = await runJourneys(
      workspace,
      {
        selection: paths,
        all: options.all ?? false,
        ...(options.tag ? { tag: options.tag } : {}),
        failed: options.failed ?? false,
        resume: options.resume ?? false,
        freshLogin: options.freshLogin ?? false,
        noVisual: options.visual === false,
        noMocks: options.mocks === false,
        ...(headless !== undefined ? { headless } : {}),
      },
      control,
      {
        log: say,
        journeyFinished: (result, index, total) => {
          const count = `[${index + 1}/${total}]`;
          say(`${count} ${SIGN[result.status]} ${playTitle(result)}  (${formatDuration(result.durationMs)}${result.login === 'fresh' ? ', logged in' : ''})`);
          const failure = result.failure;
          if (failure) {
            say(`      ${failure.reason}: ${failure.message}`);
            if (failure.step.label) say(`      Step "${failure.step.label}" (${shortPath(root, failure.step.file)}, line ${failure.step.line})`);
            else for (const line of failure.detail.slice(0, 3)) say(`      ${line}`);
          }
          for (const step of result.steps) {
            if (step.healed) say(`      Healed${step.healed.byText ? ' by text' : ''}: "${step.label}" (${shortPath(root, step.file)}, line ${step.line}) passed on ${step.healed.workedTarget}`);
            else if (step.foundByText) say(`      Found by text: "${step.label}" (${shortPath(root, step.file)}, line ${step.line})`);
          }
        },
      },
    );

    say();
    const { run } = outcome;
    if (run.status === 'paused') say(`Run ${run.id} is paused. Continue with: autoexplore run --resume`);
    else if (run.status === 'stopped') say(`Run ${run.id} was stopped. Continue with: autoexplore run --resume`);
    else say(`Run ${run.id} finished.`);
    if (run.endedEarly) say(run.endedEarly);
    say(summaryLine(run));
    say(`Report: ${shortPath(process.cwd(), outcome.report.html)}`);
    return outcome.exitCode;
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
}
