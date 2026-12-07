import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { DsSelect } from '../../components/ds/DsSelect';
import { DsTextField } from '../../components/ds/DsTextField';
import { PageHeader } from '../../components/ds/PageHeader';
import { FormActions, FormCard } from '../../components/form/FormCard';
import { useField } from '../../components/form/useField';
import { fieldRules } from '../../data/fieldRules';
import { formatAmount } from '../../data/format';
import { accountLabel, accountOptions, optionLabel } from '../../data/options';
import { useStore } from '../../data/store';
import { SRS_YEARLY_CAP } from '../../data/validation';

/** The SRS form. Its heading is the same as the information page before it, like the real app. */
export default function SrsFormPage() {
  const { t } = useI18n();
  const { accounts, setPending } = useStore();
  const navigate = useNavigate();
  const [from, setFrom] = useState('');
  const amount = useField(fieldRules.srsAmount);

  const fromOptions = accountOptions(accounts);
  const srsAccount = accounts.find((account) => account.type === 'investment');
  const srsLabel = srsAccount ? accountLabel(srsAccount) : '';
  const valid = from !== '' && amount.valid;

  const next = () => {
    if (!valid) return;
    setPending({
      kind: 'srs',
      lines: [
        { label: 'field.from', value: optionLabel(fromOptions, from) },
        { label: 'field.to', value: srsLabel },
        { label: 'field.amount', value: formatAmount(amount.value) },
      ],
    });
    navigate('/investmentsReviewConfirm');
  };

  return (
    <>
      <PageHeader crumbs={[{ label: t('nav.wealth'), to: '/wealthHome' }, { label: t('wealth.srs') }]} title={t('srs.title')} />
      <FormCard onSubmit={next}>
        <DsSelect label={t('field.from')} value={from} onChange={setFrom} options={fromOptions} placeholder={t('common.select')} testId="srs-from" />
        <Box>
          <Typography variant="body2" component="span" sx={{ display: 'block', mb: 0.5, fontWeight: 500 }}>
            {t('field.to')}
          </Typography>
          <Typography variant="body1">{srsLabel}</Typography>
        </Box>
        <DsTextField
          label={t('field.amount')}
          name="contributionAmount"
          inputMode="decimal"
          helperText={t('srs.amount.help', { limit: formatAmount(SRS_YEARLY_CAP) })}
          required
          {...amount.bind}
        />
        <FormActions backTo="/contributeToSRS" primaryLabel={t('common.next')} primaryDisabled={!valid} primaryTestId="srs-next" />
      </FormCard>
    </>
  );
}
