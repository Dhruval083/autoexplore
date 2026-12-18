import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { PageHeader } from '../../components/ds/PageHeader';
import { useStore } from '../../data/store';
import type { StringKey } from '../../i18n/strings';

interface BondDocument {
  label: StringKey;
  /** A PDF of the sample bank's own, in public/documents. */
  file: string;
}

const documents: BondDocument[] = [
  { label: 'bonds.doc.general', file: '/documents/general-terms.pdf' },
  { label: 'bonds.doc.subscription', file: '/documents/subscription-terms.pdf' },
  { label: 'bonds.doc.memo', file: '/documents/product-memo.pdf' },
];

/**
 * "Read these before you continue" (DECISIONS B-61). Each document title is a link with no
 * address and no test id, like the real app's: the page's own code opens the PDF in a new tab
 * and marks it Read. Continue turns on once all three are read. Nothing is kept, so every visit
 * starts with all three unread.
 */
export default function BondDocumentsPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { completeWith } = useStore();
  const [read, setRead] = useState<string[]>([]);

  const open = (document: BondDocument) => {
    setRead((list) => (list.includes(document.file) ? list : [...list, document.file]));
    window.open(document.file, '_blank');
  };

  const proceed = () => {
    completeWith({ kind: 'bonds', lines: [{ label: 'bonds.line.documents', value: String(documents.length) }] });
    navigate('/savingsBondsReady');
  };

  return (
    <>
      <PageHeader crumbs={[{ label: t('nav.wealth'), to: '/wealthHome' }, { label: t('wealth.bonds') }]} title={t('bonds.title')} />
      <Paper variant="outlined" sx={{ p: 3, maxWidth: 640 }}>
        <Typography variant="body1" sx={{ mb: 2 }}>
          {t('bonds.intro')}
        </Typography>
        <Stack spacing={1.5} sx={{ mb: 3 }}>
          {documents.map((document) => {
            const done = read.includes(document.file);
            return (
              <Stack key={document.file} direction="row" justifyContent="space-between" alignItems="center">
                <Link underline="none" onClick={() => open(document)}>
                  {t(document.label)}
                </Link>
                <Typography variant="body2" color={done ? 'success.main' : 'text.secondary'}>
                  {t(done ? 'bonds.read' : 'bonds.unread')}
                </Typography>
              </Stack>
            );
          })}
        </Stack>
        <Stack direction="row" spacing={2} justifyContent="flex-end">
          <Button variant="outlined" onClick={() => navigate('/wealthHome')}>
            {t('common.goBack')}
          </Button>
          <Button variant="contained" data-testid="bonds-continue" disabled={read.length < documents.length} onClick={proceed}>
            {t('bonds.continue')}
          </Button>
        </Stack>
      </Paper>
    </>
  );
}
