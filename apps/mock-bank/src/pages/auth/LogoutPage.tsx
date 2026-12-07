import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useEffect } from 'react';
import { useI18n } from '../../app/i18n';
import { loginPath } from '../../app/screens';
import { useSession } from '../../app/session';
import { pageBackground } from '../../theme';

/**
 * Shown after Log out, and after the browser's back button was used while logged in.
 * The session ends when this page appears. "Log in again" loads the app anew, so the next
 * login starts with fresh data and pays the first-visit delay of every area again.
 */
export default function LogoutPage() {
  const { t } = useI18n();
  const { logout } = useSession();

  useEffect(() => {
    logout();
  }, [logout]);

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: pageBackground, display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
      <Paper variant="outlined" sx={{ p: 4, width: '100%', maxWidth: 420, textAlign: 'center' }}>
        <Typography variant="h1" sx={{ mb: 1 }}>
          {t('logout.title')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          {t('logout.text')}
        </Typography>
        <Button variant="contained" data-testid="logout-login-again" onClick={() => window.location.assign(loginPath)}>
          {t('logout.again')}
        </Button>
      </Paper>
    </Box>
  );
}
