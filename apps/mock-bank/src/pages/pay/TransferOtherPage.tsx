import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { DsAutocomplete } from '../../components/ds/DsAutocomplete';
import { DsSelect } from '../../components/ds/DsSelect';
import { DsTextField } from '../../components/ds/DsTextField';
import { PageHeader } from '../../components/ds/PageHeader';
import { FormActions, FormCard } from '../../components/form/FormCard';
import { useField } from '../../components/form/useField';
import { fieldRules } from '../../data/fieldRules';
import { formatAmount } from '../../data/format';
import { banks, purposes } from '../../data/mockData';
import { accountOptions, optionLabel, translateOptions } from '../../data/options';
import { useStore, type ReviewLine } from '../../data/store';
import { DAILY_TRANSFER_LIMIT } from '../../data/validation';

/** The purpose that makes one more field appear. */
const PURPOSE_OTHER = 'OTH';

/** Transfer to an account at any bank. Choosing the purpose "Other" adds a required field. */
export default function TransferOtherPage() {
  const { t } = useI18n();
  const { accounts, setPending } = useStore();
  const navigate = useNavigate();
  const payeeName = useField(fieldRules.required);
  const [bank, setBank] = useState('');
  const accountNumber = useField(fieldRules.accountNumber);
  const [from, setFrom] = useState('');
  const amount = useField(fieldRules.amount);
  const [purpose, setPurpose] = useState('');
  const purposeDetail = useField(fieldRules.required);

  const fromOptions = accountOptions(accounts);
  const purposeOptions = translateOptions(purposes, t);
  const needsDetail = purpose === PURPOSE_OTHER;
  const valid =
    payeeName.valid && bank !== '' && accountNumber.valid && from !== '' && amount.valid && purpose !== '' && (!needsDetail || purposeDetail.valid);

  const next = () => {
    if (!valid) return;
    const lines: ReviewLine[] = [
      { label: 'payee.name', value: payeeName.value.trim() },
      { label: 'field.bank', value: bank },
      { label: 'field.accountNumber', value: accountNumber.value.trim() },
      { label: 'field.from', value: optionLabel(fromOptions, from) },
      { label: 'field.amount', value: formatAmount(amount.value) },
      { label: 'field.purpose', value: optionLabel(purposeOptions, purpose) },
    ];
    if (needsDetail) lines.push({ label: 'field.purposeDetail', value: purposeDetail.value.trim() });
    setPending({ kind: 'other', lines });
    navigate('/reviewAndConfirm/other');
  };

  return (
    <>
      <PageHeader crumbs={[{ label: t('pay.title'), to: '/paymentTransfer' }, { label: t('pay.card.other') }]} title={t('other.title')} />
      <FormCard onSubmit={next}>
        <DsTextField label={t('payee.name')} maxLength={40} required {...payeeName.bind} />
        <DsAutocomplete label={t('field.bank')} value={bank} onChange={setBank} options={banks} placeholder={t('field.bank.placeholder')} testId="other-bank" />
        <DsTextField label={t('field.accountNumber')} name="accountNumber" inputMode="numeric" helperText={t('field.accountNumber.help')} required {...accountNumber.bind} />
        <DsSelect label={t('field.from')} value={from} onChange={setFrom} options={fromOptions} placeholder={t('common.select')} />
        <DsTextField
          label={t('field.amount')}
          testId="other-amount"
          inputMode="decimal"
          helperText={t('field.amount.help', { limit: formatAmount(DAILY_TRANSFER_LIMIT) })}
          required
          {...amount.bind}
        />
        <DsSelect label={t('field.purpose')} value={purpose} onChange={setPurpose} options={purposeOptions} placeholder={t('common.select')} testId="other-purpose" />
        {needsDetail && <DsTextField label={t('field.purposeDetail')} maxLength={60} required {...purposeDetail.bind} />}
        <FormActions backTo="/paymentTransfer" primaryLabel={t('common.next')} primaryDisabled={!valid} />
      </FormCard>
    </>
  );
}
