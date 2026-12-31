// A workspace is the folder that holds everything for one app:
// settings, secrets, journeys, reports. Layout: docs/ARCHITECTURE.md, section 5.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { hasErrors, SetupError, type Problem } from '../problems.js';
import { readYaml } from '../yaml/read.js';
import { parseConfig, type Config } from './config.js';
import { Values } from './values.js';

/** The shared flow that logs in. `use: common/login` means "make sure I am logged in". */
export const LOGIN_FLOW = 'common/login';
/** The shared flow that clicks back to the home screen between journeys. */
export const HOME_FLOW = 'common/go-home';

export const CONFIG_FILE = 'autoexplore.config.yaml';
export const SECRETS_FILE = 'secrets.local.yaml';
export const SEED_FILE = 'explore.seed.yaml';
export const DATA_RULES_FILE = 'data-rules.yaml';
/** The mocks, by name (docs/ARCHITECTURE.md, section 18). */
export const MOCKS_FILE = 'mocks.yaml';
export const DEFAULT_UPLOAD_FILE = 'fixtures/sample-upload.pdf';

export interface WorkspacePaths {
  root: string;
  configFile: string;
  secretsFile: string;
  seedFile: string;
  dataRulesFile: string;
  mocksFile: string;
  journeys: string;
  common: string;
  generated: string;
  manual: string;
  guides: string;
  reports: string;
  /** Machine state, not for people. */
  state: string;
}

export function workspacePaths(root: string): WorkspacePaths {
  const folder = path.resolve(root);
  const journeys = path.join(folder, 'journeys');
  return {
    root: folder,
    configFile: path.join(folder, CONFIG_FILE),
    secretsFile: path.join(folder, SECRETS_FILE),
    seedFile: path.join(folder, SEED_FILE),
    dataRulesFile: path.join(folder, DATA_RULES_FILE),
    mocksFile: path.join(folder, MOCKS_FILE),
    journeys,
    common: path.join(journeys, 'common'),
    generated: path.join(journeys, 'generated'),
    manual: path.join(journeys, 'manual'),
    guides: path.join(folder, 'guides'),
    reports: path.join(folder, 'reports'),
    state: path.join(folder, '.autoexplore'),
  };
}

export interface Workspace {
  paths: WorkspacePaths;
  config: Config;
  values: Values;
  /** The file attached by `upload` steps that name none. Absolute path. */
  uploadFile: string;
  /** Things worth telling the person that do not stop the tool. */
  problems: Problem[];
}

/** The file of a shared flow or journey named in `use:`, such as `common/login`. */
export function flowFile(paths: WorkspacePaths, name: string): string {
  return path.join(paths.journeys, `${name.replace(/\.ya?ml$/, '')}.yaml`);
}

function readOptionalYaml(file: string): { data: unknown; problems: Problem[] } {
  if (!existsSync(file)) return { data: {}, problems: [] };
  const yaml = readYaml(readFileSync(file, 'utf8'), file);
  if (hasErrors(yaml.problems)) return { data: {}, problems: yaml.problems };
  return { data: yaml.document.toJS() ?? {}, problems: [] };
}

/**
 * Loads a workspace. Throws a SetupError, with every problem found, when the settings cannot
 * be used. A missing secrets file is fine: values can come from the environment instead.
 */
export function loadWorkspace(root: string, env: NodeJS.ProcessEnv = process.env): Workspace {
  const paths = workspacePaths(root);
  if (!existsSync(paths.configFile)) {
    throw new SetupError(
      `There is no ${CONFIG_FILE} in ${paths.root}. Go to the workspace folder, name it with --workspace, or create one with "autoexplore init".`,
    );
  }
  const loaded = parseConfig(readYaml(readFileSync(paths.configFile, 'utf8'), paths.configFile));
  const secrets = readOptionalYaml(paths.secretsFile);
  const seed = readOptionalYaml(paths.seedFile);
  const problems = [...loaded.problems, ...secrets.problems, ...seed.problems];
  if (!loaded.config || hasErrors(problems)) throw new SetupError('The workspace settings have mistakes.', problems);

  const uploadSetting = (seed.data as Record<string, unknown>)['upload file'];
  const uploadFile = path.resolve(paths.root, typeof uploadSetting === 'string' && uploadSetting.trim() !== '' ? uploadSetting.trim() : DEFAULT_UPLOAD_FILE);
  return { paths, config: loaded.config, values: new Values(secrets.data, loaded.raw, env), uploadFile, problems };
}
