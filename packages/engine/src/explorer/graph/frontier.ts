// Picks the next action of the crawl (docs/ARCHITECTURE.md, 7.13, step 2). Plain logic.
import { SHELL_SCREEN, usableState, type Action, type CrawlState, type Screen } from './model.js';

export interface NextAction {
  screen: Screen;
  action: Action;
  /** The state to do it from. Equal to the current state when no travel is needed. */
  from: string;
}

const open = (action: Action): boolean => action.status === 'untried' || action.status === 'doing';

function byOrder(a: Action, b: Action): number {
  // An action that was being done when the crawl stopped comes first on --resume.
  if (a.status !== b.status) return a.status === 'doing' ? -1 : b.status === 'doing' ? 1 : 0;
  return a.order - b.order;
}

/** Forms first, then main buttons, then the rest in page order: Confirm before Go back (B-42). */
const forwardRank = (action: Action): number => (action.form ? 0 : action.primary ? 1 : 2);

function forwardFirst(a: Action, b: Action): number {
  if (a.status !== b.status && (a.status === 'doing' || b.status === 'doing')) return byOrder(a, b);
  return forwardRank(a) - forwardRank(b) || a.order - b.order;
}

/** The state that shows the action and is nearest to home. Never an error screen, nor a state that turned into one (B-49). */
export function nearestState(crawl: CrawlState, action: Action): string | null {
  let best: string | null = null;
  let bestDepth = Number.POSITIVE_INFINITY;
  let bestOrder = Number.POSITIVE_INFINITY;
  for (const id of action.seenIn) {
    const state = crawl.states[id];
    if (!state || !usableState(state)) continue;
    const depth = state.path.length;
    if (depth < bestDepth || (depth === bestDepth && state.order < bestOrder)) {
      best = id;
      bestDepth = depth;
      bestOrder = state.order;
    }
  }
  return best;
}

/**
 * The next action: one the current state shows (its own screen first, forms and main buttons
 * before the rest, the top menu last), otherwise the one whose nearest state is closest to
 * home. Null when nothing is left.
 */
export function pickNext(crawl: CrawlState, current: string | null): NextAction | null {
  const shell = crawl.screens[SHELL_SCREEN];
  if (current !== null) {
    const state = crawl.states[current];
    const screen = state ? crawl.screens[state.screen] : undefined;
    // Nothing is done from an error screen (B-49): the next action is picked as from anywhere else.
    if (state && screen && usableState(state)) {
      // Forward first: a review screen is confirmed before its way back is tried, so the
      // journey that commits is found while the way there is still fresh.
      const here = Object.values(screen.actions).filter((action) => open(action) && action.seenIn.includes(current)).sort(forwardFirst)[0];
      if (here) return { screen, action: here, from: current };
      const menu = shell ? Object.values(shell.actions).filter((action) => open(action) && action.seenIn.includes(current)).sort(byOrder)[0] : undefined;
      if (shell && menu) return { screen: shell, action: menu, from: current };
    }
  }

  // On --resume, the action that was being done when the crawl stopped is done again first.
  const doing = (action: Action): boolean => action.status === 'doing';
  const resumed = Object.values(crawl.screens).some((screen) => Object.values(screen.actions).some(doing));

  let best: NextAction | null = null;
  let bestDepth = Number.POSITIVE_INFINITY;
  for (const screen of Object.values(crawl.screens)) {
    for (const action of Object.values(screen.actions)) {
      if (!open(action) || (resumed && !doing(action))) continue;
      // The top menu is the same from everywhere: from home it is one click.
      const from = screen.id === SHELL_SCREEN && crawl.home !== null && action.seenIn.includes(crawl.home) ? crawl.home : nearestState(crawl, action);
      if (from === null) continue;
      const depth = crawl.states[from]!.path.length;
      if (depth < bestDepth || (depth === bestDepth && best !== null && byOrder(action, best.action) < 0)) {
        best = { screen, action, from };
        bestDepth = depth;
      }
    }
  }
  return best;
}

/** How many actions are still to be tried. */
export function openActions(crawl: CrawlState): number {
  let count = 0;
  for (const screen of Object.values(crawl.screens)) for (const action of Object.values(screen.actions)) if (open(action)) count += 1;
  return count;
}
