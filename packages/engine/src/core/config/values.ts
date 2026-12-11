// Values written as ${...} in journeys, and the secrets behind them.
// A secret is never printed: logs, reports and traces show the ${...} form or a mask.
import { closest } from '../text.js';

type Tree = { [key: string]: Tree | string | string[] };

function lookup(tree: unknown, path: string[]): string | undefined {
  let node: unknown = tree;
  for (const part of path) {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

function leafPaths(tree: unknown, prefix: string[] = []): string[] {
  if (tree === null || typeof tree !== 'object' || Array.isArray(tree)) return [];
  return Object.entries(tree as Record<string, unknown>).flatMap(([key, value]) =>
    typeof value === 'string' ? [[...prefix, key].join('.')] : leafPaths(value, [...prefix, key]),
  );
}

/** `login.password` is read from the environment as AUTOEXPLORE_LOGIN_PASSWORD. */
export function envNameFor(key: string): string {
  return `AUTOEXPLORE_${key.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
}

const REFERENCE = /\$\{([^}]+)\}/g;
export const MASK = '********';

/**
 * The sample values that init writes into `secrets.local.yaml` and `.env.example` (B-51):
 * `YOUR_USERNAME`, `YOUR_API_KEY`, `SERVER_URL`, `PROXY_URL`. Such a value was never filled in.
 */
export function isPlaceholder(text: string): boolean {
  return /^(YOUR_[A-Z0-9_]+|SERVER_URL|PROXY_URL)$/.test(text.trim());
}

export class Values {
  private readonly secrets: Tree;
  private readonly settings: Tree;
  private readonly env: NodeJS.ProcessEnv;
  private readonly secretValues = new Set<string>();

  constructor(secrets: unknown, settings: unknown, env: NodeJS.ProcessEnv = process.env) {
    this.secrets = (secrets ?? {}) as Tree;
    this.settings = (settings ?? {}) as Tree;
    this.env = env;
    for (const key of leafPaths(this.secrets)) {
      const value = this.find(key);
      if (value && value.secret && value.text.length >= 3) this.secretValues.add(value.text);
    }
  }

  private find(key: string): { text: string; secret: boolean } | undefined {
    const path = key.split('.').map((part) => part.trim());
    const fromEnv = this.env[envNameFor(key)];
    const fromSecrets = lookup(this.secrets, path);
    if (fromEnv !== undefined && fromEnv !== '') {
      // A value given through the environment is treated as a secret unless it only replaces a plain setting.
      const secret = fromSecrets !== undefined || lookup(this.settings, path) === undefined;
      if (secret && fromEnv.length >= 3) this.secretValues.add(fromEnv);
      return { text: fromEnv, secret };
    }
    if (fromSecrets !== undefined) return { text: fromSecrets, secret: true };
    const fromSettings = lookup(this.settings, path);
    return fromSettings === undefined ? undefined : { text: fromSettings, secret: false };
  }

  /**
   * The secrets that still hold init's sample value, such as `login.username` while it is
   * `YOUR_USERNAME`, and that no environment variable replaces (B-51). Names only.
   */
  placeholders(): string[] {
    return leafPaths(this.secrets).filter((key) => {
      const value = this.find(key);
      return value !== undefined && isPlaceholder(value.text);
    });
  }

  /** The ${...} names used in a text. */
  static references(text: string): string[] {
    return Array.from(text.matchAll(REFERENCE), (match) => (match[1] ?? '').trim());
  }

  /** Every name that could be written inside ${...}. */
  known(): string[] {
    return [...leafPaths(this.secrets), ...leafPaths(this.settings)];
  }

  /** A message for each ${...} in the text that has no value. Empty when all are known. */
  missing(text: string): string[] {
    return Values.references(text)
      .filter((key) => this.find(key) === undefined)
      .map((key) => {
        const near = closest(key, this.known());
        return `"\${${key}}" has no value in the config or the secrets file.${near ? ` Did you mean "\${${near}}"?` : ''}`;
      });
  }

  /** The text with every ${...} replaced. Throws when one has no value. */
  resolve(text: string): string {
    return text.replace(REFERENCE, (_whole, key: string) => {
      const value = this.find(key.trim());
      if (!value) throw new Error(this.missing(`\${${key}}`)[0] ?? `"\${${key}}" has no value.`);
      return value.text;
    });
  }

  /**
   * The name of the secret whose value is exactly this text, such as `login.password`.
   * The recorder uses it to write `${login.password}` in place of what was typed.
   */
  secretNameFor(text: string): string | undefined {
    if (text.length < 3) return undefined;
    return leafPaths(this.secrets).find((key) => {
      const value = this.find(key);
      return value?.secret === true && value.text === text;
    });
  }

  /** True when the text pulls in at least one secret. */
  usesSecret(text: string): boolean {
    return Values.references(text).some((key) => this.find(key)?.secret === true);
  }

  /** Replaces every secret value that appears in a text with a mask. For anything printed or saved. */
  mask(text: string): string {
    let masked = text;
    for (const secret of this.secretValues) masked = masked.split(secret).join(MASK);
    return masked;
  }
}
