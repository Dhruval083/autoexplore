import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate, useNavigationType } from 'react-router';
import { homePath, loginPath, logoutPath, termsPath } from './screens';

/** The test user of the sample bank. Documented in apps/mock-bank/README.md. */
export const DEMO_USER = { username: 'demo.user', password: 'Demo@1234', displayName: 'Alex Tan' };
/** A second test user, who must accept updated terms after every login, like another country's app (DECISIONS B-55). */
export const TERMS_USER = { username: 'terms.user', password: 'Demo@1234', displayName: 'Sam Lee' };

interface SessionValue {
  user: { displayName: string; termsAccepted: boolean } | null;
  /** Where the app goes after a login: the home page, or the terms page first. Null when the login is wrong. */
  login: (username: string, password: string) => string | null;
  acceptTerms: () => void;
  logout: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

/**
 * The session lives in memory only, on purpose. That reproduces the behaviour the owner
 * described for the real app (DECISIONS D-35, D-42): a reload or a typed address starts a new
 * document, the memory is gone, and the user is back on the login page.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionValue['user']>(null);

  const login = useCallback((username: string, password: string) => {
    const found = [DEMO_USER, TERMS_USER].find((known) => username.trim() === known.username && password === known.password);
    if (!found) return null;
    const mustAccept = found === TERMS_USER;
    setUser({ displayName: found.displayName, termsAccepted: !mustAccept });
    return mustAccept ? termsPath : homePath;
  }, []);

  const acceptTerms = useCallback(() => setUser((current) => (current ? { ...current, termsAccepted: true } : current)), []);

  const logout = useCallback(() => setUser(null), []);

  const value = useMemo(() => ({ user, login, acceptTerms, logout }), [user, login, acceptTerms, logout]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}

/**
 * Guards every route:
 * - no session and not on an /auth page: go to the login page;
 * - browser back or forward while logged in: go to the logged-out page, like the real app.
 *   The logged-out page ends the session when it appears. Ending it here first would show the
 *   login page for a moment, because the guard below would see a protected page with no user.
 * In-app "Go back" buttons therefore navigate forward to the earlier page and never use history.
 */
export function SessionGuard({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const onAuthPage = location.pathname.startsWith('/auth');

  useEffect(() => {
    if (navigationType === 'POP' && user) navigate(logoutPath, { replace: true });
    // Runs once per history entry: only a change of entry matters here.
  }, [location.key]);

  if (!user && !onAuthPage) return <Navigate to={loginPath} replace />;
  return <>{children}</>;
}
