// Which engine module may import which.
// Source of truth for the rule: docs/ARCHITECTURE.md, section 2.
// Used by eslint.config.js (lint rule) and by test/boundaries.test.ts (test).

/** Every top-level folder under packages/engine/src. */
export const modules = ['core', 'runner', 'explorer', 'recorder', 'guide', 'report', 'visual', 'cli', 'server'];

/**
 * For each module, the modules it may import from.
 * "explorer/forms" means: only that sub-folder of the explorer.
 * The runner must work with the explorer deleted, so nothing the runner uses may import it.
 */
export const mayImport = {
  core: [],
  report: ['core'],
  visual: ['core'],
  runner: ['core', 'visual', 'report'],
  recorder: ['core'],
  explorer: ['core', 'runner'],
  guide: ['core', 'runner', 'explorer/forms'],
  server: ['core', 'runner', 'explorer', 'recorder', 'guide', 'report', 'visual'],
  cli: ['core', 'runner', 'explorer', 'recorder', 'guide', 'report', 'visual', 'server'],
};
