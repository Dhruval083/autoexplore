import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Select from '@mui/material/Select';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { ExpandMoreIcon } from '../../components/ds/icons';
import { PageHeader } from '../../components/ds/PageHeader';
import { formatAmount } from '../../data/format';
import { notifyChannels, notifyThresholds } from '../../data/mockData';
import type { StringKey } from '../../i18n/strings';

type SectionId = 'bills' | 'transfers' | 'cards' | 'statements';

interface Setting {
  channel: string;
  threshold: string;
}

const headings: Record<SectionId, StringKey> = {
  bills: 'notify.section.bills',
  transfers: 'notify.section.transfers',
  cards: 'notify.section.cards',
  statements: 'notify.section.statements',
};

/** What the notification settings API answers: the envelope every answer of the bank's API has. */
interface SettingsAnswer {
  serviceResponse: {
    responseHeader: { responseContext: { responseCode: string; responseDescription: string } };
    responseBody: { sections: Array<{ id: SectionId } & Setting>; paused?: boolean };
  };
}

const SETTINGS_API = '/api/notifications/settings.json';
const SUCCESS = '00000';

type Settings = Partial<Record<SectionId, Setting>>;

/**
 * Manage notifications: three accordions, closed at first. Each holds the same radio group and
 * the same dropdown, so a radio's label alone ("SMS") is not unique on the page. The dropdown
 * here is a stock Material UI Select. Save is disabled until something was changed.
 *
 * This is the one page of the sample bank that loads its content from an API (a JSON file in
 * public/api/). With the answers in dev-tests/services/mocks/ it looks different: no section at
 * all, one more section, an error dialog, or a banner that the alerts are paused, with buttons
 * that lead on to a dialog and a result (docs/ARCHITECTURE.md, section 18). What only those
 * answers show is not in src/app/screens.ts: the bank never shows it by itself.
 */
