// autoexplore record: you click, it writes the journey (docs/CLI_COMMANDS.md, section 3.6).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from 'playwright';
import { formatProblem, LOGIN_FLOW, parseJourneyText, SECRETS_FILE, SetupError, stepLabel, toWrittenSteps, type WrittenStep } from '../core/index.js';
import { Recording, recordingFile, saveRecording } from '../recorder/index.js';
import type { FailureInfo } from '../report/index.js';
import { JourneyRunner, launchBrowser, Session } from '../runner/index.js';
import { LocalScreenshots } from '../visual/index.js';
import { findStartingPoint, flowsToReach, headlessChoice, openWorkspace, say, shortPath, type CommonOptions } from './shared.js';

export interface RecordCliOptions extends CommonOptions {
  name?: string;
  flow?: string;
  after?: string;
  title?: string;
}

/**
 * For the tool's own checks: the path of a script that plays the person. Its default export
 * gets the recorder's page and clicks and types in it (DECISIONS B-27).
 */
const DRIVER_VARIABLE = 'AUTOEXPLORE_RECORD_DRIVER';

const NAME = /^[\w-]+(\/[\w-]+)*$/;

function cleanName(given: string, kind: 'journey' | 'flow'): string {
  let name = given.trim().replace(/\\/g, '/').replace(/\.ya?ml$/i, '').replace(/^\.?\/+/, '');
  name = name.replace(/^journeys\//, '');
  if (kind === 'journey') name = name.replace(/^manual\//, '');
  if (!NAME.test(name)) {
    throw new SetupError(`"${given}" cannot be used as a name. Use letters, digits and "-", with "/" between folders, such as pay-and-transfer/paynow/mobile-happy.`);
  }
  if (kind === 'journey' && /^(common|generated)\//.test(name)) {
    throw new SetupError(`A journey is saved under journeys/manual/, so its name cannot start with "${name.split('/')[0]}/". For a shared flow use --flow.`);
  }
  if (kind === 'flow' && /^(manual|generated)\//.test(name)) {
    throw new SetupError(`A shared flow cannot be saved under journeys/${name.split('/')[0]}/. Name it like common/login.`);
  }
  return name;
}

/** True when two addresses name the same page. A "/" at the end makes no difference. */
function samePage(a: string, b: string): boolean {
  const clean = (text: string): string => text.replace(/\/+$/, '') || '/';
  return clean(a) === clean(b);
}

function describeStep(step: WrittenStep): string {
  const head = stepLabel(step);
  const extra: string[] = [];
  for (const [key, value] of Object.entries(step.details)) extra.push(`${key}: ${value}`);
  if (step.targets.length > 0) extra.push(`target: ${step.targets[0]}${step.targets.length > 1 ? ` (+${step.targets.length - 1})` : ''}`);
  return extra.length > 0 ? `${head}   [${extra.join(', ')}]` : head;
}

function sayFailure(what: string, failure: FailureInfo): void {
  say(`${what} ${failure.reason}: ${failure.message}`);
  for (const line of failure.detail.slice(0, 4)) say(`  ${line}`);
  if (failure.step.label) say(`  Failing step: ${failure.step.label} (line ${failure.step.line}).`);
}

/** Waits for the person to press Enter. Never resolves when there is no keyboard to listen to. */
function enterPressed(): { promise: Promise<void>; stop: () => void } {
  const input = process.stdin;
  let onData: (() => void) | undefined;
  const promise = new Promise<void>((resolve) => {
    onData = () => resolve();
    input.on('data', onData);
    input.resume();
  });
  return {
    promise,
    stop: () => {
      if (onData) input.off('data', onData);
      input.pause();
    },
  };
}

export async function recordCommand(options: RecordCliOptions): Promise<number> {
  const workspace = openWorkspace(options);
  const { paths, config } = workspace;
  if (headlessChoice(options) === true) throw new SetupError('"record" always shows the browser window, because you click in it. Leave --headless out.');
  if (Boolean(options.name) === Boolean(options.flow)) {
    throw new SetupError('Say what to record: --name <path> for a journey, or --flow <path> for a shared flow such as common/login. Give one of the two.');
  }
  const kind = options.name ? 'journey' : 'flow';
  const name = cleanName(options.name ?? options.flow ?? '', kind);

  // What comes before the recording.
  const after = options.after ? findStartingPoint(workspace, options.after) : undefined;
  const afterJourney = after?.journey.kind === 'journey' ? after : undefined;
  const afterFlow = after?.journey.kind === 'flow' ? after : undefined;

  const loginPage = config.app.loginPage;
  const fromLoginPage = kind === 'flow' && !after;
  const before: WrittenStep[] = fromLoginPage
    ? [{ command: 'open', name: loginPage, targets: [], details: {} }]
    : kind === 'journey' && afterJourney
      ? toWrittenSteps(afterJourney.journey)
      : [];
  // A journey says which shared flows run before its own steps. A shared flow says nothing.
  const use = kind === 'flow' ? [] : afterJourney ? afterJourney.journey.use : flowsToReach(afterFlow);

  const choice = await launchBrowser(config, false);
  if (choice.note) say(choice.note);
  const session = new Session(config, choice);
  // A document the app opens in a new tab stays for the person to look at (B-61).
  session.keepOtherTabs = true;
  const runner = new JourneyRunner({
    workspace,
    session,
    visual: new LocalScreenshots(),
    freshLogin: false,
    noVisual: true,
    reportFolder: path.join(paths.state, 'record'),
    log: () => undefined,
  });

  // Ctrl+C ends the recording without saving, wherever it has got to.
  let interrupted = false;
  let wake = (): void => undefined;
  const interruptedPromise = new Promise<void>((resolve) => {
    wake = resolve;
  });
  const onSignal = (): void => {
    interrupted = true;
    wake();
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  const keyboard = enterPressed();

  try {
    // Bring the browser to where the recording starts.
    say(fromLoginPage ? 'Opening the login page...' : 'Getting the browser ready: logging in and replaying what comes first...');
    let reached: { ok: true } | { ok: false; failure: FailureInfo };
    if (fromLoginPage) {
      const opening = parseJourneyText(`flow: Start\nsteps:\n  - open: ${loginPage}\n`, path.join(paths.journeys, 'start-of-recording.yaml')).journey;
      if (!opening) throw new SetupError(`The login page "${loginPage}" in the config cannot be opened.`);
      reached = await runner.trySteps(opening, true);
    } else {
      reached = await runner.tryFlows(flowsToReach(after), true);
    }
    if (!reached.ok) {
      sayFailure('The browser could not be brought to the starting point.', reached.failure);
      say('Nothing was recorded. "autoexplore doctor" checks the login step by step.');
      return 1;
    }
    if (interrupted) return 130;

    const { context, page, inpage } = session.current;
    const loginFlow = kind === 'flow' && name === LOGIN_FLOW;
    const recording = await Recording.start({
      context,
      page,
      inpage,
      kind,
      writeFallbacks: config.targets.writeFallbacks,
      secretNameFor: (text) => workspace.values.secretNameFor(text),
      // The password typed while recording the login flow can only be the login password.
      ...(loginFlow ? { unknownPasswordName: () => 'login.password' } : {}),
      // A flow recorded after another one may be run from any screen, and a journey recorded
      // after another journey starts where that one's steps already end.
      nameFirstScreen: !(kind === 'flow' && after) && !afterJourney,
      // The two pages the config knows get a plain name. A home page often has a greeting
      // with the person's name as its heading, which is no name for a screen.
      screenName: (screen) => (screen.dialog ? undefined : samePage(screen.path, config.app.homePage) ? 'Home' : samePage(screen.path, config.app.loginPage) ? 'Login' : undefined),
      onStep: (change, step, number) => {
        if (change === 'removed') say('       (left out: the click that only opened the file window)');
        else say(`${String(number).padStart(4)}${change === 'changed' ? ' =' : '  '} ${workspace.values.mask(describeStep(step))}`);
      },
      onLeftOut: (why) => say(`       (left out: a click on ${why}; a replay stays in the app)`),
    });

    const driverFile = process.env[DRIVER_VARIABLE];
    say();
    say(`Recording ${kind === 'journey' ? 'the journey' : 'the shared flow'} "${name}".`);
    if (driverFile) {
      say(`A script plays the person (${DRIVER_VARIABLE}).`);
      const driver = (await import(pathToFileURL(path.resolve(driverFile)).href)) as { default: (page: Page) => Promise<void> };
      await Promise.race([driver.default(page), recording.closed, interruptedPromise]);
      // Give the page a moment to go quiet, so the last screen is known by its own heading.
      if (!page.isClosed() && !interrupted) await page.waitForTimeout(900).catch(() => undefined);
    } else {
      say('Do the journey in the browser window. Each step shows up here.');
      say('When you are done, press Enter here or close the browser window. Ctrl+C ends without saving.');
      say();
      await Promise.race([keyboard.promise, recording.closed, interruptedPromise]);
    }

    if (interrupted) {
      say('\nEnded without saving.');
      return 130;
    }
    const result = await recording.stop();
    say();
    if (!result.hasActions) {
      say('Nothing was done in the browser, so no file was saved.');
      return 1;
    }

    const saved = saveRecording({ workspace, kind, name, ...(options.title ? { title: options.title } : {}), use, before, steps: result.steps });
    const shown = shortPath(process.cwd(), saved.file);
    say(`Saved ${shown} (${before.length + result.steps.length} steps).`);
    if (saved.backup) say(`The file that was there before is kept as ${shortPath(process.cwd(), saved.backup)}.`);

    for (const missing of result.missingSecrets) {
      const keys = missing.name.split('.');
      say();
      say(`The password typed into "${missing.field}" was not written to the file.`);
      say(`The step uses \${${missing.name}} instead. Add it to ${SECRETS_FILE}:`);
      keys.forEach((key, depth) => say(`  ${'  '.repeat(depth)}${key}:${depth === keys.length - 1 ? ' <the password>' : ''}`));
    }
    const lintLines = saved.problems.filter((problem) => !(problem.severity === 'error' && result.missingSecrets.some((missing) => problem.message.includes(`\${${missing.name}}`))));
    if (lintLines.length > 0) {
      say();
      say('"lint" says about the new file:');
      for (const problem of lintLines) say(`  ${formatProblem(problem, shortPath(paths.root, problem.file))}`);
    }
    const byText = [...before, ...result.steps].filter((step) => step.targets[0]?.startsWith('text=')).length;
    if (byText > 0) {
      say();
      say(`${byText} step${byText === 1 ? ' is' : 's are'} found by visible text only, so ${byText === 1 ? 'it works' : 'they work'} in this language only. A test id on the element fixes that.`);
    }
    say();
    if (kind === 'journey') say(`Replay it with: autoexplore run ${shortPath(paths.root, recordingFile(workspace, kind, name))}`);
    else say('Check it with: autoexplore doctor');
    return 0;
  } catch (error) {
    // Ctrl+C may take the browser away under a step that was still running.
    if (!interrupted) throw error;
    say('\nEnded without saving.');
    return 130;
  } finally {
    keyboard.stop();
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    await session.close();
  }
}
