import { Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { AppShell } from '../components/shell/AppShell';
import { WhitePage } from '../pages/misc/WhitePage';
import { pageComponents } from './pages';
import { homePath, loginPath, screens, type ScreenDef } from './screens';
import { SessionGuard } from './session';

function pageElement(screen: ScreenDef) {
  const Page = pageComponents[screen.id];
  if (!Page) throw new Error(`No page component for screen "${screen.id}"`);
  return <Page />;
}

const pages = screens.filter((screen) => screen.kind === 'page');
const authPages = pages.filter((screen) => screen.area === 'auth');
const shellPages = pages.filter((screen) => screen.area !== 'auth');
const whitePages = screens.filter((screen) => screen.kind === 'white');

/**
 * One route per screen of app/screens.ts. Routes are flat, like the real app.
 * - Login and logout have no shell.
 * - White pages have no shell either, so the whole window is white.
 * - Every other page sits inside the shell and is loaded lazily. The shell holds the
 *   Suspense boundary, because it decides which loader an area shows (or none).
 */
export function AppRoutes() {
  return (
    <SessionGuard>
      <Routes>
        <Route path="/" element={<Navigate to={loginPath} replace />} />
        {authPages.map((screen) => (
          <Route key={screen.id} path={screen.path} element={<Suspense fallback={null}>{pageElement(screen)}</Suspense>} />
        ))}
        {whitePages.map((screen) => (
          <Route key={screen.id} path={screen.path} element={<WhitePage mode={screen.white ?? 'empty'} />} />
        ))}
        <Route element={<AppShell />}>
          {shellPages.map((screen) => (
            <Route key={screen.id} path={screen.path} element={pageElement(screen)} />
          ))}
        </Route>
        <Route path="*" element={<Navigate to={homePath} replace />} />
      </Routes>
    </SessionGuard>
  );
}
