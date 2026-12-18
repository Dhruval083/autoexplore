// `autoexplore doctor`: a health check. It tests each thing the tool needs and says what to
// fix. It changes nothing in the workspace. Its output is made to be photographed and sent
// on, so nothing it prints contains page text, test ids or account data: a failure is given
// as its reason from the fixed list, the file, the line and the command. Only with
// `details` does it add the lines that can quote the page, marked as not for sharing.
// The twelve checks are listed in docs/CLI_COMMANDS.md, section 3.2.
// A slow app is given time (B-62): "The app answers" waits up to `first visit to an area` and
// asks twice, and a login flow that stops before the password is typed gets a second try.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {
  CONFIG_FILE,
  DATA_RULES_FILE,
  envNameFor,
  flowFile,
  formatProblem,
  HOME_FLOW,
  isBlankPage,
  lintFile,
  loadWorkspace,
  LOGIN_FLOW,
  readJourneyFile,
  SECRETS_FILE,
  SEED_FILE,
  SetupError,
  settle,
  workspacePaths,
  type JourneyFile,
  type PageFacts,
  type Workspace,
} from '../core/index.js';
import type { FailureInfo } from '../report/index.js';
import { checkApplitools, LocalScreenshots } from '../visual/index.js';
import { JourneyRunner } from './executor.js';
import { launchBrowser, Session, type BrowserChoice } from './session.js';

export type CheckStatus = 'ok' | 'problem' | 'info' | 'skipped';

export interface DoctorCheck {
  number: number;
  title: string;
  status: CheckStatus;
  lines: string[];
  /** One line on how to fix a problem. */
  fix?: string;
}

export interface DoctorReport {
  checks: DoctorCheck[];
  /** True when no check found a problem. */
  healthy: boolean;
}

const PACKAGES = ['playwright', 'yaml', 'zod', 'commander', 'tsx'];
/** Scripts the bank site loads next to the app (docs/SITE_NOTES.md). Reported for information only. */
const WATCHED_SCRIPTS: Array<[string, RegExp]> = [
  ['device fingerprint script (fp-clientlib)', /fp-clientlib/i],
  ['"security guard" script (security-guard)', /security-guard/i],
];

function pathMatches(expected: string, actual: string): boolean {
  const clean = (text: string): string => text.replace(/\/+$/, '') || '/';
  return clean(expected) === clean(actual);
}

function describeKinds(facts: PageFacts): string {
  const entries = Object.entries(facts.kinds).sort((a, b) => b[1] - a[1]);
  return entries.length === 0 ? 'nothing it recognises' : entries.map(([kind, count]) => `${count} ${kind}`).join(', ');
}

/** Shown before every line that can quote the page. */
export const DETAIL_MARK = 'detail:';

/** The pause before doctor asks the app a second time (B-62). */
export const ASK_AGAIN_AFTER_MS = 2000;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Asks the app for its login page, for "The app answers" (B-62). The first request after the
 * app starts can be slow, so the wait is `limitMs` (`first visit to an area`), not a fixed 8 s.
 * When a try gets no answer or a server error and there is time left, it asks once more after
 * `pauseMs`. The two tries together stay within `limitMs`. One entry for each try: the status,
 * or null when nothing answered.
 */
export async function askTheApp(url: string, limitMs: number, pauseMs = ASK_AGAIN_AFTER_MS): Promise<Array<number | null>> {
  const deadline = Date.now() + limitMs;
  const answers: Array<number | null> = [];
  for (;;) {
    let status: number | null;
    try {
      const reply = await fetch(url, { signal: AbortSignal.timeout(Math.max(deadline - Date.now(), 1)), redirect: 'manual' });
      status = reply.status;
      await reply.body?.cancel().catch(() => undefined);
    } catch {
      status = null;
    }
    answers.push(status);
    const answered = status !== null && status < 500;
    // A second try needs the pause and at least a second of its own before the limit.
    if (answered || answers.length === 2 || deadline - Date.now() < pauseMs + 1000) return answers;
    await sleep(pauseMs);
  }
}

/** Failures that say something about the flow or the data, not about a page still loading. */
const NOT_SLOWNESS = new Set(['Journey file error', 'Unexpected validation error']);

