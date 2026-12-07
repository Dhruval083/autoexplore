import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { useStore } from '../../data/store';
import { OtpDialog } from '../ds/OtpDialog';
import { PageHeader, type Crumb } from '../ds/PageHeader';
import { RequestLines } from './RequestLines';

export interface ReviewScreenProps {
  /** Which request this screen reviews. It must match the request the form handed over. */
  kind: string;
  crumbs: Crumb[];
  /** The form this review belongs to. "Go back" leads there. */
  backTo: string;
  /** The result screen shown after Confirm. */
  resultTo: string;
  /** True when Confirm first asks for a one-time password. */
  needsOtp: boolean;
}

/**
 * "Review and confirm": shows what the form collected, with Go back and Confirm.
 * The same heading is used by every flow, on different addresses, like the real app.
 */
export function ReviewScreen({ kind, crumbs, backTo, resultTo, needsOtp }: ReviewScreenProps) {
  const { t } = useI18n();
  const { pending, complete } = useStore();
  const navigate = useNavigate();
  const [otpOpen, setOtpOpen] = useState(false);
  // Set while moving on to the result screen, so the redirect below does not fire in between.
  const [leaving, setLeaving] = useState(false);

  if (leaving) return null;
  if (!pending || pending.kind !== kind) return <Navigate to={backTo} replace />;

  const finish = () => {
    setLeaving(true);
    complete();
    navigate(resultTo);
  };

  return (
    <>
      <PageHeader crumbs={crumbs} title={t('review.title')} />
      <Alert severity="warning" sx={{ mb: 2, maxWidth: 640 }}>
        {t('review.warning')}
      </Alert>
      <Paper variant="outlined" sx={{ p: 3, maxWidth: 640 }}>
        <RequestLines lines={pending.lines} />
        <Stack direction="row" spacing={2} justifyContent="flex-end" sx={{ mt: 3 }}>
          <Button variant="outlined" onClick={() => navigate(backTo)}>
            {t('common.goBack')}
          </Button>
          <Button variant="contained" data-testid="review-confirm" onClick={() => (needsOtp ? setOtpOpen(true) : finish())}>
            {t('common.confirm')}
          </Button>
        </Stack>
      </Paper>
      <OtpDialog open={otpOpen} onClose={() => setOtpOpen(false)} onSubmit={finish} />
    </>
  );
}
