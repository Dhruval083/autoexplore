import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import { useState, type HTMLAttributes } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { DsSelect } from '../../components/ds/DsSelect';
import { DsTextField } from '../../components/ds/DsTextField';
import { PageHeader } from '../../components/ds/PageHeader';
import { FormActions, FormCard } from '../../components/form/FormCard';
import { useField } from '../../components/form/useField';
import { fieldRules, type FieldRule } from '../../data/fieldRules';
import { formatAmount } from '../../data/format';
import { countries, purposes } from '../../data/mockData';
import { accountOptions, optionLabel, translateOptions } from '../../data/options';
import { useStore, type ReviewLine } from '../../data/store';
import { DAILY_TRANSFER_LIMIT } from '../../data/validation';

/** The country for which the payee's city becomes a required field. */
const COUNTRY_NEEDING_CITY = 'CN';

const noRule: FieldRule = () => null;
const upperCase = (value: string) => value.toUpperCase();

/**
 * Overseas transfer: a long form with a three-level breadcrumb.
 * - "Bank country" is a stock Material UI Select, on purpose, next to the sample bank's own
 *   dropdowns, so both kinds exist in the app.
 * - "Payee city" is required only when the bank country is China (a rule that depends on
 *   another field).
 * - The SWIFT code states its format in the helper text.
 */
export default function TransferOverseasPage() {
  const { t } = useI18n();
  const { accounts, setPending } = useStore();
  const navigate = useNavigate();
  const [country, setCountry] = useState('');
  const payeeName = useField(fieldRules.required);
  const payeeAddress = useField(noRule);
  const cityRequired = country === COUNTRY_NEEDING_CITY;
  const payeeCity = useField(cityRequired ? fieldRules.required : noRule);
  const bankName = useField(fieldRules.required);
  const swift = useField(fieldRules.swift, '', upperCase);
  const accountNumber = useField(fieldRules.accountNumber);
  const [from, setFrom] = useState('');
  const amount = useField(fieldRules.amount);
  const [purpose, setPurpose] = useState('');

  const countryOptions = translateOptions(
    countries.filter((item) => item.value !== 'SG'),
    t,
  );
  const fromOptions = accountOptions(accounts);
  const purposeOptions = translateOptions(purposes, t);
  const valid =
    country !== '' && payeeName.valid && payeeCity.valid && bankName.valid && swift.valid && accountNumber.valid && from !== '' && amount.valid && purpose !== '';

  const next = () => {
    if (!valid) return;
    const lines: ReviewLine[] = [
      { label: 'overseas.country', value: optionLabel(countryOptions, country) },
      { label: 'payee.name', value: payeeName.value.trim() },
    ];
    if (payeeAddress.value.trim() !== '') lines.push({ label: 'overseas.address', value: payeeAddress.value.trim() });
    if (payeeCity.value.trim() !== '') lines.push({ label: 'overseas.city', value: payeeCity.value.trim() });
    lines.push(
      { label: 'overseas.bankName', value: bankName.value.trim() },
      { label: 'overseas.swift', value: swift.value.trim() },
      { label: 'field.accountNumber', value: accountNumber.value.trim() },
      { label: 'field.from', value: optionLabel(fromOptions, from) },
      { label: 'field.amount', value: formatAmount(amount.value) },
      { label: 'field.purpose', value: optionLabel(purposeOptions, purpose) },
    );
    setPending({ kind: 'overseas', lines });
    navigate('/reviewAndConfirm/overseas');
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: t('pay.title'), to: '/paymentTransfer' }, { label: t('pay.card.overseas') }, { label: t('overseas.crumb') }]}
        title={t('overseas.title')}
      />
      <FormCard onSubmit={next}>
        <FormControl fullWidth size="small">
          <InputLabel id="overseas-country-label">{t('overseas.country')}</InputLabel>
          <Select
            labelId="overseas-country-label"
            label={t('overseas.country')}
            value={country}
            onChange={(event) => setCountry(event.target.value)}
            SelectDisplayProps={{ 'data-testid': 'overseas-country' } as HTMLAttributes<HTMLDivElement>}
          >
            {countryOptions.map((option) => (
              <MenuItem key={option.value} value={option.value}>
                {option.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <DsTextField label={t('payee.name')} maxLength={40} required {...payeeName.bind} />
        <DsTextField label={t('overseas.address')} maxLength={80} {...payeeAddress.bind} />
        <DsTextField label={t('overseas.city')} maxLength={40} helperText={t('overseas.city.help')} name="payeeCity" required={cityRequired} {...payeeCity.bind} />
        <DsTextField label={t('overseas.bankName')} maxLength={60} required {...bankName.bind} />
        <DsTextField label={t('overseas.swift')} maxLength={11} helperText={t('overseas.swift.help')} testId="overseas-swift" required {...swift.bind} />
        <DsTextField label={t('field.accountNumber')} inputMode="numeric" helperText={t('field.accountNumber.help')} required {...accountNumber.bind} />
        <DsSelect label={t('field.from')} value={from} onChange={setFrom} options={fromOptions} placeholder={t('common.select')} testId="overseas-from" />
        <DsTextField
          label={t('field.amount')}
          inputMode="decimal"
          helperText={t('field.amount.help', { limit: formatAmount(DAILY_TRANSFER_LIMIT) })}
          required
          {...amount.bind}
        />
        <DsSelect label={t('field.purpose')} value={purpose} onChange={setPurpose} options={purposeOptions} placeholder={t('common.select')} />
        <FormActions backTo="/paymentTransfer" primaryLabel={t('common.next')} primaryDisabled={!valid} primaryTestId="overseas-next" />
      </FormCard>
    </>
  );
}
