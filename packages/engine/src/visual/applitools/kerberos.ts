// Kerberos login to the office proxy (docs/ARCHITECTURE.md, section 12; DECISIONS B-46).
// Applitools' own package does the login when APPLITOOLS_PROXY_AUTH=negotiate. It needs the
// native `kerberos` package, which it looks for from the folder the tool runs in. The bank's
// network blocks the download or build of its native part, so the team keeps a prebuilt file
// for Apple Silicon Macs. That file sits in `vendor/` at the top of the AutoExplore folder
// (git-ignored), and is unpacked into `node_modules/kerberos` when it is needed. An
// `npm install` removes it again; the next run puts it back. The file's name and version carry
// the bank's name, so neither is ever printed.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

/** The commands that clear macOS's quarantine mark, to run in the AutoExplore folder (B-47). */
export const CLEAR_QUARANTINE = 'xattr -d com.apple.quarantine vendor/kerberos-*.tgz && xattr -dr com.apple.quarantine node_modules/kerberos';

/** True when macOS refused to load the native part (Gatekeeper), not when it is simply broken. */
export function blockedByMacOs(message: string): boolean {
  return /system policy|not valid for use in process|code signature|quarantine|could not verify/i.test(message);
}

/** Why the native part cannot be loaded, in words, with the commands when macOS blocked it. */
export function kerberosLoadProblem(message: string, appleSilicon: boolean): string {
  if (blockedByMacOs(message)) {
    return `macOS refused to load the kerberos package ("Apple could not verify" it): the team's file carries the quarantine mark of a download. If you trust the team's file, run this in the AutoExplore folder: ${CLEAR_QUARANTINE}`;
  }
  return `The kerberos package is there but cannot be loaded on this computer${appleSilicon ? '' : " (the team's file is built for Apple Silicon Macs)"}: ${message}`;
}

/**
 * Unpacks a .tgz the way npm does: gzip, then the tar entries, files and folders only, so no
 * macOS quarantine mark is passed on (B-47). An entry that would land outside `into` stops it.
 */
export function unpackTgz(file: string, into: string): void {
  const data = gunzipSync(readFileSync(file));
  const root = path.resolve(into);
  let offset = 0;
  let nextName: string | undefined;
  while (offset + 512 <= data.length) {
    const header = data.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const text = (start: number, length: number): string => {
      const raw = header.subarray(start, start + length);
      const end = raw.indexOf(0);
      return raw.subarray(0, end === -1 ? raw.length : end).toString('utf8');
    };
    const size = parseInt(text(124, 12).trim() || '0', 8);
    const type = text(156, 1) || '0';
    const prefix = text(345, 155);
    const body = data.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') {
      // A pax header: "<length> path=<name>" sets the name of the next entry.
      const found = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(body.toString('utf8'));
      if (found) nextName = found[1];
      continue;
    }
    if (type === 'L') {
      nextName = body.toString('utf8').replace(/\0+$/, '');
      continue;
    }
    if (type === 'g') continue;
    const name = nextName ?? (prefix ? `${prefix}/${text(0, 100)}` : text(0, 100));
    nextName = undefined;
    const target = path.resolve(root, name);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) throw new Error(`the file holds an entry outside its folder (${name})`);
    if (type === '5') {
      mkdirSync(target, { recursive: true });
    } else if (type === '0' || type === '7') {
      mkdirSync(path.dirname(target), { recursive: true });
      const mode = parseInt(text(100, 8).trim() || '644', 8);
      writeFileSync(target, body, { mode: (mode & 0o777) | 0o600 });
    }
    // Links and other entry kinds are not needed by a package and are left out.
  }
}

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
    unpackTgz(state.vendorFile, scratch);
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
