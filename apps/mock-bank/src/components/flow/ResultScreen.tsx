import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Navigate, useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { homePath } from '../../app/screens';
import { formatDateTime } from '../../data/format';
import { useStore } from '../../data/store';
import { CheckCircleIcon } from '../ds/icons';
import { RequestLines } from './RequestLines';

export interface ResultScreenProps {
  kind: string;
  /** Heading, already translated: "Successful", "Submitted" or "Application received". */
  title: string;
  /** Where the second button leads: the start of the same flow. */
  againTo: string;
  againLabel: string;
}

/**
 * The end screen of a flow. The reference number and the time are new on every run, so they
 * are the values a visual check has to ignore.
 */
export function ResultScreen({ kind, title, againTo, againLabel }: ResultScreenProps) {
  const { t, language } = useI18n();
  const { completed } = useStore();
  const navigate = useNavigate();

  if (!completed || completed.kind !== kind) return <Navigate to={homePath} replace />;

  return (
    <Paper variant="outlined" sx={{ p: 4, maxWidth: 640 }}>
      <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: 2 }}>
        <CheckCircleIcon color="success" fontSize="large" />
        <Typography variant="h1">{title}</Typography>
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {t('result.reference')}
      </Typography>
      <Typography variant="h2" data-testid="transfer-reference" sx={{ mb: 0.5 }}>
        {completed.reference}
      </Typography>
      <Typography variant="body2" color="text.secondary" data-testid="transfer-time">
        {formatDateTime(completed.time, language)}
      </Typography>
      <Divider sx={{ my: 2.5 }} />
      <RequestLines lines={completed.lines} />
      <Stack direction="row" spacing={2} justifyContent="flex-end" sx={{ mt: 3 }}>
        <Button variant="outlined" onClick={() => navigate(againTo)}>
          {againLabel}
        </Button>
        <Button variant="contained" data-testid="result-home" onClick={() => navigate(homePath)}>
          {t('result.home')}
        </Button>
      </Stack>
    </Paper>
  );
}
