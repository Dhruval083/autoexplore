import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { DsAutocomplete } from '../../components/ds/DsAutocomplete';
import { DsTextField } from '../../components/ds/DsTextField';
import { PageHeader } from '../../components/ds/PageHeader';
import { FormActions, FormCard } from '../../components/form/FormCard';
import { useField } from '../../components/form/useField';
import { fieldRules } from '../../data/fieldRules';
import { banks } from '../../data/mockData';
import { useStore } from '../../data/store';

/** Save a new payee. It appears in the saved payees table until the next login. */
export default function PayeeAddPage() {
  const { t } = useI18n();
  const { addPayee } = useStore();
  const navigate = useNavigate();
  const name = useField(fieldRules.required);
  const [bank, setBank] = useState('');
  const accountNumber = useField(fieldRules.accountNumber);
  const valid = name.valid && bank !== '' && accountNumber.valid;

  const save = () => {
    if (!valid) return;
    addPayee({ name: name.value.trim(), bank, account: accountNumber.value.trim() });
    navigate('/paymentTransfer', { state: { saved: true } });
  };

  return (
    <>
      <PageHeader crumbs={[{ label: t('pay.title'), to: '/paymentTransfer' }, { label: t('payee.add') }]} title={t('payee.add')} />
      <FormCard onSubmit={save}>
        <DsTextField label={t('payee.name')} maxLength={40} testId="payee-name" required {...name.bind} />
        <DsAutocomplete label={t('field.bank')} value={bank} onChange={setBank} options={banks} placeholder={t('field.bank.placeholder')} />
        <DsTextField label={t('field.accountNumber')} name="accountNumber" inputMode="numeric" helperText={t('field.accountNumber.help')} required {...accountNumber.bind} />
        <FormActions backTo="/paymentTransfer" primaryLabel={t('common.save')} primaryDisabled={!valid} primaryTestId="payee-save" />
      </FormCard>
    </>
  );
}
