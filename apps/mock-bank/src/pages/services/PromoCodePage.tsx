import Alert from '@mui/material/Alert';
import { useState } from 'react';
import { useI18n } from '../../app/i18n';
import { DsTextField } from '../../components/ds/DsTextField';
import { PageHeader } from '../../components/ds/PageHeader';
import { FormActions, FormCard } from '../../components/form/FormCard';
import { useField } from '../../components/form/useField';
import { fieldRules } from '../../data/fieldRules';

/** The only code the page takes. Nothing on the page hints at it. */
export const PROMO_CODE = 'DEMO-2026';

type Outcome = 'none' | 'applied' | 'refused';

/**
 * Redeem a promo code: one field that takes only one code, and says nothing about which. No
 * rule and no ladder can guess it, so it stands for a form that needs a person: the explorer
 * parks it in the stuck queue, or asks for it (docs/ARCHITECTURE.md, 7.10 and 7.14).
 */
export default function PromoCodePage() {
  const { t } = useI18n();
  const [outcome, setOutcome] = useState<Outcome>('none');
  const code = useField(fieldRules.required);

  const apply = () => {
    if (!code.valid) return;
    if (code.value.trim() !== PROMO_CODE) {
      setOutcome('refused');
      return;
    }
    setOutcome('applied');
    code.reset();
  };

  return (
    <>
      <PageHeader crumbs={[{ label: t('nav.services'), to: '/servicesHome' }, { label: t('services.promo') }]} title={t('services.promo')} />
      {outcome === 'applied' && (
        <Alert severity="success" sx={{ mb: 2, maxWidth: 640 }} data-testid="promo-applied">
          {t('promo.applied')}
        </Alert>
      )}
      {outcome === 'refused' && (
        <Alert severity="error" sx={{ mb: 2, maxWidth: 640 }}>
          {t('err.promo')}
        </Alert>
      )}
      <FormCard onSubmit={apply}>
        <DsTextField label={t('promo.code')} maxLength={20} testId="promo-code" required {...code.bind} />
        <FormActions backTo="/servicesHome" primaryLabel={t('promo.apply')} primaryDisabled={!code.valid} primaryTestId="promo-apply" />
      </FormCard>
    </>
  );
}
