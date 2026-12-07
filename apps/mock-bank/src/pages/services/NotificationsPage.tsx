import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Select from '@mui/material/Select';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useI18n } from '../../app/i18n';
import { ExpandMoreIcon } from '../../components/ds/icons';
import { PageHeader } from '../../components/ds/PageHeader';
import { formatAmount } from '../../data/format';
import { notifyChannels, notifyThresholds } from '../../data/mockData';
import type { StringKey } from '../../i18n/strings';

type SectionId = 'bills' | 'transfers' | 'cards';

interface Setting {
  channel: string;
  threshold: string;
}

const sectionList: Array<{ id: SectionId; heading: StringKey }> = [
  { id: 'bills', heading: 'notify.section.bills' },
  { id: 'transfers', heading: 'notify.section.transfers' },
  { id: 'cards', heading: 'notify.section.cards' },
];

const initialSettings: Record<SectionId, Setting> = {
  bills: { channel: 'SMS', threshold: '100' },
  transfers: { channel: 'SMS', threshold: '500' },
  cards: { channel: 'EMAIL', threshold: '100' },
};

/**
 * Manage notifications: three accordions, closed at first. Each holds the same radio group and
 * the same dropdown, so a radio's label alone ("SMS") is not unique on the page. The dropdown
 * here is a stock Material UI Select. Save is disabled until something was changed.
 */
export default function NotificationsPage() {
  const { t } = useI18n();
  const [saved, setSaved] = useState(initialSettings);
  const [settings, setSettings] = useState(initialSettings);
  const [done, setDone] = useState(false);

  const changed = sectionList.some(({ id }) => settings[id].channel !== saved[id].channel || settings[id].threshold !== saved[id].threshold);

  const update = (id: SectionId, part: Partial<Setting>) => {
    setSettings((current) => ({ ...current, [id]: { ...current[id], ...part } }));
    setDone(false);
  };

  const save = () => {
    setSaved(settings);
    setDone(true);
  };

  return (
    <>
      <PageHeader crumbs={[{ label: t('nav.services'), to: '/servicesHome' }, { label: t('services.notifications') }]} title={t('services.notifications')} />
      {done && (
        <Alert severity="success" sx={{ mb: 2, maxWidth: 720 }} data-testid="notify-saved">
          {t('notify.saved')}
        </Alert>
      )}
      <Box sx={{ maxWidth: 720 }}>
        {sectionList.map((section) => (
          <Accordion key={section.id} variant="outlined" disableGutters>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
                {t(section.heading)}
              </Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                {t('notify.channel')}
              </Typography>
              <RadioGroup row value={settings[section.id].channel} onChange={(event) => update(section.id, { channel: event.target.value })} sx={{ mb: 2 }}>
                {notifyChannels.map((channel) => (
                  <FormControlLabel key={channel.value} value={channel.value} control={<Radio />} label={t(channel.label)} />
                ))}
              </RadioGroup>
              <FormControl size="small" sx={{ minWidth: 260 }}>
                <InputLabel id={`notify-threshold-${section.id}`}>{t('notify.threshold')}</InputLabel>
                <Select
                  labelId={`notify-threshold-${section.id}`}
                  label={t('notify.threshold')}
                  value={settings[section.id].threshold}
                  onChange={(event) => update(section.id, { threshold: event.target.value })}
                >
                  {notifyThresholds.map((threshold) => (
                    <MenuItem key={threshold} value={threshold}>
                      SGD {formatAmount(threshold)}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </AccordionDetails>
          </Accordion>
        ))}
        <Stack direction="row" justifyContent="flex-end" sx={{ mt: 3 }}>
          <Button variant="contained" disabled={!changed} data-testid="notify-save" onClick={save}>
            {t('common.save')}
          </Button>
        </Stack>
      </Box>
    </>
  );
}
