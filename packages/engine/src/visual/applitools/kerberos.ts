// Kerberos login to the office proxy (docs/ARCHITECTURE.md, section 12; DECISIONS B-46).
// Applitools' own package does the login when APPLITOOLS_PROXY_AUTH=negotiate. It needs the
// native `kerberos` package, which it looks for from the folder the tool runs in. The bank's
// network blocks the download or build of its native part, so the team keeps a prebuilt file
// for Apple Silicon Macs. That file sits in `vendor/` at the top of the AutoExplore folder
// (git-ignored), and is unpacked into `node_modules/kerberos` when it is needed. An
// `npm install` removes it again; the next run puts it back. The file's name and version carry
// the bank's name, so neither is ever printed.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The AutoExplore folder: the one that holds `packages/engine`. */
export function projectRoot(): string {
  const engine = fileURLToPath(new URL('../../../', import.meta.url));
  const top = path.resolve(engine, '..', '..');
  return existsSync(path.join(top, 'package.json')) && existsSync(path.join(top, 'packages')) ? top : path.resolve(engine);
}

export interface KerberosState {
  /** `kerberos` can be found from the folder the tool runs in. */
  installed: boolean;
  /** The prebuilt file in vendor/, if there is one. Never printed: its name carries the bank's name. */
  vendorFile?: string;
  /** The folder the tool runs in is inside the AutoExplore folder, where the unpacked package is found. */
  runsInside: boolean;
  /** The prebuilt file is for Apple Silicon Macs. */
  appleSilicon: boolean;
}

/** Can `kerberos` be found the way Applitools' package looks for it: from the folder the tool runs in. */
function findable(cwd: string): boolean {
  try {
    createRequire(path.join(cwd, 'package.json')).resolve('kerberos');
    return true;
  } catch {
    return false;
  }
}

export function kerberosState(root = projectRoot(), cwd = process.cwd()): KerberosState {
  const vendor = path.join(root, 'vendor');
  let vendorFile: string | undefined;
  if (existsSync(vendor)) {
    const files = readdirSync(vendor)
      .filter((name) => /^kerberos[-_].*\.tgz$/i.test(name))
      .map((name) => path.join(vendor, name))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    vendorFile = files[0];
  }
  const inside = path.relative(root, path.resolve(cwd));
  return {
    installed: findable(cwd),
    ...(vendorFile ? { vendorFile } : {}),
    runsInside: inside === '' || (!inside.startsWith('..') && !path.isAbsolute(inside)),
    appleSilicon: process.platform === 'darwin' && process.arch === 'arm64',
  };
}

/** Why Kerberos cannot be used, in words, or null when it can (unpacking the file first if needed). */
export function ensureKerberos(log: (line: string) => void, root = projectRoot(), cwd = process.cwd()): string | null {
  const state = kerberosState(root, cwd);
  if (state.installed) return null;
  if (!state.vendorFile) {
    return 'APPLITOOLS_PROXY_AUTH is "negotiate", but the kerberos package is not installed and the vendor folder of AutoExplore has no kerberos .tgz file. Copy the team\'s prebuilt kerberos file there (docs/HUMAN_EFFORT.md, 3.3).';
  }
  if (!state.runsInside) {
    return 'APPLITOOLS_PROXY_AUTH is "negotiate", and the kerberos package is found only from inside the AutoExplore folder. Run autoexplore from there, for example with --workspace.';
  }
  const target = path.join(root, 'node_modules', 'kerberos');
  const scratch = mkdtempSync(path.join(root, 'node_modules', '.kerberos-'));
  try {
    execFileSync('tar', ['-xzf', state.vendorFile, '-C', scratch], { stdio: 'ignore' });
    const top = readdirSync(scratch);
    const unpacked = top.length === 1 ? path.join(scratch, top[0] as string) : scratch;
    const manifest = JSON.parse(readFileSync(path.join(unpacked, 'package.json'), 'utf8')) as { name?: string };
    if (manifest.name !== 'kerberos') return 'The kerberos .tgz file in the vendor folder does not hold the kerberos package.';
    rmSync(target, { recursive: true, force: true });
    renameSync(unpacked, target);
  } catch (error) {
    return `The kerberos .tgz file in the vendor folder could not be unpacked (${(error instanceof Error ? error.message : String(error)).split('\n')[0]}).`;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  if (!findable(cwd)) return 'The kerberos package was unpacked from the vendor folder but still cannot be found.';
  log(`The kerberos package for the proxy login was set up from the vendor folder${state.appleSilicon ? '' : ' (it is built for Apple Silicon Macs; this computer is not one)'}.`);
  return null;
}

/** Loads the native part, to tell a file built for another computer from one that works. */
export function kerberosLoads(cwd = process.cwd()): string | null {
  try {
    createRequire(path.join(cwd, 'package.json'))('kerberos');
    return null;
  } catch (error) {
    return (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? 'unknown error';
  }
}
