// Visual checks: local screenshots always, and Applitools when it is switched on
// (docs/ARCHITECTURE.md, section 12; DECISIONS B-46).
import type { Config } from '../core/index.js';
import { ApplitoolsScreenshots } from './applitools/provider.js';
import { LocalScreenshots } from './local.js';
import type { VisualProvider } from './provider.js';

export * from './applitools/index.js';
export * from './local.js';
export * from './provider.js';

/** The provider for a run: Applitools when it is switched on and the run does not say --no-visual. */
export function visualProviderFor(options: { config: Config; workspaceRoot: string; journeysRoot: string; noVisual: boolean; log: (line: string) => void }): VisualProvider {
  if (!options.config.applitools.enabled || options.noVisual) return new LocalScreenshots();
  return new ApplitoolsScreenshots({ config: options.config, workspaceRoot: options.workspaceRoot, journeysRoot: options.journeysRoot, log: options.log });
}
