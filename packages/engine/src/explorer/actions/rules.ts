// The do-not-click rules (docs/ARCHITECTURE.md, 7.3 and 7.13): the seed's list, plus links
// that open a new tab or lead to another site, which are never clicked whatever the seed says.
import { cleanRoute, normaliseTarget, type DoNotClick } from '../../core/index.js';
import type { FoundItem } from '../graph/fingerprint.js';

export type Verdict =
  | { click: true }
  | { click: false; why: string; list: 'skipped' | 'new tab' };

const plain = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

export function verdictFor(item: Pick<FoundItem, 'label' | 'targets' | 'link'>, rules: readonly DoNotClick[]): Verdict {
  if (item.link?.newTab) return { click: false, why: 'opens a new tab', list: 'new tab' };
  if (item.link?.external) return { click: false, why: 'leads to another site', list: 'skipped' };
  const label = plain(item.label);
  const written = new Set(item.targets.map((target) => normaliseTarget(target)));
  for (const rule of rules) {
    if (rule.kind === 'label' && label !== '' && plain(rule.label) === label) return { click: false, why: `on the do-not-click list (line ${rule.line})`, list: 'skipped' };
    if (rule.kind === 'route' && item.link?.path && cleanRoute(item.link.path) === rule.route) {
      return { click: false, why: `leads to ${rule.route}, on the do-not-click list (line ${rule.line})`, list: 'skipped' };
    }
    if (rule.kind === 'target' && written.has(normaliseTarget(rule.target.raw))) return { click: false, why: `on the do-not-click list (line ${rule.line})`, list: 'skipped' };
  }
  if (item.targets.length === 0) return { click: false, why: 'nothing finds it again: no target', list: 'skipped' };
  return { click: true };
}

/** True when a route is one the seed says never to reach: landing there counts as ending the session. */
export function forbiddenRoute(path: string, rules: readonly DoNotClick[]): boolean {
  const route = cleanRoute(path);
  return rules.some((rule) => rule.kind === 'route' && rule.route === route);
}
