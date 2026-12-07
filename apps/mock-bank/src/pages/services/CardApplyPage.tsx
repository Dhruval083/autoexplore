import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Paper from '@mui/material/Paper';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import Stepper from '@mui/material/Stepper';
import Typography from '@mui/material/Typography';
import { useState, type InputHTMLAttributes } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { DsSelect } from '../../components/ds/DsSelect';
import { DsTextField } from '../../components/ds/DsTextField';
import { PageHeader } from '../../components/ds/PageHeader';
import { RequestLines } from '../../components/flow/RequestLines';
import { useField } from '../../components/form/useField';
import { formatAmount } from '../../data/format';
import { cardTypes, employmentTypes } from '../../data/mockData';
import { optionLabel, translateOptions } from '../../data/options';
import { useStore, type ReviewLine } from '../../data/store';
import { CARD_MINIMUM_INCOME, incomeError } from '../../data/validation';
import type { StringKey } from '../../i18n/strings';

const stepLabels: StringKey[] = ['card.step.choose', 'card.step.details', 'card.step.review'];

/**
 * Apply for a card: three steps on one address, so the address does not tell which step is
 * showing. The last step has a checkbox to accept the terms; Submit is disabled until it is
 * ticked. The lowest accepted income depends on the card chosen in step 1.
 * Back inside the steps is an in-page button and never uses browser history.
 */
export default function CardApplyPage() {
  const { t } = useI18n();
  const { completeWith } = useStore();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [card, setCard] = useState('');
  const [employment, setEmployment] = useState('');
  const income = useField((value) => incomeError(value, card));
  const [accepted, setAccepted] = useState(false);

  const cardOptions = translateOptions(cardTypes, t);
  const employmentOptions = translateOptions(employmentTypes, t);

  const lines: ReviewLine[] = [
    { label: 'card.field.type', value: optionLabel(cardOptions, card) },
    { label: 'card.field.employment', value: optionLabel(employmentOptions, employment) },
    { label: 'card.field.income', value: income.valid ? formatAmount(income.value) : '' },
  ];

  const submit = () => {
    completeWith({ kind: 'card', lines });
    navigate('/cardApplyResult');
  };

  return (
    <>
      <PageHeader crumbs={[{ label: t('nav.services'), to: '/servicesHome' }, { label: t('services.cardApply') }]} title={t('services.cardApply')} />
      <Paper variant="outlined" sx={{ p: 3, maxWidth: 720 }} data-step={step + 1}>
        <Stepper activeStep={step} sx={{ mb: 3 }}>
          {stepLabels.map((label) => (
            <Step key={label}>
              <StepLabel>{t(label)}</StepLabel>
            </Step>
          ))}
        </Stepper>

        {step === 0 && (
          <>
            <Typography variant="h2" sx={{ mb: 1 }}>
              {t('card.step.choose')}
            </Typography>
            <RadioGroup value={card} onChange={(event) => setCard(event.target.value)}>
              {cardTypes.map((type) => (
                <FormControlLabel
                  key={type.value}
                  value={type.value}
                  control={<Radio />}
                  label={`${t(type.label)} (${t('card.minimum', { amount: formatAmount(CARD_MINIMUM_INCOME[type.value] ?? 0) })})`}
                />
              ))}
            </RadioGroup>
            <Stack direction="row" spacing={2} justifyContent="flex-end" sx={{ mt: 3 }}>
              <Button variant="outlined" onClick={() => navigate('/servicesHome')}>
                {t('common.goBack')}
              </Button>
              <Button variant="contained" disabled={card === ''} data-testid="card-next-1" onClick={() => setStep(1)}>
                {t('common.next')}
              </Button>
            </Stack>
          </>
        )}

        {step === 1 && (
          <>
            <Typography variant="h2" sx={{ mb: 2 }}>
              {t('card.step.details')}
            </Typography>
            <Stack spacing={2.5}>
              <DsSelect label={t('card.field.employment')} value={employment} onChange={setEmployment} options={employmentOptions} placeholder={t('common.select')} testId="card-employment" />
              <DsTextField label={t('card.field.income')} inputMode="numeric" maxLength={9} name="annualIncome" helperText={t('card.income.help')} required {...income.bind} />
            </Stack>
            <Stack direction="row" spacing={2} justifyContent="flex-end" sx={{ mt: 3 }}>
              <Button variant="outlined" onClick={() => setStep(0)}>
                {t('common.goBack')}
              </Button>
              <Button variant="contained" disabled={employment === '' || !income.valid} onClick={() => setStep(2)}>
                {t('common.next')}
              </Button>
            </Stack>
          </>
        )}

        {step === 2 && (
          <>
            <Typography variant="h2" sx={{ mb: 2 }}>
              {t('card.step.review')}
            </Typography>
            <RequestLines lines={lines} />
            <Box sx={{ mt: 2 }}>
              <FormControlLabel
                control={<Checkbox checked={accepted} onChange={(event) => setAccepted(event.target.checked)} inputProps={{ 'data-testid': 'card-terms' } as InputHTMLAttributes<HTMLInputElement>} />}
                label={t('card.terms')}
              />
            </Box>
            <Stack direction="row" spacing={2} justifyContent="flex-end" sx={{ mt: 3 }}>
              <Button variant="outlined" onClick={() => setStep(1)}>
                {t('common.goBack')}
              </Button>
              <Button variant="contained" disabled={!accepted} data-testid="card-submit" onClick={submit}>
                {t('common.submit')}
              </Button>
            </Stack>
          </>
        )}
      </Paper>
    </>
  );
}
