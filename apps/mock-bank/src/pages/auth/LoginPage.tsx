import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import OutlinedInput from '@mui/material/OutlinedInput';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useI18n, type Language } from '../../app/i18n';
import { homePath } from '../../app/screens';
import { useSession } from '../../app/session';
import { pageBackground } from '../../theme';

/**
 * The login page copies what was seen on the real login page (SITE_NOTES section 1):
 * - the two inputs have no id, no name, no test id and no label, only a type, a maximum
 *   length and a translated placeholder;
 * - the only test id on the page is an empty one, on a layout box;
 * - the button's id sits on an inner span, and the button points to it with aria-describedby;
 * - the button is disabled until both fields are filled;
 * - links to other sites open in a new tab, and there are hidden iframes.
 * The language toggle sits here, before login (DECISIONS D-29).
 */
export default function LoginPage() {
  const { t, language, setLanguage } = useI18n();
  const { login } = useSession();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [failed, setFailed] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (login(username, password)) {
      navigate(homePath);
    } else {
      setFailed(true);
      setPassword('');
    }
  };

  return (
    <Box data-testid="" sx={{ minHeight: '100vh', bgcolor: pageBackground, display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
      <Paper variant="outlined" sx={{ p: 4, width: '100%', maxWidth: 420 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 3 }}>
          <Typography variant="h6" component="span" color="primary" sx={{ fontWeight: 700 }}>
            Demo Bank
          </Typography>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={language}
            onChange={(_, next: Language | null) => {
              if (next) setLanguage(next);
            }}
          >
            <ToggleButton value="en" data-testid="lang-en">
              English
            </ToggleButton>
            <ToggleButton value="zh" data-testid="lang-zh">
              中文
            </ToggleButton>
          </ToggleButtonGroup>
        </Stack>

        <Typography variant="h1" sx={{ mb: 0.5 }}>
          {t('login.title')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          {t('login.hint')}
        </Typography>

        {failed && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {t('login.failed')}
          </Alert>
        )}

        <form onSubmit={submit} noValidate>
          <Stack spacing={2}>
            <OutlinedInput
              fullWidth
              type="text"
              value={username}
              placeholder={t('login.username')}
              onChange={(event) => setUsername(event.target.value)}
              inputProps={{ maxLength: 24 }}
            />
            <OutlinedInput
              fullWidth
              type="password"
              value={password}
              placeholder={t('login.password')}
              onChange={(event) => setPassword(event.target.value)}
              inputProps={{ maxLength: 24 }}
            />
            <Button type="submit" variant="contained" size="large" disabled={username === '' || password === ''} aria-describedby="loginButton">
              <span id="loginButton">{t('login.submit')}</span>
            </Button>
          </Stack>
        </form>

        <Stack spacing={1} sx={{ mt: 3 }}>
          <Link href="https://forms.example.com/reset-access" target="_blank" rel="noreferrer" variant="body2">
            {t('login.forgot')}
          </Link>
          <Link href="https://www.example.com/open-account" target="_blank" rel="noreferrer" variant="body2">
            {t('login.open')}
          </Link>
        </Stack>
      </Paper>

      {/* Stand-ins for the hidden analytics and fraud-tool frames of the real page. They load nothing. */}
      <iframe title="analytics" src="about:blank" style={{ display: 'none' }} />
      <iframe title="device-check" src="about:blank" width={0} height={0} style={{ border: 0, position: 'absolute' }} />
    </Box>
  );
}
