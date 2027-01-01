// The `autoexplore` command. Every command here calls a function that the control center
// will call too, so nothing works only on the command line.
// What each command does for a person: docs/CLI_COMMANDS.md.
import { Command, CommanderError } from 'commander';
import { SetupError } from '../core/index.js';
import { commandsCommand } from './commands.js';
import { doctorCommand, type DoctorCliOptions } from './doctor.js';
import { exploreCommand } from './explore.js';
import { initCommand } from './init.js';
import { lintCommand } from './lint.js';
import { mocksCommand } from './mocks.js';
import { probeCommand, type ProbeCliOptions } from './probe.js';
import { recordCommand, type RecordCliOptions } from './record.js';
import { reportCommand, type ReportCliOptions } from './report.js';
import { retargetCommand, type RetargetCliOptions } from './retarget.js';
import { runCommand, type RunCliOptions } from './run.js';
import { reportSetupError, say, withCommonOptions, workspaceFolder, type CommonOptions, type ExploreCliOptions } from './shared.js';

/** Commands that are planned and not built yet, with the phase of docs/PLAN.md that brings them. */
const LATER: Array<[string, string, number]> = [
  ['guide', 'turns a short waypoint list into a full journey', 7],
  ['ui', 'starts the control center page', 8],
];

/** Runs the command line and answers the exit code: 0 fine, 1 something failed, 2 the setup is wrong. */
export async function main(argv: string[]): Promise<number> {
  let exitCode = 0;
  let workspaceForErrors = process.cwd();
  const program = new Command('autoexplore');
  program
    .description('Explores a web app on localhost, writes readable YAML journeys and replays them as regression tests. Fully local, no AI.')
    .exitOverride()
    .showHelpAfterError('(add --help to see the options)');

  /** Wraps a command so its exit code is kept and its workspace is known when an error is printed. */
  const action =
    <Args extends unknown[]>(handler: (...args: Args) => number | Promise<number>, optionsAt: number) =>
    async (...args: unknown[]): Promise<void> => {
      const options = (args[optionsAt] ?? {}) as CommonOptions;
      workspaceForErrors = workspaceFolder(options);
      exitCode = await handler(...(args as Args));
    };

  withCommonOptions(program.command('init [folder]').description('create the folder and starter files for a new app'), false).action(
    action((folder: string | undefined) => initCommand(folder), 1),
  );

  withCommonOptions(program.command('doctor').description('check that everything is set up and login works'), true)
    .option('--details', 'also print the full reason of a failed check; it can show text from the page, so it is not for sharing')
    .action(action((options: DoctorCliOptions) => doctorCommand(options), 0));

  withCommonOptions(program.command('run [paths...]').description('replay journeys and report pass or fail'), true)
    .option('--all', 'run everything')
    .option('--tag <tag>', 'run journeys carrying this tag')
    .option('--failed', 'run only the journeys that did not pass in the last run')
    .option('--resume', 'continue a run that was paused, stopped or interrupted')
    .option('--no-visual', 'skip Applitools for this run; local screenshots are still taken')
    .option('--fresh-login', 'log in again for every journey')
    .option('--no-mocks', 'play journeys with the default data only, whatever their "run with:" line says')
    .action(action((paths: string[], options: RunCliOptions) => runCommand(paths, options), 1));

  withCommonOptions(program.command('lint [paths...]').description('check journey files for mistakes'), false).action(
    action((paths: string[], options: CommonOptions) => lintCommand(paths, options), 1),
  );

  withCommonOptions(program.command('retarget [folder]').description('change one target in every journey, after a test id was renamed'), false)
    .option('--from <target>', 'the target as it is written in the journeys today')
    .option('--to <target>', 'the target to write in its place')
    .option('--dry-run', 'only list the files and lines that would change')
    .option('--include-manual', 'also change files in journeys/manual')
    .action(action((folder: string | undefined, options: RetargetCliOptions) => retargetCommand(folder, options), 1));

  program
    .command('commands')
    .description('show the words allowed in journey files')
    .option('--write', "rewrite docs/YAML_COMMANDS.md from the tool's own definitions")
    .action(action((options: { write?: boolean }) => commandsCommand(options), 0));

  withCommonOptions(program.command('report').description('open the latest report'), false)
    .option('--run <id>', 'the report of an earlier run')
    .option('--coverage', 'the coverage report from the last crawl')
    .option('--worklist', 'the list of elements that need a test id')
    .action(action((options: ReportCliOptions) => reportCommand(options), 0));

  withCommonOptions(program.command('probe [route]').description('describe how one page is built, without its text'), true)
    .option('--after <journey>', 'replay this journey by clicking, then describe the page it ends on')
    .option('--manual', 'you click to the page yourself, then press Enter')
    .option('--popups', 'also open each dropdown, autocomplete and date picker once, and close it with Escape')
    .option('--only <kind>', 'describe only one kind of component, such as date or select')
    .option('--own-classes', "also list the app's own class names, not only Mui ones")
    .option('--out <file>', 'where to save the report (default: reports/probe/<page>.txt)')
    .action(action((route: string | undefined, options: ProbeCliOptions) => probeCommand(route, options), 1));

  withCommonOptions(program.command('record').description('you click, it writes the journey'), true)
    .option('--name <path>', 'record a journey and save it under journeys/manual/')
    .option('--flow <path>', 'record a shared flow, such as common/login, without logging in first')
    .option('--after <journey or flow>', 'replay this first, then record from where it ends')
    .option('--title <text>', 'the title to write on the first line of the file')
    .action(action((options: RecordCliOptions) => recordCommand(options), 0));

  withCommonOptions(program.command('explore').description('crawl the app by itself: click, fill forms by the data rules, and write the journeys it found'), true)
    .option('--resume', 'continue a crawl that was paused, stopped or interrupted')
    .option('--fresh', 'forget the saved crawl and start over; the old one is kept in .autoexplore/explore-previous/. With --only-mocks: try every mock again')
    .option('--area <name>', 'crawl only one top menu item, one of the entry points in explore.seed.yaml')
    .option('--budget <time>', 'stop by itself after this long, such as 2h or 45m; it can be resumed')
    .option('--max-journeys <n>', 'stop the crawl once this many journeys can be written')
    .option('--when-stuck <what>', 'ask or park, for forms it cannot pass: ask shows them to you during the crawl')
    .option('--resolve', 'go through the stuck queue in a visible window: you fill each parked form once')
    .option('--only-mocks', 'no crawl: only try mocks on the journeys that are there, those that are new, changed or failed the last time, and explore what is new with them')
    .option('--no-mocks', 'crawl and write journeys, and leave mocks out')
    .action(action((options: ExploreCliOptions) => exploreCommand(options), 0));

  withCommonOptions(program.command('mocks [folders...]').description("draft mocks.yaml from the front end's own tests; it only adds"), false).action(
    action((folders: string[], options: CommonOptions) => mocksCommand(folders, options), 1),
  );

  for (const [name, description, phase] of LATER) {
    program
      .command(name)
      .description(`${description} (not built yet: Phase ${phase})`)
      .allowUnknownOption()
      .allowExcessArguments()
      .action(() => {
        say(`"autoexplore ${name}" is not built yet. It arrives with Phase ${phase} of docs/PLAN.md.`);
        exitCode = 2;
      });
  }

  try {
    await program.parseAsync(argv);
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode === 0 ? 0 : 2;
    if (error instanceof SetupError) return reportSetupError(error, workspaceForErrors);
    throw error;
  }
  return exitCode;
}
