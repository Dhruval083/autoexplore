// Which engine module may import which.
// Source of truth for the rule: docs/ARCHITECTURE.md, section 2.
// Used by eslint.config.js (lint rule) and by test/boundaries.test.ts (test).

/** Every top-level folder under packages/engine/src. */
export const modules = ['core', 'mocks', 'runner', 'explorer', 'recorder', 'guide', 'report', 'visual', 'cli', 'server'];

/**
 * For each module, the modules it may import from.
 * "explorer/forms" means: only that sub-folder of the explorer.
 * The runner must work with the explorer deleted, so nothing the runner uses may import it.
 */
export const mayImport = {
  core: [],
  report: ['core'],
  visual: ['core'],
  mocks: ['core'],
  runner: ['core', 'mocks', 'visual', 'report'],
  recorder: ['core'],
  explorer: ['core', 'mocks', 'runner'],
  guide: ['core', 'runner', 'explorer/forms'],
  server: ['core', 'mocks', 'runner', 'explorer', 'recorder', 'guide', 'report', 'visual'],
  cli: ['core', 'mocks', 'runner', 'explorer', 'recorder', 'guide', 'report', 'visual', 'server'],
};
