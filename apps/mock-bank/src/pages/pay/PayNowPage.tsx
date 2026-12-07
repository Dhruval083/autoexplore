import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { DsSelect } from '../../components/ds/DsSelect';
import { DsTextField } from '../../components/ds/DsTextField';
import { TileIcon } from '../../components/ds/icons';
import { PageHeader } from '../../components/ds/PageHeader';
import { FormActions, FormCard } from '../../components/form/FormCard';
import { useField } from '../../components/form/useField';
import { fieldRules } from '../../data/fieldRules';
import { formatAmount } from '../../data/format';
import { accountOptions, optionLabel } from '../../data/options';
import { useStore, type ReviewLine } from '../../data/store';
import { DAILY_TRANSFER_LIMIT } from '../../data/validation';
import type { StringKey } from '../../i18n/strings';

type Proxy = 'mobile' | 'nric' | 'uen' | 'vpa';

interface ProxyDef {
  id: Proxy;
  tab: StringKey;
  label: StringKey;
  placeholder: string;
  name?: string;
  testId?: string;
}

/** One tab per way of naming the receiver. Each tab shows a different first field. */
const proxies: ProxyDef[] = [
  { id: 'mobile', tab: 'paynow.tab.mobile', label: 'paynow.mobile', placeholder: '+6581234567', name: 'mobileNumber' },
  { id: 'nric', tab: 'paynow.tab.nric', label: 'paynow.nric', placeholder: 'S1234567A', testId: 'paynow-nric' },
  { id: 'uen', tab: 'paynow.tab.uen', label: 'paynow.uen', placeholder: '201912345K' },
  { id: 'vpa', tab: 'paynow.tab.vpa', label: 'paynow.vpa', placeholder: 'name@bank', testId: 'paynow-vpa' },
];

const noRule = () => null;

export default function PayNowPage() {
  const { t } = useI18n();
  const { accounts, setPending } = useStore();
  const navigate = useNavigate();
  const [proxy, setProxy] = useState<Proxy>('mobile');
  const receivers = {
    mobile: useField(fieldRules.mobile),
    nric: useField(fieldRules.nric),
    uen: useField(fieldRules.uen),
    vpa: useField(fieldRules.vpa),
  };
  const [from, setFrom] = useState('');
  const amount = useField(fieldRules.amount);
  const billReference = useField(noRule);
  const comments = useField(noRule);

  const active = proxies.find((item) => item.id === proxy) ?? proxies[0]!;
  const receiver = receivers[proxy];
  const fromOptions = accountOptions(accounts);
  const valid = receiver.valid && from !== '' && amount.valid;

  const next = () => {
    if (!valid) return;
    const lines: ReviewLine[] = [
      { label: active.label, value: receiver.value.trim() },
      { label: 'field.from', value: optionLabel(fromOptions, from) },
      { label: 'field.amount', value: formatAmount(amount.value) },
    ];
    if (proxy === 'uen' && billReference.value.trim() !== '') lines.push({ label: 'paynow.reference', value: billReference.value.trim() });
    if (comments.value.trim() !== '') lines.push({ label: 'field.comments', value: comments.value.trim() });
    setPending({ kind: 'paynow', lines });
    navigate('/reviewAndConfirm/paynow');
  };

  return (
    <>
      <PageHeader crumbs={[{ label: t('pay.title'), to: '/paymentTransfer' }, { label: t('pay.card.paynow') }]} title={t('paynow.title')} />
      <Tabs value={proxy} onChange={(_, value: Proxy) => setProxy(value)} sx={{ mb: 2 }}>
        {proxies.map((item) => (
          <Tab key={item.id} value={item.id} label={t(item.tab)} icon={<TileIcon fontSize="small" />} iconPosition="start" data-testid={`paynow-tab-${item.id}`} />
        ))}
      </Tabs>
      <FormCard onSubmit={next}>
        <DsTextField key={active.id} label={t(active.label)} placeholder={active.placeholder} name={active.name} testId={active.testId} required {...receiver.bind} />
        {proxy === 'uen' && <DsTextField label={t('paynow.reference')} maxLength={20} {...billReference.bind} />}
        <DsSelect label={t('field.from')} value={from} onChange={setFrom} options={fromOptions} placeholder={t('common.select')} testId="paynow-from-account" />
        <DsTextField
          label={t('field.amount')}
          testId="paynow-amount"
          inputMode="decimal"
          helperText={t('field.amount.help', { limit: formatAmount(DAILY_TRANSFER_LIMIT) })}
          required
          {...amount.bind}
        />
        <DsTextField label={t('field.comments')} maxLength={50} {...comments.bind} />
        <FormActions backTo="/paymentTransfer" primaryLabel={t('common.next')} primaryDisabled={!valid} primaryTestId="paynow-next" />
      </FormCard>
    </>
  );
}
