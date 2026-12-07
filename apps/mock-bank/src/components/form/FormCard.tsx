import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import type { FormEvent, ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';

/** A form inside a card. The form never reaches a server: submitting only calls `onSubmit`. */
export function FormCard({ children, onSubmit }: { children: ReactNode; onSubmit: () => void }) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <Paper variant="outlined" component="form" noValidate onSubmit={submit} sx={{ p: 3, maxWidth: 640 }}>
      <Stack spacing={2.5}>{children}</Stack>
    </Paper>
  );
}

export interface FormActionsProps {
  /** Address the "Go back" button leads to. It navigates forward and never uses browser history. */
  backTo: string;
  primaryLabel: string;
  /** The main button stays disabled until the form is valid, like the real app. */
  primaryDisabled?: boolean;
  primaryTestId?: string;
}

/** "Go back" plus the form's main button. The main button submits the surrounding form. */
export function FormActions({ backTo, primaryLabel, primaryDisabled, primaryTestId }: FormActionsProps) {
  const navigate = useNavigate();
  const { t } = useI18n();
  return (
    <Stack direction="row" spacing={2} justifyContent="flex-end">
      <Button variant="outlined" onClick={() => navigate(backTo)}>
        {t('common.goBack')}
      </Button>
      <Button type="submit" variant="contained" disabled={primaryDisabled} data-testid={primaryTestId}>
        {primaryLabel}
      </Button>
    </Stack>
  );
}
