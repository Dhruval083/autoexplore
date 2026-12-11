// The Applitools check of `autoexplore doctor` (docs/CLI_COMMANDS.md, section 3.2, check 12).
// It says where the key, the server and the proxy come from, never their values, sets up
// Kerberos if the proxy needs it, and asks the server for the account's settings through the
// same code the uploads use. That makes no test and no batch in Applitools.
import type { Config } from '../../core/index.js';
import { blockedByMacOs, CLEAR_QUARANTINE, ensureKerberos, kerberosLoadProblem, kerberosLoads, kerberosState, type KerberosState } from './kerberos.js';
import { checkBrowsers, environmentName } from './names.js';
import { firstLine } from './provider.js';
import { loadEyesSdk, type EyesSdk } from './sdk.js';
import { applitoolsSettings, exportProxyAuth, redactor, type SettingsSources } from './settings.js';

export interface ApplitoolsCheck {
  status: 'ok' | 'problem';
  lines: string[];
  fix?: string;
}

export interface ApplitoolsCheckOptions {
  sdk?: () => EyesSdk;
  sources?: SettingsSources;
  kerberos?: { state: () => KerberosState; ensure: (log: (line: string) => void) => string | null; loads: () => string | null };
}

const PUBLIC_SERVER = 'https://eyesapi.applitools.com';

/** One line on how to fix a failed connection, from the error's words. */
function connectionFix(reason: string, negotiate: boolean): string {
  if (/\b401\b|unauthori[sz]ed|api ?key/i.test(reason)) return 'The key was refused: check APPLITOOLS_API_KEY, or the ~/.netrc line, for the team in the config.';
  if (/\b407\b/.test(reason)) return negotiate ? 'The proxy refused the Kerberos login: run "klist" to see that you have a ticket, and check that HTTPS_PROXY names the proxy by its host name.' : 'The proxy asks for a login: set APPLITOOLS_PROXY_AUTH=negotiate in the .env for a Kerberos login, as the team\'s tests do.';
  if (/kerberos|negotiate/i.test(reason)) return 'Run "klist" to see that you have a Kerberos ticket, and check that HTTPS_PROXY names the proxy by its host name.';
  if (/ENOTFOUND|getaddrinfo|EAI_AGAIN/i.test(reason)) return 'The server or the proxy name is not known on this network: check APPLITOOLS_SERVER_URL and HTTPS_PROXY.';
  if (/ECONNREFUSED|ETIMEDOUT|ECONNRESET|timed? ?out/i.test(reason)) return 'The connection did not go through: on the office network uploads need HTTPS_PROXY.';
  if (/certificate|self[- ]signed/i.test(reason)) return 'The office proxy replaces certificates: set NODE_EXTRA_CA_CERTS to the office certificate file before running.';
  return 'Check APPLITOOLS_SERVER_URL, HTTPS_PROXY and the key. The full reason is above.';
}

export async function checkApplitools(config: Config, workspaceRoot: string, log: (line: string) => void, options: ApplitoolsCheckOptions = {}): Promise<ApplitoolsCheck> {
  const settings = applitoolsSettings(config.applitools, workspaceRoot, options.sources);
  const redact = redactor(settings);
  const environments = checkBrowsers(config).map((browser) => environmentName(browser, config.applitools.environmentName));
  const lines = [
    `Mode: ${config.applitools.mode}, team ${config.applitools.team}, environment ${environments.join(', ')}, match level ${config.applitools.matchLevel}.`,
  ];
  const problem = (line: string, fix: string): ApplitoolsCheck => ({ status: 'problem', lines: [...lines, line], fix });

  let sdk: EyesSdk;
  try {
    sdk = (options.sdk ?? loadEyesSdk)();
  } catch (error) {
    return problem(`The Applitools package cannot be loaded: ${firstLine(error)}`, 'Run "npm install" in the AutoExplore folder.');
  }
  lines.push(`The Applitools package is installed (version ${sdk.version}).`);
  if (settings.envFile) lines.push('A .env file next to the config was read (only the Applitools and proxy lines).');
  const skipped = settings.envPlaceholders ?? [];
  if (skipped.length > 0) {
    lines.push(`In the .env, ${skipped.join(', ')} still ${skipped.length === 1 ? 'holds its' : 'hold their'} sample value from .env.example, so ${skipped.length === 1 ? 'it is' : 'they are'} skipped.`);
  }

  if (!settings.apiKey) {
    return problem(
      'No Applitools key was found: not in APPLITOOLS_API_KEY, not in a .env next to the config, not in ~/.netrc.',
      `Set APPLITOOLS_API_KEY in the .env next to the config, or add "machine applitools.${config.applitools.team} login ${config.applitools.team} password <key>" to ~/.netrc.`,
    );
  }
  lines.push(`The key was found in ${settings.keyFrom}.`);
  lines.push(
    settings.serverFrom === 'the config'
      ? `The server address comes from the config${settings.serverUrl === PUBLIC_SERVER ? ' (Applitools\' public cloud)' : ''}.`
      : `The server address comes from APPLITOOLS_SERVER_URL in ${settings.serverFrom}.`,
  );
  lines.push(
    settings.proxyUrl
      ? `Uploads go through the proxy from HTTPS_PROXY in ${settings.proxyFrom}${settings.negotiate ? ', with a Kerberos login (APPLITOOLS_PROXY_AUTH=negotiate)' : ''}.`
      : 'No proxy is set (HTTPS_PROXY), so uploads go straight to the server.',
  );

  if (settings.negotiate) {
    const kerberos = options.kerberos ?? { state: () => kerberosState(), ensure: ensureKerberos, loads: () => kerberosLoads() };
    const state = kerberos.state();
    const why = kerberos.ensure(log);
    if (why) return problem(why, state.vendorFile ? 'Run autoexplore from inside the AutoExplore folder.' : 'Copy the team\'s prebuilt kerberos .tgz file into the vendor folder at the top of AutoExplore.');
    const loadError = kerberos.loads();
    if (loadError) {
      return problem(
        kerberosLoadProblem(redact(loadError), state.appleSilicon),
        blockedByMacOs(loadError) ? `If you trust the team's file, run in the AutoExplore folder: ${CLEAR_QUARANTINE}` : "Use the team's prebuilt kerberos file made for this kind of Mac.",
      );
    }
    lines.push(state.installed ? 'The kerberos package for the proxy login is installed.' : 'The kerberos package for the proxy login was set up from the vendor folder.');
    exportProxyAuth(settings, options.sources?.env);
  }

  try {
    await sdk.checkAccount({ serverUrl: settings.serverUrl, apiKey: settings.apiKey, ...(settings.proxyUrl ? { proxyUrl: settings.proxyUrl } : {}) });
  } catch (error) {
    const reason = redact(firstLine(error));
    return problem(`Applitools could not be reached: ${reason}`, connectionFix(reason, settings.negotiate));
  }
  lines.push('Applitools answered: the key, the server and the proxy work.');
  return { status: 'ok', lines };
}
