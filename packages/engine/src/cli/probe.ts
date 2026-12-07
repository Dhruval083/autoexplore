// autoexplore probe: describes how one page is built, without its text
// (docs/CLI_COMMANDS.md, section 3.3).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isKind, kindWords, parseJourneyText, SetupError, settle, type Kind } from '../core/index.js';
import type { FailureInfo } from '../report/index.js';
import { formatProbeReport, JourneyRunner, launchBrowser, probeFileName, probePage, probeSummary, Session, type ProbeReportInput } from '../runner/index.js';
import { LocalScreenshots } from '../visual/index.js';
import { findStartingPoint, flowsToReach, headlessChoice, openWorkspace, say, shortPath, type CommonOptions } from './shared.js';

export interface ProbeCliOptions extends CommonOptions {
  after?: string;
  manual?: boolean;
  popups?: boolean;
  only?: string;
  ownClasses?: boolean;
  out?: string;
}

/** Waits for Enter. Never resolves when there is no keyboard to listen to. */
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

export async function probeCommand(route: string | undefined, options: ProbeCliOptions): Promise<number> {
  const workspace = openWorkspace(options);
  const { paths, config } = workspace;

  const ways = [route !== undefined, Boolean(options.after), Boolean(options.manual)].filter(Boolean).length;
  if (ways !== 1) {
    throw new SetupError('Say which page to describe, in one of three ways: --after <journey> (replay it and describe where it ends), --manual (you click to the page, then press Enter), or a <route> such as /payNow.');
  }
  let only: Kind | null = null;
  if (options.only !== undefined) {
    const word = options.only.trim().toLowerCase();
    if (!isKind(word)) throw new SetupError(`"--only ${options.only}" is not a kind of component. The kinds are: ${kindWords.join(', ')}.`);
    only = word;
  }
  if (route !== undefined) {
    if (!route.startsWith('/')) throw new SetupError(`"${route}" is not a page address. It starts with "/", such as /payNow.`);
    if (config.app.backAndReloadLogOut) {
      throw new SetupError(
        'This app logs the session out when an address is typed ("back and reload log out: yes" in the config), so a page cannot be opened by its address. Use --after <journey> or --manual.',
      );
    }
  }
  const headless = headlessChoice(options);
  if (options.manual && headless === true) throw new SetupError('"probe --manual" shows the browser window, because you click in it. Leave --headless out.');
  const after = options.after ? findStartingPoint(workspace, options.after) : undefined;

  const choice = await launchBrowser(config, options.manual ? false : (headless ?? !config.browser.showWindow));
  if (choice.note) say(choice.note);
  const session = new Session(config, choice);
  const runner = new JourneyRunner({
    workspace,
    session,
    visual: new LocalScreenshots(),
    freshLogin: false,
    noVisual: true,
    reportFolder: path.join(paths.state, 'probe'),
    log: () => undefined,
  });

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
  const keyboard = options.manual ? enterPressed() : undefined;

  const sayFailure = (failure: FailureInfo): void => {
    say(`The page could not be reached. ${failure.reason}: ${failure.message}`);
    for (const line of failure.detail.slice(0, 4)) say(`  ${line}`);
    if (failure.step.label) say(`  Failing step: ${failure.step.label} (line ${failure.step.line}).`);
  };

  try {
    say(after ? 'Getting to the page: logging in and replaying the journey...' : 'Getting to the page: logging in...');
    let reached = await runner.tryFlows(flowsToReach(after), true);
    if (reached.ok && route !== undefined) {
      const opening = parseJourneyText(`flow: Open the page\nsteps:\n  - open: ${route}\n`, path.join(paths.journeys, 'page-to-probe.yaml')).journey;
      if (!opening) throw new SetupError(`"${route}" cannot be opened as a page address.`);
      reached = await runner.trySteps(opening, false);
    }
    if (!reached.ok) {
      sayFailure(reached.failure);
      say('Nothing was described. "autoexplore doctor" checks the login step by step.');
      return 1;
    }
    if (interrupted) return 130;

    let how = route !== undefined ? 'opened by its address' : `after ${after?.journey.kind === 'flow' ? 'the shared flow' : 'the journey'} ${after?.flowName ?? ''}`;
    if (options.manual && keyboard) {
      how = 'by hand (--manual)';
      say();
      say('Click your way to the page you want described. Open a dialog too, if that is what you want described.');
      say('Then press Enter here. Ctrl+C ends without a report.');
      const closed = new Promise<'closed'>((resolve) => {
        session.current.page.once('close', () => resolve('closed'));
        session.current.context.once('close', () => resolve('closed'));
      });
      const ended = await Promise.race([keyboard.promise, closed, interruptedPromise]);
      if (interrupted) return 130;
      if (ended === 'closed') {
        say('The browser window was closed, so there is no page to describe.');
        return 1;
      }
    }

    const { page, inpage, network } = session.current;
    // Describe the page once it has stopped moving.
    await settle(inpage, network, { quietMs: config.timeouts.settleQuiet, limitMs: config.timeouts.firstVisit, firstVisitLimitMs: config.timeouts.firstVisit, seenBefore: () => true });
    const result = await probePage(page, inpage, { only, ownClasses: Boolean(options.ownClasses), popups: Boolean(options.popups) });
    const input: ProbeReportInput = {
      ...result,
      reached: how,
      when: new Date(),
      browser: `${choice.name} ${choice.browser.version()}`,
      only,
      ownClasses: Boolean(options.ownClasses),
    };
    const text = formatProbeReport(input);
    const file = options.out
      ? path.resolve(process.cwd(), options.out)
      : path.join(paths.reports, 'probe', probeFileName(result.facts.path, result.facts.dialogs > 0, only));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text, 'utf8');

    say();
    probeSummary(input).forEach((line, index) => say(`S${index + 1}  ${line}`));
    if (result.popups) {
      const stuck = result.popups.find((finding) => finding.closed === false);
      say(`Popups opened: ${result.popups.filter((finding) => finding.outcome === 'opened').length} of ${result.popups.length}.`);
      if (stuck) say(`The ${stuck.kind} ${stuck.position} did not close with Escape, so no more popups were opened.`);
    }
    say();
    say(`Saved ${shortPath(process.cwd(), file)} (${text.split('\n').length - 1} lines).`);
    say('It holds how the page is built, and no text, values, test ids, names or ids. Look at it before you share it.');
    return 0;
  } catch (error) {
    if (!interrupted) throw error;
    return 130;
  } finally {
    keyboard?.stop();
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    await session.close();
  }
}
