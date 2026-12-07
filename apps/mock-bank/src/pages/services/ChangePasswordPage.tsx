import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import { useState } from 'react';
import { useI18n } from '../../app/i18n';
import { DEMO_USER } from '../../app/session';
import { DsTextField } from '../../components/ds/DsTextField';
import { VisibilityIcon } from '../../components/ds/icons';
import { PageHeader } from '../../components/ds/PageHeader';
import { FormActions, FormCard } from '../../components/form/FormCard';
import { useField } from '../../components/form/useField';
import { fieldRules, type FieldRule } from '../../data/fieldRules';

type Outcome = 'none' | 'saved' | 'wrongCurrent';

/**
 * Change password: three password fields, each with a show/hide button inside it.
 * Rules: the new password has a format, must differ from the current one, and must be typed
 * twice. Save is disabled until the three fields pass. A wrong current password is only found
 * on Save. The sample bank never really changes the password: the next login still uses the
 * demo password.
 */
export default function ChangePasswordPage() {
  const { t } = useI18n();
  const [visible, setVisible] = useState({ current: false, next: false, confirm: false });
  const [outcome, setOutcome] = useState<Outcome>('none');

  const current = useField(fieldRules.required);
  const nextRule: FieldRule = (value) => fieldRules.newPassword(value) ?? (value === current.value ? 'err.passwordSame' : null);
  const next = useField(nextRule);
  const confirmRule: FieldRule = (value) => fieldRules.required(value) ?? (value === next.value ? null : 'err.passwordMismatch');
  const confirm = useField(confirmRule);
  const valid = current.valid && next.valid && confirm.valid;

  const save = () => {
    if (!valid) return;
    if (current.value !== DEMO_USER.password) {
      setOutcome('wrongCurrent');
      return;
    }
    setOutcome('saved');
    current.reset();
    next.reset();
    confirm.reset();
  };

  const toggle = (field: keyof typeof visible) => (
    <InputAdornment position="end">
      <IconButton edge="end" size="small" tabIndex={-1} onClick={() => setVisible((state) => ({ ...state, [field]: !state[field] }))}>
        <VisibilityIcon fontSize="small" />
      </IconButton>
    </InputAdornment>
  );

  return (
    <>
      <PageHeader crumbs={[{ label: t('nav.services'), to: '/servicesHome' }, { label: t('services.changePassword') }]} title={t('services.changePassword')} />
      {outcome === 'saved' && (
        <Alert severity="success" sx={{ mb: 2, maxWidth: 640 }} data-testid="password-saved">
          {t('password.saved')}
        </Alert>
      )}
      {outcome === 'wrongCurrent' && (
        <Alert severity="error" sx={{ mb: 2, maxWidth: 640 }}>
          {t('err.passwordCurrent')}
        </Alert>
      )}
      <FormCard onSubmit={save}>
        <DsTextField label={t('password.current')} type={visible.current ? 'text' : 'password'} maxLength={24} testId="password-current" endAdornment={toggle('current')} required {...current.bind} />
        <DsTextField
          label={t('password.new')}
          type={visible.next ? 'text' : 'password'}
          maxLength={24}
          helperText={t('password.help')}
          name="newPassword"
          endAdornment={toggle('next')}
          required
          {...next.bind}
        />
        <DsTextField label={t('password.confirm')} type={visible.confirm ? 'text' : 'password'} maxLength={24} endAdornment={toggle('confirm')} required {...confirm.bind} />
        <FormActions backTo="/servicesHome" primaryLabel={t('common.save')} primaryDisabled={!valid} primaryTestId="password-save" />
      </FormCard>
    </>
  );
}