/**
 * True when the login flow may be tried once more (B-62): it stopped at a step of its own file,
 * at or before the first step that types a secret value, for a reason a page that was still
 * loading explains. The password was then never sent, so the app has seen no login attempt and
 * a second try cannot count against the account, as a wrong password would. A flow that types
 * no secret is tried again only when it stopped at its first step.
 */
export function mayTryLoginAgain(failure: FailureInfo, login: Pick<JourneyFile, 'file' | 'steps'>, usesSecret: (text: string) => boolean): boolean {
  if (NOT_SLOWNESS.has(failure.cause ?? failure.reason)) return false;
  if (failure.step.line <= 0 || path.resolve(failure.step.file) !== path.resolve(login.file)) return false;
  const secret = login.steps.find((step) => usesSecret(step.name) || Object.values(step.details).some(usesSecret));
  const last = secret ?? login.steps[0];
  return last !== undefined && failure.step.line <= last.line;
}

/** "line 9", "lines 9 and 12", "lines 9, 12 and 14". */
function lineList(lines: number[]): string {
  const known = Array.from(new Set(lines.filter((line) => line > 0))).sort((a, b) => a - b);
  if (known.length === 0) return '';
  if (known.length === 1) return `line ${known[0]}`;
  return `lines ${known.slice(0, -1).join(', ')} and ${known[known.length - 1]}`;
}

export interface DoctorOptions {
  headless?: boolean;
  /** Also print the lines that can quote the page. For the person at the machine, not for sharing. */
  details?: boolean;
}

