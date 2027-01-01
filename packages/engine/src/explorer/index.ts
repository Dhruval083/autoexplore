/**
 * explorer module.
 *
 * Crawls the app by clicking (Phase 4), fills forms by the data rules, writes the journeys it
 * found, and asks a person about a form the rules cannot pass (Phase 5). May import core and
 * runner. How it works: docs/ARCHITECTURE.md, sections 7, 7.13 and 7.14.
 */
export * from './actions/inpage.js';
export * from './actions/rules.js';
export * from './coverage.js';
export * from './crawl.js';
export * from './graph/fingerprint.js';
export * from './graph/frontier.js';
export * from './graph/model.js';
export * from './graph/offers.js';
export * from './graph/store.js';
export * from './graph/update.js';
export * from './journeys/index.js';
export * from './mocks/index.js';
export * from './forms/stuck.js';
