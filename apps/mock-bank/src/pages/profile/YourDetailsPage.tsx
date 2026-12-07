import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useI18n } from '../../app/i18n';
import { useSession } from '../../app/session';
import { DsTextField } from '../../components/ds/DsTextField';
import { EditIcon } from '../../components/ds/icons';
import { PageHeader } from '../../components/ds/PageHeader';
import { fieldRules, type FieldRule } from '../../data/fieldRules';
import type { ProfileField } from '../../data/mockData';
import { useStore } from '../../data/store';
import type { StringKey } from '../../i18n/strings';

interface DetailBlock {
  field: ProfileField;
  heading: StringKey;
  rule: FieldRule;
  maxLength: number;
}

const blocks: DetailBlock[] = [
  { field: 'mobile', heading: 'details.mobile', rule: fieldRules.mobile, maxLength: 11 },
  { field: 'email', heading: 'details.email', rule: fieldRules.email, maxLength: 60 },
  { field: 'address', heading: 'details.address', rule: fieldRules.required, maxLength: 120 },
];

/**
 * Your details: one block per detail, each with a pencil button. The pencil buttons have no
 * text, no aria-label and no test id, like the real app: they can only be named from the
 * heading beside them, and they belong on the test-id worklist.
 */
export default function YourDetailsPage() {
  const { t } = useI18n();
  const { user } = useSession();
  const { profile, updateProfile } = useStore();
  const [editing, setEditing] = useState<DetailBlock | null>(null);
  const [draft, setDraft] = useState('');
  const [saved, setSaved] = useState(false);

  const problem = editing ? editing.rule(draft) : null;

  const open = (block: DetailBlock) => {
    setDraft(profile[block.field]);
    setEditing(block);
    setSaved(false);
  };

  const save = () => {
    if (!editing || problem) return;
    updateProfile(editing.field, draft.trim());
    setEditing(null);
    setSaved(true);
  };

  return (
    <>
      <PageHeader title={t('details.title')} />
      {saved && (
        <Alert severity="success" sx={{ mb: 2, maxWidth: 640 }}>
          {t('details.saved')}
        </Alert>
      )}
      <Stack spacing={2} sx={{ maxWidth: 640 }}>
        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Typography variant="h2">{t('details.name')}</Typography>
          <Typography variant="body1" sx={{ mt: 0.5 }}>
            {user?.displayName}
          </Typography>
        </Paper>
        {blocks.map((block) => (
          <Paper key={block.field} variant="outlined" sx={{ p: 2.5 }}>
            <Stack direction="row" alignItems="flex-start" justifyContent="space-between">
              <Box>
                <Typography variant="h2">{t(block.heading)}</Typography>
                <Typography variant="body1" sx={{ mt: 0.5 }}>
                  {profile[block.field]}
                </Typography>
              </Box>
              <IconButton size="small" onClick={() => open(block)}>
                <EditIcon fontSize="small" />
              </IconButton>
            </Stack>
          </Paper>
        ))}
      </Stack>

      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{editing ? t('details.edit', { detail: t(editing.heading) }) : ''}</DialogTitle>
        <DialogContent>
          <Box sx={{ pt: 1 }}>
            <DsTextField
              label={editing ? t(editing.heading) : ''}
              value={draft}
              onChange={setDraft}
              maxLength={editing?.maxLength}
              error={problem ? t(problem) : null}
              testId="details-edit-value"
            />
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" disabled={Boolean(problem)} data-testid="details-edit-save" onClick={save}>
            {t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