export async function runDoctor(workspaceRoot: string, options: DoctorOptions, log: (line: string) => void): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [];
  const details = options.details === true;
  const HOW_TO_READ_MORE = 'For the full reason run "autoexplore doctor --details". It can show text from the page, so it is for you only.';
  const add = (title: string, status: CheckStatus, lines: string[], fix?: string): DoctorCheck => {
    const check: DoctorCheck = { number: checks.length + 1, title, status, lines, ...(fix ? { fix } : {}) };
    checks.push(check);
    const sign = status === 'ok' ? '✓' : status === 'problem' ? '✗' : status === 'info' ? 'i' : '-';
    log(`${sign} ${check.number}. ${title}`);
    for (const line of lines) log(`     ${line}`);
    if (fix) log(`     Fix: ${fix}`);
    return check;
  };
  const skip = (title: string, why: string): void => {
    add(title, 'skipped', [`Not checked: ${why}`]);
  };

  // 1. Node.js
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  if (major >= 24) add('Node.js', 'ok', [`Version ${process.versions.node}.`]);
  else if (major > 22 || (major === 22 && minor >= 12)) add('Node.js', 'ok', [`Version ${process.versions.node} works. Node.js 24 LTS is the version the tool is built for.`]);
  else add('Node.js', 'problem', [`Version ${process.versions.node} is too old.`], 'Install Node.js 24 LTS or newer.');

  // 2. Packages
  const require = createRequire(import.meta.url);
  const missing = PACKAGES.filter((name) => {
    try {
      require.resolve(name);
      return false;
    } catch {
      return true;
    }
  });
  if (missing.length === 0) add('Packages', 'ok', [`All installed: ${PACKAGES.join(', ')}.`]);
  else add('Packages', 'problem', [`Missing or blocked: ${missing.join(', ')}.`], 'Run "npm install" in the AutoExplore folder. If a package is blocked on this machine, note its name.');

  // The workspace is needed by everything below, so it is loaded first and reported as check 4.
  let workspace: Workspace | undefined;
  let workspaceLines: string[] = [];
  let workspaceFix: string | undefined;
  const paths = workspacePaths(workspaceRoot);

  /**
   * A failed flow in words that are safe to pass on: the reason is one of a fixed list, and
   * the step is given as its file, line and command. The message, the detail lines and the
   * step as written can quote the page, so they come only with `details`.
   */
  const where = (failure: FailureInfo): string => {
    const file = path.relative(paths.root, failure.step.file).split(path.sep).join('/');
    return `${file}, line ${failure.step.line}${failure.step.command ? `, command "${failure.step.command}"` : ''}`;
  };
  const failed = (what: string, failure: FailureInfo, more: string[] = []): string[] => {
    const lines = [`${what} failed. Reason: ${failure.cause ?? failure.reason}.`];
    if (failure.step.line > 0) lines.push(`Failing step: ${where(failure)}.`);
    lines.push(...more);
    if (!details) return [...lines, HOW_TO_READ_MORE];
    lines.push(`${DETAIL_MARK} ${failure.message}`, ...failure.detail.map((line) => `${DETAIL_MARK} ${line}`));
    if (failure.step.label) lines.push(`${DETAIL_MARK} the step as written is "${failure.step.label}".`);
    return lines;
  };
  try {
    workspace = loadWorkspace(workspaceRoot);
  } catch (error) {
    if (!(error instanceof SetupError)) throw error;
    workspaceLines = [error.message, ...error.problems.map((problem) => formatProblem(problem, path.relative(paths.root, problem.file)))];
    workspaceFix = `Correct ${CONFIG_FILE}, or create a workspace with "autoexplore init".`;
  }

  // 3. Browser
  let choice: BrowserChoice | undefined;
  const headless = options.headless ?? !(workspace?.config.browser.showWindow ?? true);
  if (workspace) {
    try {
      choice = await launchBrowser(workspace.config, headless);
      add('Browser', 'ok', [`Started ${choice.name === 'chrome' ? 'the installed Chrome' : 'the bundled Chromium'}, ${headless ? 'with no window' : 'with a window'}.`, ...(choice.note ? [choice.note] : [])]);
    } catch (error) {
      // The message can name a folder under the home folder, which has the person's login name in it.
      const first = (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? '';
      add('Browser', 'problem', [first.split(os.homedir()).join('~')], 'Run "npx playwright install chromium", or install Google Chrome and set "browser: use: chrome".');
    }
  } else {
    skip('Browser', 'the workspace settings could not be read.');
  }

  // 4. Workspace files
  if (workspace) {
    const lines: string[] = [`${CONFIG_FILE}: valid.`];
    const trouble: string[] = [];
    for (const [file, why] of [[SEED_FILE, 'the explorer needs it'], [DATA_RULES_FILE, 'the explorer needs it']] as const) {
      if (existsSync(path.join(paths.root, file))) lines.push(`${file}: found.`);
      else lines.push(`${file}: not there (${why}, the runner does not).`);
    }
    if (existsSync(paths.secretsFile)) lines.push(`${SECRETS_FILE}: found.`);
    else lines.push(`${SECRETS_FILE}: not there. The login must then come from AUTOEXPLORE_LOGIN_USERNAME and AUTOEXPLORE_LOGIN_PASSWORD.`);
    // A sample value that init wrote and nobody replaced (B-51). Only the name is printed.
    for (const key of workspace.values.placeholders()) {
      trouble.push(`${SECRETS_FILE}: ${key} still holds its sample value. Put the real one there, or set ${envNameFor(key)}.`);
    }
    for (const name of [LOGIN_FLOW, HOME_FLOW]) {
      const file = flowFile(paths, name);
      if (!existsSync(file)) {
        trouble.push(`journeys/${name}.yaml is missing.`);
        continue;
      }
      const errors = lintFile(file, workspace).problems.filter((problem) => problem.severity === 'error');
      if (errors.length === 0) {
        lines.push(`journeys/${name}.yaml: valid.`);
        continue;
      }
      // What is wrong can quote the step, and so the page. Here only where it is.
      const where = lineList(errors.map((problem) => problem.line));
      trouble.push(`journeys/${name}.yaml has ${errors.length === 1 ? 'a mistake' : `${errors.length} mistakes`}${where ? ` on ${where}` : ''}. "autoexplore lint journeys/${name}.yaml" says what.`);
      if (details) {
        // A problem can come with a second line that says what to do about it.
        for (const problem of errors) trouble.push(...formatProblem(problem, `journeys/${name}.yaml`).split('\n').map((line) => `${DETAIL_MARK} ${line.trim()}`));
      }
    }
    if (trouble.length === 0) add('Workspace files', 'ok', lines);
    else add('Workspace files', 'problem', [...lines, ...trouble], 'Correct the file, or record the flow again with "autoexplore record --flow".');
  } else {
    add('Workspace files', 'problem', workspaceLines, workspaceFix);
  }

  // 5. The app answers
  let appAnswers = false;
  if (workspace) {
    const url = `${workspace.config.app.baseUrl}${workspace.config.app.loginPage}`;
    const limit = Math.round(workspace.config.timeouts.firstVisit / 1000);
    const answers = await askTheApp(url, workspace.config.timeouts.firstVisit);
    const last = answers[answers.length - 1] ?? null;
    appAnswers = last !== null && last < 500;
    const first = answers[0] === null ? 'got no answer' : `got status ${answers[0]}`;
    const earlier = answers.length > 1 ? [`${appAnswers ? 'It answered on the second try' : 'It was asked twice'}. The first try ${first}.`] : [];
    if (appAnswers) add('The app answers', 'ok', [`${url} answered with status ${last}.`, ...earlier]);
    else if (last !== null) add('The app answers', 'problem', [`${url} answered with status ${last}.`, ...earlier], 'Check the app on localhost. It is running but reports a server error.');
    else {
      add(
        'The app answers',
        'problem',
        [`Nothing answered at ${url} within ${limit} s ("first visit to an area").`, ...earlier],
        'Start the app on localhost, or correct "base url" in the config. If the app is only slow to start, raise "first visit to an area".',
      );
    }
  } else {
    skip('The app answers', 'the workspace settings could not be read.');
  }

  const needsPage = ['Login', 'React, Material UI and test ids', 'Components', 'What ends the session', 'Extra scripts'];
  if (!workspace || !choice || !appAnswers) {
    const why = !workspace ? 'the workspace settings could not be read.' : !choice ? 'no browser could be started.' : 'the app does not answer.';
    for (const title of needsPage) skip(title, why);
  } else {
    const session = new Session(workspace.config, choice);
    const runnerFor = (used: Workspace): JourneyRunner =>
      new JourneyRunner({
        workspace: used,
        session,
        visual: new LocalScreenshots(),
        freshLogin: false,
        noVisual: true,
        reportFolder: path.join(paths.state, 'doctor'),
        log: () => undefined,
      });
    let runner = runnerFor(workspace);
    const { config } = workspace;
    const quiet = async (): Promise<void> => {
      const { inpage, network } = session.current;
      await settle(inpage, network, { quietMs: config.timeouts.settleQuiet, limitMs: config.timeouts.firstVisit, firstVisitLimitMs: config.timeouts.firstVisit, seenBefore: () => true });
    };
    /** True when the page is the home page and shows something. */
    const atHome = async (): Promise<boolean> => {
      const { page, inpage } = session.current;
      return pathMatches(config.app.homePage, new URL(page.url()).pathname) && !(await isBlankPage(inpage, 300));
    };

    try {
      // Facts about the login page, before logging in.
      let loginFacts: PageFacts | undefined;
      const first = await session.fresh();
      try {
        await first.page.goto(`${config.app.baseUrl}${config.app.loginPage}`, { waitUntil: 'load', timeout: config.timeouts.firstVisit });
        await quiet();
        loginFacts = await first.inpage.call('facts');
      } catch {
        loginFacts = undefined;
      }

      // 6. Login and the way home
      let login = await runner.tryFlows([LOGIN_FLOW], true);
      /** What the first try did, when the login flow had a second (B-62). */
      const tries: string[] = [];
      const loginFile = flowFile(paths, LOGIN_FLOW);
      const loginFlow = !login.ok && existsSync(loginFile) ? readJourneyFile(loginFile).journey : undefined;
      if (!login.ok && loginFlow && mayTryLoginAgain(login.failure, loginFlow, (text) => workspace.values.usesSecret(text))) {
        // The login page was probably still loading. One more try, in which every step waits up
        // to `first visit to an area`. The checks after it keep that wait, since the app is slow.
        const firstTry = login.failure;
        const patience = Math.max(config.timeouts.step, config.timeouts.firstVisit);
        runner = runnerFor({ ...workspace, config: { ...config, timeouts: { ...config.timeouts, step: patience } } });
        login = await runner.tryFlows([LOGIN_FLOW], true);
        const wait = `each step waited up to ${Math.round(patience / 1000)} s${config.timeouts.firstVisit > config.timeouts.step ? ' ("first visit to an area")' : ''}`;
        tries.push(
          login.ok
            ? `It passed on the second try, in which ${wait}. The first try stopped at ${where(firstTry)}. Reason: ${firstTry.cause ?? firstTry.reason}. The login page was probably still loading.`
            : `It failed twice. The first try stopped at ${where(firstTry)}. Reason: ${firstTry.cause ?? firstTry.reason}. In the second try ${wait}.`,
        );
      }
      let loggedIn = false;
      let homeFacts: PageFacts | undefined;
      if (!login.ok) {
        // A blank page on the very first step is the address, not the password (B-34). Two
        // tries that both stopped before the password point at a slow page (B-62).
        const hint =
          (login.failure.cause ?? login.failure.reason) === 'Blank page' && login.failure.step.command === 'open'
            ? `The login page showed nothing at ${config.app.baseUrl}${config.app.loginPage}. Check "base url" and "login page" in ${CONFIG_FILE}, and that the app is running there.`
            : tries.length > 0 && loginFlow && mayTryLoginAgain(login.failure, loginFlow, (text) => workspace.values.usesSecret(text))
              ? `If the login page is still loading at that step, raise "first visit to an area" in ${CONFIG_FILE}, or add its loader to "busy indicators". If it has loaded, correct journeys/${LOGIN_FLOW}.yaml, or record it again with "autoexplore record --flow ${LOGIN_FLOW}".`
              : `Check the login in ${SECRETS_FILE}. Then correct journeys/${LOGIN_FLOW}.yaml, or record it again with "autoexplore record --flow ${LOGIN_FLOW}".`;
        add('Login', 'problem', failed('The login flow', login.failure, tries), hint);
      } else if (!(await atHome())) {
        add('Login', 'problem', [`The login flow passed but did not end on the home page ${config.app.homePage}.`, ...tries], 'Check "home page" in the config and the last step of the login flow.');
      } else {
        loggedIn = true;
        // Counted once the home page is quiet, like probe does, so late parts are in the count.
        await quiet();
        homeFacts = await session.current.inpage.call('facts');
        const works = ['The login flow works and reaches the home page.', ...tries];
        // Runs give each step the "step" wait, so a slow login page can stop them too.
        const slow = tries.length > 0 ? ['If runs stop at the login too, raise "step" in the config, or add the login page\'s loader to "busy indicators".'] : [];
        const home = existsSync(flowFile(paths, HOME_FLOW)) ? await runner.tryFlows([HOME_FLOW], false) : undefined;
        if (!home) add('Login', 'problem', [...works, `journeys/${HOME_FLOW}.yaml is missing.`], 'Record it with "autoexplore record --flow common/go-home --after common/login".');
        else if (!home.ok) add('Login', 'problem', [...works, ...failed(`The flow ${HOME_FLOW}`, home.failure)], `Correct journeys/${HOME_FLOW}.yaml, or record it again with "autoexplore record --flow ${HOME_FLOW} --after ${LOGIN_FLOW}".`);
        else add('Login', 'ok', [...works, `${HOME_FLOW} leads back to the home page by clicking.`, ...slow]);
      }

      // 7. React, Material UI and test ids
      const facts = homeFacts ?? loginFacts;
      if (facts) {
        const share = facts.interactive === 0 ? 0 : Math.round((facts.withTestId / facts.interactive) * 100);
        const lines = [
          `React: ${facts.react ? 'yes' : 'not detected'}. Material UI: ${facts.materialUi ? 'yes' : 'not detected'}.`,
          `On the ${homeFacts ? 'home' : 'login'} page ${facts.withTestId} of ${facts.interactive} elements a person can use have a test id (${share}%).`,
        ];
        if (facts.emptyTestIds > 0) lines.push(`${facts.emptyTestIds} element${facts.emptyTestIds === 1 ? ' has' : 's have'} an empty test id.`);
        if (facts.duplicateTestIds.length > 0) {
          const count = facts.duplicateTestIds.length;
          lines.push(`${count} test id${count === 1 ? ' is' : 's are'} used more than once on this page.`);
          if (details) lines.push(`${DETAIL_MARK} they are ${facts.duplicateTestIds.slice(0, 10).join(', ')}${count > 10 ? ' and more' : ''}.`);
        }
        add('React, Material UI and test ids', facts.react && facts.materialUi ? 'ok' : 'info', lines);
      } else {
        skip('React, Material UI and test ids', 'no page could be read.');
      }

      // 8. Components
      if (loginFacts || homeFacts) {
        const lines: string[] = [];
        if (loginFacts) lines.push(`Login page: ${describeKinds(loginFacts)}. Clickable things it could not classify: ${loginFacts.unclassified}.`);
        if (homeFacts) lines.push(`Home page: ${describeKinds(homeFacts)}. Clickable things it could not classify: ${homeFacts.unclassified}.`);
        lines.push('"Could not classify" counts things recognised only by a click handler or a pointer cursor. The tool treats them as cards.');
        add('Components', 'info', lines);
      } else {
        skip('Components', 'no page could be read.');
      }

      // 9. What ends the session
      if (!loggedIn) {
        skip('What ends the session', 'the login did not work.');
      } else {
        const outcomes: Array<[string, boolean | undefined]> = [];
        const tryOne = async (name: string, act: () => Promise<void>): Promise<void> => {
          const again = await runner.tryFlows([LOGIN_FLOW], true);
          if (!again.ok) {
            outcomes.push([name, undefined]);
            return;
          }
          try {
            await act();
            await quiet();
            outcomes.push([name, !(await atHome())]);
          } catch {
            outcomes.push([name, true]);
          }
        };
        await tryOne('A reload', async () => {
          await session.current.page.reload({ waitUntil: 'load', timeout: config.timeouts.firstVisit });
        });
        await tryOne('The back button', async () => {
          const { page } = session.current;
          await page.goBack({ waitUntil: 'commit', timeout: config.timeouts.step }).catch(() => null);
          await quiet();
          if (!(await atHome())) {
            await page.goForward({ waitUntil: 'commit', timeout: config.timeouts.step }).catch(() => null);
          }
        });
        await tryOne('A typed address', async () => {
          await session.current.page.goto(`${config.app.baseUrl}${config.app.homePage}`, { waitUntil: 'load', timeout: config.timeouts.firstVisit });
        });
        const lines = outcomes.map(([name, out]) => `${name}: ${out === undefined ? 'could not be tested' : out ? 'logs the session out' : 'keeps the session'}.`);
        const anyLogsOut = outcomes.some(([, out]) => out === true);
        const wanted = anyLogsOut ? 'yes' : 'no';
        const set = config.app.backAndReloadLogOut ? 'yes' : 'no';
        if (wanted === set) add('What ends the session', 'ok', [...lines, `"back and reload log out: ${set}" in the config is right for this app.`]);
        else add('What ends the session', 'problem', [...lines, `The config says "back and reload log out: ${set}".`], `Set "back and reload log out: ${wanted}" in ${CONFIG_FILE}.`);
      }

      // 10. Extra scripts
      const scripts = [...(loginFacts?.scripts ?? []), ...(homeFacts?.scripts ?? [])];
      // Only a count: the addresses are the app's business, not the report's.
      const blocking = config.browser.blockOtherSites
        ? `Requests to other sites are stopped in the browser ("block other sites: yes"): ${session.blockedRequests} so far.`
        : 'Requests to other sites are let through ("block other sites: no"). An office proxy may ask for a password.';
      add('Extra scripts', 'info', [...WATCHED_SCRIPTS.map(([name, pattern]) => `The ${name} is ${scripts.some((script) => pattern.test(script)) ? 'loaded' : 'not loaded'}.`), blocking]);
    } finally {
      await session.close();
    }
  }
  if (choice && (!workspace || !appAnswers)) await choice.browser.close().catch(() => undefined);

  // 11. Upload sample file
  if (workspace) {
    const shown = path.relative(paths.root, workspace.uploadFile);
    if (existsSync(workspace.uploadFile)) add('Upload sample file', 'ok', [`${shown} is there.`]);
    else add('Upload sample file', 'problem', [`${shown} is missing.`], `Put a small PDF there, or change "upload file" in ${SEED_FILE}.`);
  } else {
    skip('Upload sample file', 'the workspace settings could not be read.');
  }

  // 12. Applitools: where the key, server and proxy come from (never their values), Kerberos, and the connection.
  if (workspace?.config.applitools.enabled) {
    const applitools = await checkApplitools(workspace.config, paths.root, log);
    add('Applitools', applitools.status, applitools.lines, applitools.fix);
  } else {
    skip('Applitools', 'it is switched off in the config.');
  }

  return { checks, healthy: checks.every((check) => check.status !== 'problem') };
}
