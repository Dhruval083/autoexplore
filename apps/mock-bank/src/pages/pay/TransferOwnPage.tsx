import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { DsDatePicker } from '../../components/ds/DsDatePicker';
import { DsSelect } from '../../components/ds/DsSelect';
import { DsTextField } from '../../components/ds/DsTextField';
import { PageHeader } from '../../components/ds/PageHeader';
import { FormActions, FormCard } from '../../components/form/FormCard';
import { useField } from '../../components/form/useField';
import { fieldRules } from '../../data/fieldRules';
import { formatAmount, formatDate, isSameDay, startOfDay } from '../../data/format';
import { accountOptions, optionLabel } from '../../data/options';
import { useStore } from '../../data/store';
import { DAILY_TRANSFER_LIMIT } from '../../data/validation';

/** Transfer between the user's own accounts. No one-time password is asked for this flow. */
export default function TransferOwnPage() {
  const { t, language } = useI18n();
  const { accounts, setPending } = useStore();
  const navigate = useNavigate();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const amount = useField(fieldRules.amount);
  const [when, setWhen] = useState(() => startOfDay(new Date()));

  const options = accountOptions(accounts);
  const sameAccount = from !== '' && from === to;
  const valid = from !== '' && to !== '' && !sameAccount && amount.valid;

  const next = () => {
    if (!valid) return;
    const date = formatDate(when, language);
    setPending({
      kind: 'own',
      lines: [
        { label: 'field.from', value: optionLabel(options, from) },
        { label: 'field.to', value: optionLabel(options, to) },
        { label: 'field.amount', value: formatAmount(amount.value) },
        { label: 'field.when', value: isSameDay(when, new Date()) ? `${t('date.immediate')} - ${date}` : date },
      ],
    });
    navigate('/reviewAndConfirm/own');
  };

  return (
    <>
      <PageHeader crumbs={[{ label: t('pay.title'), to: '/paymentTransfer' }, { label: t('pay.card.own') }]} title={t('own.title')} />
      <FormCard onSubmit={next}>
        <DsSelect label={t('field.from')} value={from} onChange={setFrom} options={options} placeholder={t('common.select')} testId="own-from" />
        <DsSelect
          label={t('field.to')}
          value={to}
          onChange={setTo}
          options={options}
          placeholder={t('common.select')}
          name="toAccount"
          error={sameAccount ? t('err.sameAccount') : null}
        />
        <DsTextField
          label={t('field.amount')}
          testId="own-amount"
          inputMode="decimal"
          helperText={t('field.amount.help', { limit: formatAmount(DAILY_TRANSFER_LIMIT) })}
          required
          {...amount.bind}
        />
        <DsDatePicker label={t('field.when')} value={when} onChange={setWhen} />
        <FormActions backTo="/paymentTransfer" primaryLabel={t('common.next')} primaryDisabled={!valid} primaryTestId="own-next" />
      </FormCard>
    </>
  );
}
