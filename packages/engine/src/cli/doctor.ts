// autoexplore doctor: the health check (docs/CLI_COMMANDS.md, section 3.2).
import { DETAIL_MARK, runDoctor } from '../runner/index.js';
import { headlessChoice, say, workspaceFolder, type CommonOptions } from './shared.js';

export interface DoctorCliOptions extends CommonOptions {
  details?: boolean;
}

export async function doctorCommand(options: DoctorCliOptions): Promise<number> {
  const headless = headlessChoice(options);
  const details = options.details === true;
  if (details) {
    say(`With --details the lines that start with "${DETAIL_MARK}" can show text from the page.`);
    say('This output is for you. To pass the result on, run "autoexplore doctor" without --details.');
    say();
  }
  const report = await runDoctor(workspaceFolder(options), { ...(headless !== undefined ? { headless } : {}), details }, say);
  const problems = report.checks.filter((check) => check.status === 'problem').length;
  say();
  say(problems === 0 ? 'Everything the tool needs is in place.' : `${problems} thing${problems === 1 ? '' : 's'} to fix. See the lines marked ✗ above.`);
  return report.healthy ? 0 : 2;
}
