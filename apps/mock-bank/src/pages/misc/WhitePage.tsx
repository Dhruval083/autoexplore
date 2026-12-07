/**
 * A page for which the sample bank has "no mock data", like many pages of the real app on
 * localhost. It is rendered outside the shell, so the whole window is white.
 * - "empty": renders nothing.
 * - "error": fails while rendering, like a micro-frontend that did not load. React then
 *   removes the whole app from the page and logs the error to the console.
 * Either way the only way out is a new login, because a reload ends the session.
 */
export function WhitePage({ mode }: { mode: 'empty' | 'error' }) {
  if (mode === 'error') {
    throw new Error('Demo Bank: this area failed to load. This is deliberate, see GROUND_TRUTH.md.');
  }
  return null;
}
