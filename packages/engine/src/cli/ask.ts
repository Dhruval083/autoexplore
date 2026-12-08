// The person the crawl asks for help with a form (docs/ARCHITECTURE.md, 7.14, step 5.3). The
// command line builds it, because it owns both the explorer and the recorder: the recorder's
// listener hears what the person does in the browser window, the way `autoexplore record`
// does. For the exit checks a script can play the person (AUTOEXPLORE_ASK_DRIVER).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from 'playwright';
import { formatDuration, type Workspace, type WrittenStep } from '../core/index.js';
import type { AskRequest, PersonAnswer, PersonHelper } from '../explorer/index.js';
import { Recording } from '../recorder/index.js';
import type { Session } from '../runner/index.js';

export const ASK_DRIVER_VARIABLE = 'AUTOEXPLORE_ASK_DRIVER';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** True for the step that submits the form: a click on its main button, or Enter. */
function presses(step: WrittenStep, request: AskRequest): boolean {
  if (step.command === 'press') return step.name.toLowerCase() === 'enter';
  if (step.command !== 'click') return false;
  return step.name === request.main || (request.mainTargets[0] !== undefined && step.targets[0] === request.mainTargets[0]);
}

export function personHelper(options: { workspace: Workspace; session: Session; say: (line?: string) => void }): PersonHelper {
  const { workspace, session, say } = options;
  return {
    async ask(request: AskRequest): Promise<PersonAnswer | null> {
      const { context, page, inpage } = session.current;
      let pressed = false;
      const recording = await Recording.start({
        context,
        page,
        inpage,
        kind: 'flow',
        writeFallbacks: workspace.config.targets.writeFallbacks,
        secretNameFor: (text) => workspace.values.secretNameFor(text),
        nameFirstScreen: false,
        onStep: (change, step) => {
          if (change !== 'removed' && presses(step, request)) pressed = true;
        },
      });

      say();
      say(`\u0007  A person is needed on "${request.screen}". ${request.why}`);
      say(`  In the browser window, fix what is wrong and press "${request.main}". What you type is saved as a rule for this screen.`);
      say(`  Waiting up to ${formatDuration(request.timeoutMs)}; after that the form is parked and the crawl goes on.`);

      const driverFile = process.env[ASK_DRIVER_VARIABLE];
      if (driverFile) {
        say(`  A script plays the person (${ASK_DRIVER_VARIABLE}).`);
        const driver = (await import(pathToFileURL(path.resolve(driverFile)).href)) as { default: (page: Page) => Promise<void> };
        void driver.default(page).catch((error: unknown) => say(`  The script that plays the person stopped: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`));
      }

      const deadline = Date.now() + request.timeoutMs;
      let passed = false;
      while (Date.now() < deadline && !page.isClosed()) {
        await sleep(700);
        if (pressed && (await request.passed().catch(() => false))) {
          passed = true;
          break;
        }
      }
      const result = await recording.stop();
      if (!passed) {
        say('  Nobody passed the form in time, so it is parked.');
        return null;
      }
      say('  Thank you: the form passed.');
      return { steps: result.steps, missingSecrets: result.missingSecrets };
    },
  };
}
