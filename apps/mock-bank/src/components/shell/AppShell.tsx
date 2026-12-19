import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import { Suspense } from 'react';
import { Link as RouterLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { areaLoader } from '../../app/lazyPage';
import { logoutPath, screens, type Area } from '../../app/screens';
import type { StringKey } from '../../i18n/strings';
import { pageBackground } from '../../theme';
import { PersonIcon } from '../ds/icons';
import { PageLoader } from '../ds/PageLoader';

interface NavItem {
  area: Area;
  to: string;
  label: StringKey;
  /** Only some menu items carry a test id, like the real app. */
  testId?: string;
}

const navItems: NavItem[] = [
  { area: 'accounts', to: '/accountsDashboard', label: 'nav.accounts', testId: 'nav-accounts' },
  { area: 'pay', to: '/paymentTransfer', label: 'nav.pay', testId: 'nav-pay' },
  { area: 'wealth', to: '/wealthHome', label: 'nav.wealth' },
  { area: 'services', to: '/servicesHome', label: 'nav.services' },
];

const footerLinks: StringKey[] = ['footer.terms', 'footer.privacy', 'footer.security'];

function areaOf(pathname: string): Area | undefined {
  return screens.find((screen) => screen.kind !== 'dialog' && screen.path === pathname)?.area;
}

/** True when the page draws its own `<main>` (DECISIONS B-63). */
function hasOwnMain(pathname: string): boolean {
  return screens.some((screen) => screen.kind === 'page' && screen.path === pathname && screen.ownMain === true);
}

/**
 * The frame around every page after login: top menu, page area, footer.
 * White pages are rendered outside this shell, so they are completely white.
 */
export function AppShell() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const currentArea = areaOf(pathname);
  const loadingArea = currentArea ?? 'accounts';
  // Pages are loaded lazily. An area with a loader gets a new boundary for every page, so its
  // loader shows at once. Areas without a loader share one boundary: React then keeps the
  // previous page on screen until the new one is ready, although the address has changed.
  const boundaryKey = areaLoader[loadingArea] === 'none' ? 'no-loader' : pathname;

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <AppBar position="static" color="primary" elevation={0} component="header">
        <Toolbar component="nav" sx={{ gap: 1 }}>
          <Typography variant="h6" component="span" sx={{ fontWeight: 700, mr: 3 }}>
            Demo Bank
          </Typography>
          {navItems.map((item) => (
            <Button
              key={item.to}
              component={RouterLink}
              to={item.to}
              color="inherit"
              data-testid={item.testId}
              aria-current={currentArea === item.area ? 'page' : undefined}
              sx={{ borderBottom: 2, borderRadius: 0, borderColor: currentArea === item.area ? 'common.white' : 'transparent' }}
            >
              {t(item.label)}
            </Button>
          ))}
          <Box sx={{ flexGrow: 1 }} />
          <IconButton component={RouterLink} to="/yourDetails" color="inherit" data-testid="nav-profile">
            <PersonIcon />
          </IconButton>
          <Button color="inherit" variant="outlined" data-testid="nav-logout" onClick={() => navigate(logoutPath)} sx={{ borderColor: 'rgba(255,255,255,0.6)' }}>
            {t('nav.logout')}
          </Button>
        </Toolbar>
      </AppBar>

      {/* A page with its own <main> gets a plain box here, so the page has only one <main>. */}
      <Box component={hasOwnMain(pathname) ? 'div' : 'main'} sx={{ flex: 1, bgcolor: pageBackground }}>
        <Container maxWidth="lg" sx={{ py: 4 }}>
          <Suspense key={boundaryKey} fallback={<PageLoader area={loadingArea} />}>
            <Outlet />
          </Suspense>
        </Container>
      </Box>

      <Box component="footer" sx={{ borderTop: 1, borderColor: 'divider', py: 2 }}>
        <Container maxWidth="lg">
          <Stack direction="row" spacing={3} alignItems="center" flexWrap="wrap" useFlexGap>
            {footerLinks.map((key) => (
              // Like the real app: an empty href, a new tab and a click handler. Nothing opens here.
              <Link key={key} href="" target="_blank" rel="noreferrer" variant="body2" underline="hover" onClick={(event) => event.preventDefault()}>
                {t(key)}
              </Link>
            ))}
            <Typography variant="body2" color="text.secondary" sx={{ ml: 'auto' }}>
              {t('footer.note')}
            </Typography>
          </Stack>
        </Container>
      </Box>
    </Box>
  );
}
