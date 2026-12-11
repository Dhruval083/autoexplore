// `autoexplore doctor`: a health check. It tests each thing the tool needs and says what to
// fix. It changes nothing in the workspace. Its output is made to be photographed and sent
// on, so nothing it prints contains page text, test ids or account data: a failure is given
// as its reason from the fixed list, the file, the line and the command. Only with
// `details` does it add the lines that can quote the page, marked as not for sharing.
// The twelve checks are listed in docs/CLI_COMMANDS.md, section 3.2.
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
  SECRETS_FILE,
  SEED_FILE,
  SetupError,
  settle,
  workspacePaths,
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
  const failed = (what: string, failure: FailureInfo): string[] => {
    const lines = [`${what} failed. Reason: ${failure.cause ?? failure.reason}.`];
    if (failure.step.line > 0) {
      const file = path.relative(paths.root, failure.step.file).split(path.sep).join('/');
      lines.push(`Failing step: ${file}, line ${failure.step.line}${failure.step.command ? `, command "${failure.step.command}"` : ''}.`);
    }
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
    try {
      const reply = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'manual' });
      appAnswers = reply.status < 500;
      if (appAnswers) add('The app answers', 'ok', [`${url} answered with status ${reply.status}.`]);
      else add('The app answers', 'problem', [`${url} answered with status ${reply.status}.`], 'Check the app on localhost. It is running but reports a server error.');
    } catch {
      add('The app answers', 'problem', [`Nothing answered at ${url}.`], 'Start the app on localhost, or correct "base url" in the config.');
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
    const runner = new JourneyRunner({
      workspace,
      session,
      visual: new LocalScreenshots(),
      freshLogin: false,
      noVisual: true,
      reportFolder: path.join(paths.state, 'doctor'),
      log: () => undefined,
    });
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
      const login = await runner.tryFlows([LOGIN_FLOW], true);
      let loggedIn = false;
      let homeFacts: PageFacts | undefined;
      if (!login.ok) {
        // A blank page on the very first step is the address, not the password (B-34).
        const hint =
          (login.failure.cause ?? login.failure.reason) === 'Blank page' && login.failure.step.command === 'open'
            ? `The login page showed nothing at ${config.app.baseUrl}${config.app.loginPage}. Check "base url" and "login page" in ${CONFIG_FILE}, and that the app is running there.`
            : `Check the login in ${SECRETS_FILE}. Then correct journeys/${LOGIN_FLOW}.yaml, or record it again with "autoexplore record --flow ${LOGIN_FLOW}".`;
        add('Login', 'problem', failed('The login flow', login.failure), hint);
      } else if (!(await atHome())) {
        add('Login', 'problem', [`The login flow passed but did not end on the home page ${config.app.homePage}.`], 'Check "home page" in the config and the last step of the login flow.');
      } else {
        loggedIn = true;
        // Counted once the home page is quiet, like probe does, so late parts are in the count.
        await quiet();
        homeFacts = await session.current.inpage.call('facts');
        const home = existsSync(flowFile(paths, HOME_FLOW)) ? await runner.tryFlows([HOME_FLOW], false) : undefined;
        if (!home) add('Login', 'problem', ['The login flow works and reaches the home page.', `journeys/${HOME_FLOW}.yaml is missing.`], 'Record it with "autoexplore record --flow common/go-home --after common/login".');
        else if (!home.ok) add('Login', 'problem', ['The login flow works and reaches the home page.', ...failed(`The flow ${HOME_FLOW}`, home.failure)], `Correct journeys/${HOME_FLOW}.yaml, or record it again with "autoexplore record --flow ${HOME_FLOW} --after ${LOGIN_FLOW}".`);
        else add('Login', 'ok', ['The login flow works and reaches the home page.', `${HOME_FLOW} leads back to the home page by clicking.`]);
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
