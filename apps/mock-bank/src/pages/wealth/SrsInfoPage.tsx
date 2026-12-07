import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { PageHeader } from '../../components/ds/PageHeader';
import type { StringKey } from '../../i18n/strings';

const points: StringKey[] = ['srs.info.point1', 'srs.info.point2', 'srs.info.point3'];

/** Information page before the SRS form: text, an external link, Go back and Next. */
export default function SrsInfoPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader crumbs={[{ label: t('nav.wealth'), to: '/wealthHome' }, { label: t('wealth.srs') }]} title={t('srs.title')} />
      <Paper variant="outlined" sx={{ p: 3, maxWidth: 640 }}>
        <Typography variant="body1" sx={{ mb: 1 }}>
          {t('srs.info.intro')}
        </Typography>
        <ul>
          {points.map((point) => (
            <Typography key={point} component="li" variant="body2" sx={{ mb: 0.5 }}>
              {t(point)}
            </Typography>
          ))}
        </ul>
        <Typography variant="body2" sx={{ mb: 2 }}>
          {t('srs.info.more')}{' '}
          <Link href="https://www.example.com/srs" target="_blank" rel="noreferrer">
            {t('srs.info.link')}
          </Link>
        </Typography>
        <Alert severity="info" sx={{ mb: 3 }}>
          {t('srs.info.note')}
        </Alert>
        <Stack direction="row" spacing={2} justifyContent="flex-end">
          <Button variant="outlined" onClick={() => navigate('/wealthHome')}>
            {t('common.goBack')}
          </Button>
          <Button variant="contained" data-testid="srs-info-next" onClick={() => navigate('/contributeToSRS/precapture')}>
            {t('common.next')}
          </Button>
        </Stack>
      </Paper>
    </>
  );
}
