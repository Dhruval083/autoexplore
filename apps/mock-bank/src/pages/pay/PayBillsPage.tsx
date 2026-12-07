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
import { billers } from '../../data/mockData';
import { accountOptions, optionLabel, translateOptions } from '../../data/options';
import { useStore } from '../../data/store';
import { DAILY_TRANSFER_LIMIT } from '../../data/validation';

/** Pay a bill to one of a fixed list of billers. Not in the owner's photos. */
export default function PayBillsPage() {
  const { t } = useI18n();
  const { accounts, setPending } = useStore();
  const navigate = useNavigate();
  const [biller, setBiller] = useState('');
  const reference = useField(fieldRules.billReference);
  const [from, setFrom] = useState('');
  const amount = useField(fieldRules.amount);

  const billerOptions = translateOptions(billers, t);
  const fromOptions = accountOptions(accounts);
  const valid = biller !== '' && reference.valid && from !== '' && amount.valid;

  const next = () => {
    if (!valid) return;
    setPending({
      kind: 'bills',
      lines: [
        { label: 'bills.biller', value: optionLabel(billerOptions, biller) },
        { label: 'bills.reference', value: reference.value.trim() },
        { label: 'field.from', value: optionLabel(fromOptions, from) },
        { label: 'field.amount', value: formatAmount(amount.value) },
      ],
    });
    navigate('/reviewAndConfirm/bills');
  };

  return (
    <>
      <PageHeader crumbs={[{ label: t('pay.title'), to: '/paymentTransfer' }, { label: t('pay.tab.bills') }]} title={t('bills.title')} />
      <FormCard onSubmit={next}>
        <DsSelect label={t('bills.biller')} value={biller} onChange={setBiller} options={billerOptions} placeholder={t('common.select')} testId="bills-biller" />
        <DsTextField label={t('bills.reference')} inputMode="numeric" maxLength={12} helperText={t('bills.reference.help')} name="billReference" required {...reference.bind} />
        <DsSelect label={t('field.from')} value={from} onChange={setFrom} options={fromOptions} placeholder={t('common.select')} />
        <DsTextField
          label={t('field.amount')}
          testId="bills-amount"
          inputMode="decimal"
          helperText={t('field.amount.help', { limit: formatAmount(DAILY_TRANSFER_LIMIT) })}
          required
          {...amount.bind}
        />
        <FormActions backTo="/paymentTransfer" primaryLabel={t('common.next')} primaryDisabled={!valid} primaryTestId="bills-next" />
      </FormCard>
    </>
  );
}
