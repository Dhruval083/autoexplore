import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type UIEvent } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { homePath } from '../../app/screens';
import { useSession } from '../../app/session';
import { pageBackground } from '../../theme';

/** How many clauses the terms hold: enough that the box always has to be scrolled. */
const CLAUSES = 30;

/**
 * Updated terms and conditions, shown after every login to terms.user (DECISIONS B-55). It
 * copies a page of another country's app: no top menu; the terms sit in a box with its own
 * scroll bar and no test id; Accept, below the box, stays off until the box has been
 * scrolled to its end. Accept then leads to the home page.
 */
export default function TermsPage() {
  const { t } = useI18n();
  const { acceptTerms } = useSession();
  const navigate = useNavigate();
  const [read, setRead] = useState(false);

  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const box = event.currentTarget;
    if (box.scrollHeight - box.scrollTop - box.clientHeight <= 2) setRead(true);
  };

  const accept = () => {
    acceptTerms();
    navigate(homePath);
  };

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: pageBackground, p: { xs: 2, md: 4 } }}>
      <Typography variant="h6" component="span" color="primary" sx={{ fontWeight: 700 }}>
        Demo Bank
      </Typography>
      <Typography variant="h1" sx={{ mt: 3, mb: 3 }}>
        {t('terms.title')}
      </Typography>

      <Paper variant="outlined" onScroll={onScroll} sx={{ p: 3, maxHeight: 320, overflowY: 'auto' }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
          {t('terms.summaryTitle')}
        </Typography>
        <Typography variant="body2" component="ul" sx={{ mt: 0, mb: 1 }}>
          <li>{t('terms.summary')}</li>
        </Typography>
        <Typography variant="body2" sx={{ mb: 2 }}>
          {t('terms.agree')}
        </Typography>
        <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
          {t('terms.general')}
        </Typography>
        {Array.from({ length: CLAUSES }, (_, index) => (
          <Typography key={index} variant="body2" sx={{ mb: 1.5 }}>
            {t('terms.clause', { number: String(index + 1) })}
          </Typography>
        ))}
      </Paper>

      <Stack direction="row" alignItems="center" justifyContent="flex-end" spacing={2} sx={{ mt: 3 }}>
        {!read && (
          <Typography variant="body2" color="text.secondary">
            {t('terms.scrollHint')}
          </Typography>
        )}
        <Button variant="contained" size="large" data-testid="terms-accept" disabled={!read} onClick={accept}>
          {t('terms.accept')}
        </Button>
      </Stack>
    </Box>
  );
}