export default function NotificationsPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState<'no' | 'yes' | 'failed'>('no');
  const [saved, setSaved] = useState<Settings>({});
  const [settings, setSettings] = useState<Settings>({});
  const [done, setDone] = useState(false);
  const [paused, setPaused] = useState<'no' | 'yes' | 'reminded' | 'asking' | 'resumed'>('no');

  useEffect(() => {
    let gone = false;
    const load = async (): Promise<{ settings: Settings; paused: boolean }> => {
      const response = await fetch(SETTINGS_API, { cache: 'no-store' });
      const { responseHeader, responseBody } = ((await response.json()) as SettingsAnswer).serviceResponse;
      if (!response.ok || responseHeader.responseContext.responseCode !== SUCCESS) throw new Error(responseHeader.responseContext.responseDescription);
      return { settings: Object.fromEntries(responseBody.sections.map(({ id, channel, threshold }) => [id, { channel, threshold }])), paused: responseBody.paused === true };
    };
    load().then(
      (answer) => {
        if (gone) return;
        setSaved(answer.settings);
        setSettings(answer.settings);
        setPaused(answer.paused ? 'yes' : 'no');
        setLoaded('yes');
      },
      () => {
        if (!gone) setLoaded('failed');
      },
    );
    return () => {
      gone = true;
    };
  }, []);

  const sections = Object.entries(settings) as Array<[SectionId, Setting]>;
  const changed = sections.some(([id, setting]) => setting.channel !== saved[id]?.channel || setting.threshold !== saved[id]?.threshold);

  const update = (id: SectionId, part: Partial<Setting>) => {
    setSettings((current) => {
      const setting = current[id];
      return setting ? { ...current, [id]: { ...setting, ...part } } : current;
    });
    setDone(false);
  };

  const save = () => {
    setSaved(settings);
    setDone(true);
  };

  if (paused === 'resumed') {
    return (
      <>
        <PageHeader crumbs={[{ label: t('nav.services'), to: '/servicesHome' }, { label: t('services.notifications') }]} title={t('services.notifications')} />
        <Typography variant="body1" sx={{ mb: 3 }} data-testid="notify-resumed">
          {t('notify.resumed.text')}
        </Typography>
        <Button variant="outlined" data-testid="notify-resumed-done" onClick={() => navigate('/servicesHome')}>
          {t('notify.resumed.done')}
        </Button>
      </>
    );
  }

  return (
    <>
      <PageHeader crumbs={[{ label: t('nav.services'), to: '/servicesHome' }, { label: t('services.notifications') }]} title={t('services.notifications')} />
      {done && (
        <Alert severity="success" sx={{ mb: 2, maxWidth: 720 }} data-testid="notify-saved">
          {t('notify.saved')}
        </Alert>
      )}
      {paused !== 'no' && (
        <Alert severity="info" sx={{ mb: 2, maxWidth: 720 }} data-testid="notify-paused">
          <Typography variant="body2" sx={{ mb: 1 }}>
            {t(paused === 'reminded' ? 'notify.paused.reminded' : 'notify.paused.text')}
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button size="small" variant="outlined" data-testid="notify-resume" onClick={() => setPaused('asking')}>
              {t('notify.paused.resume')}
            </Button>
            <Button size="small" data-testid="notify-later" onClick={() => setPaused('reminded')}>
              {t('notify.paused.later')}
            </Button>
          </Stack>
        </Alert>
      )}
      <Box sx={{ maxWidth: 720 }}>
        {sections.map(([id, setting]) => (
          <Accordion key={id} variant="outlined" disableGutters>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
                {t(headings[id])}
              </Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                {t('notify.channel')}
              </Typography>
              <RadioGroup row value={setting.channel} onChange={(event) => update(id, { channel: event.target.value })} sx={{ mb: 2 }}>
                {notifyChannels.map((channel) => (
                  <FormControlLabel key={channel.value} value={channel.value} control={<Radio />} label={t(channel.label)} />
                ))}
              </RadioGroup>
              <FormControl size="small" sx={{ minWidth: 260 }}>
                <InputLabel id={`notify-threshold-${id}`}>{t('notify.threshold')}</InputLabel>
                <Select
                  labelId={`notify-threshold-${id}`}
                  label={t('notify.threshold')}
                  value={setting.threshold}
                  onChange={(event) => update(id, { threshold: event.target.value })}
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
        {loaded === 'no' && <CircularProgress />}
        {loaded === 'yes' && sections.length === 0 && (
          <Typography variant="body1" data-testid="notify-none">
            {t('notify.none')}
          </Typography>
        )}
        {sections.length > 0 && (
          <Stack direction="row" justifyContent="flex-end" sx={{ mt: 3 }}>
            <Button variant="contained" disabled={!changed} data-testid="notify-save" onClick={save}>
              {t('common.save')}
            </Button>
          </Stack>
        )}
      </Box>
      <Dialog open={paused === 'asking'} onClose={() => setPaused('yes')} aria-labelledby="notify-resume-title">
        <DialogTitle id="notify-resume-title">{t('notify.resume.title')}</DialogTitle>
        <DialogContent>
          <Typography variant="body1">{t('notify.resume.text')}</Typography>
        </DialogContent>
        <DialogActions>
          <Button data-testid="notify-resume-cancel" onClick={() => setPaused('yes')}>
            {t('common.cancel')}
          </Button>
          <Button variant="contained" data-testid="notify-resume-yes" onClick={() => setPaused('resumed')}>
            {t('notify.resume.yes')}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={loaded === 'failed'} aria-labelledby="notify-error-title">
        <DialogTitle id="notify-error-title">{t('notify.error.title')}</DialogTitle>
        <DialogContent>
          <Typography variant="body1">{t('notify.error.text')}</Typography>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" data-testid="notify-error-ok" onClick={() => navigate('/servicesHome')}>
            {t('common.ok')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
