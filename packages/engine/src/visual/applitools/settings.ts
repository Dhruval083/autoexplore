// Where the Applitools key, server and proxy come from (docs/ARCHITECTURE.md, section 12):
// the environment first, then the workspace's git-ignored `.env`, as in the team's own tests;
// the key also from `~/.netrc` (`machine applitools.<team>`), as the team's standard says.
// Values are never printed; only where each one came from.
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { isPlaceholder, type Config } from '../../core/index.js';

/** The only keys read from a `.env`. Anything else in it is left alone. */
export const ENV_KEYS = ['APPLITOOLS_API_KEY', 'APPLITOOLS_SERVER_URL', 'APPLITOOLS_PROXY_AUTH', 'HTTPS_PROXY', 'https_proxy'] as const;

export type Source = 'the environment' | '.env' | '~/.netrc' | 'the config';

export interface ApplitoolsSettings {
  apiKey?: string;
  /** Where the key came from; undefined when none was found. */
  keyFrom?: Source;
  serverUrl: string;
  serverFrom: Source;
  /** The proxy uploads go through, if any. */
  proxyUrl?: string;
  proxyFrom?: Source;
  /** `APPLITOOLS_PROXY_AUTH=negotiate`: the proxy login uses Kerberos. */
  negotiate: boolean;
  /** The `.env` that was read, if there is one. */
  envFile?: string;
  /** Keys of the `.env` skipped because they still hold the sample value of `.env.example` (B-51). */
  envPlaceholders?: string[];
}

function parseEnvFile(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  try {
    return parseEnv(readFileSync(file, 'utf8')) as Record<string, string>;
  } catch {
    return {};
  }
}

/**
 * The known keys of a `.env` file. A file that cannot be read gives nothing. A line that still
 * holds the sample value of `.env.example`, like `SERVER_URL`, is skipped (B-51).
 */
export function readEnvFile(file: string): Partial<Record<(typeof ENV_KEYS)[number], string>> {
  const parsed = parseEnvFile(file);
  const known: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};
  for (const key of ENV_KEYS) {
    const value = parsed[key]?.trim();
    if (value && !isPlaceholder(value)) known[key] = value;
  }
  return known;
}

/** The known keys of a `.env` file that still hold a sample value. Names only. */
export function envPlaceholders(file: string): string[] {
  const parsed = parseEnvFile(file);
  return ENV_KEYS.filter((key) => {
    const value = parsed[key]?.trim();
    return value !== undefined && isPlaceholder(value);
  });
}

/** The password of `machine <name>` in a netrc file, or undefined. */
export function netrcPassword(text: string, machine: string): string | undefined {
  // Tokens separated by white space; `macdef` blocks run to an empty line and are skipped.
  const lines = text.split(/\r?\n/);
  const tokens: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (/^\s*#/.test(line)) continue;
    const parts = line.trim().split(/\s+/).filter((part) => part !== '');
    if (parts[0] === 'macdef') {
      while (index + 1 < lines.length && (lines[index + 1] ?? '').trim() !== '') index += 1;
      continue;
    }
    tokens.push(...parts);
  }
  let current: string | undefined;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === 'machine') current = tokens[++index];
    else if (token === 'default') current = undefined;
    else if (token === 'password' && current === machine) return tokens[index + 1];
    else if (token === 'login' || token === 'account' || token === 'password') index += 1;
  }
  return undefined;
}

export interface SettingsSources {
  env?: NodeJS.ProcessEnv;
  /** The home folder, where `.netrc` is looked for. */
  home?: string;
}

export function applitoolsSettings(config: Config['applitools'], workspaceRoot: string, sources: SettingsSources = {}): ApplitoolsSettings {
  const env = sources.env ?? process.env;
  const envFile = path.join(workspaceRoot, '.env');
  const file = readEnvFile(envFile);
  const skipped = envPlaceholders(envFile);
  const pick = (...keys: Array<(typeof ENV_KEYS)[number]>): { value?: string; from?: Source } => {
    for (const key of keys) {
      const value = env[key]?.trim();
      if (value) return { value, from: 'the environment' };
    }
    for (const key of keys) {
      const value = file[key];
      if (value) return { value, from: '.env' };
    }
    return {};
  };

  const key = pick('APPLITOOLS_API_KEY');
  let apiKey = key.value;
  let keyFrom = key.from;
  if (!apiKey) {
    const netrc = path.join(sources.home ?? os.homedir(), '.netrc');
    if (existsSync(netrc)) {
      try {
        apiKey = netrcPassword(readFileSync(netrc, 'utf8'), `applitools.${config.team}`);
        if (apiKey) keyFrom = '~/.netrc';
      } catch {
        // An unreadable ~/.netrc is the same as none.
      }
    }
  }
  const server = pick('APPLITOOLS_SERVER_URL');
  const proxy = pick('HTTPS_PROXY', 'https_proxy');
  const auth = pick('APPLITOOLS_PROXY_AUTH');
  return {
    ...(apiKey ? { apiKey, keyFrom } : {}),
    serverUrl: (server.value ?? config.serverUrl).replace(/\/+$/, ''),
    serverFrom: server.from ?? 'the config',
    ...(proxy.value ? { proxyUrl: proxy.value, proxyFrom: proxy.from } : {}),
    negotiate: auth.value?.toLowerCase() === 'negotiate',
    ...(existsSync(envFile) ? { envFile } : {}),
    ...(skipped.length > 0 ? { envPlaceholders: skipped } : {}),
  };
}

/**
 * Applitools' own package reads `APPLITOOLS_PROXY_AUTH` from the environment of the process
 * itself, so a value from the `.env` is passed on there. A value already set is kept.
 */
export function exportProxyAuth(settings: ApplitoolsSettings, env: NodeJS.ProcessEnv = process.env): void {
  if (settings.negotiate && !env.APPLITOOLS_PROXY_AUTH) env.APPLITOOLS_PROXY_AUTH = 'negotiate';
}

/**
 * Hides the key, and the addresses that came from the environment or the `.env` (the bank's own
 * Applitools host, the office proxy), in any text that is logged or written to a report.
 */
export function redactor(settings: ApplitoolsSettings): (text: string) => string {
  // The host with its port, and the bare host name, which is how network errors print it.
  const hostsOf = (address: string): string[] => {
    try {
      const url = new URL(address);
      return [url.host, url.hostname];
    } catch {
      return [];
    }
  };
  const hidden: Array<[string, string]> = [];
  if (settings.apiKey) hidden.push([settings.apiKey, '<key>']);
  if (settings.proxyUrl) hidden.push([settings.proxyUrl, '<proxy>'], ...hostsOf(settings.proxyUrl).map((host): [string, string] => [host, '<proxy>']));
  if (settings.serverFrom !== 'the config') {
    hidden.push([settings.serverUrl, '<server>'], ...hostsOf(settings.serverUrl).map((host): [string, string] => [host, '<server>']));
  }
  const ordered = hidden.filter(([value]) => value.length >= 4).sort((a, b) => b[0].length - a[0].length);
  return (text) => {
    let out = text.replace(/(api_?key=)[^&\s"')]+/gi, '$1<key>');
    for (const [value, label] of ordered) out = out.split(value).join(label);
    return out;
  };
}
