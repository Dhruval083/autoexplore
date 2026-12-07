import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Grid from '@mui/material/Grid2';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink, useLocation } from 'react-router';
import { useI18n } from '../../app/i18n';
import { ActionCard } from '../../components/ds/ActionCard';
import { DsTextField } from '../../components/ds/DsTextField';
import { MoreVertIcon, TileIcon } from '../../components/ds/icons';
import { PageHeader } from '../../components/ds/PageHeader';
import type { Payee } from '../../data/mockData';
import { useStore } from '../../data/store';

const SHOWN_AT_FIRST = 3;

type HubTab = 'transfer' | 'bills';

/**
 * Pay & transfer: two tabs of cards, plus the saved payees with a three-dot menu on each row.
 * Edit and Delete open dialogs. A deleted payee is back after the next login (soft delete).
 */
export default function PayHubPage() {
  const { t } = useI18n();
  const { payees, renamePayee, deletePayee } = useStore();
  const location = useLocation();
  const [tab, setTab] = useState<HubTab>('transfer');
  const [showAll, setShowAll] = useState(false);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; payee: Payee } | null>(null);
  const [editing, setEditing] = useState<Payee | null>(null);
  const [editName, setEditName] = useState('');
  const [deleting, setDeleting] = useState<Payee | null>(null);
  // The message under the heading: set here after an edit or delete, or handed over by "Save new payee".
  const [notice, setNotice] = useState<string | null>((location.state as { saved?: boolean } | null)?.saved ? t('payee.saved') : null);

  const shownPayees = showAll ? payees : payees.slice(0, SHOWN_AT_FIRST);

  const openEdit = (payee: Payee) => {
    setEditName(payee.name);
    setEditing(payee);
    setMenu(null);
  };

  const saveEdit = () => {
    if (!editing) return;
    renamePayee(editing.id, editName.trim());
    setEditing(null);
    setNotice(t('payee.updated'));
  };

  const confirmDelete = () => {
    if (!deleting) return;
    deletePayee(deleting.id);
    setDeleting(null);
    setNotice(t('payee.deleted'));
  };

  return (
    <>
      <PageHeader title={t('pay.title')} />
      <Alert severity="warning" sx={{ mb: 3 }}>
        {t('pay.scam')}
      </Alert>

      <Tabs value={tab} onChange={(_, next: HubTab) => setTab(next)} sx={{ mb: 3 }}>
        <Tab value="transfer" label={t('pay.tab.transfer')} icon={<TileIcon fontSize="small" />} iconPosition="start" data-testid="payhub-tab-transfer" />
        <Tab value="bills" label={t('pay.tab.bills')} icon={<TileIcon fontSize="small" />} iconPosition="start" data-testid="payhub-tab-bills" />
      </Tabs>

      {tab === 'transfer' && (
        <>
          <Grid container spacing={2} sx={{ mb: 2 }}>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <ActionCard label={t('pay.card.paynow')} to="/payNow" testId="card-paynow" />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <ActionCard label={t('pay.card.own')} to="/transferToOwnAccount" />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <ActionCard label={t('pay.card.other')} to="/transferToOtherAccount" testId="card-transfer-other" variant="button" />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <ActionCard label={t('pay.card.overseas')} to="/transferOverseas" />
            </Grid>
          </Grid>
          <Link component={RouterLink} to="/transferLimits" variant="body2">
            {t('pay.limits')}
          </Link>

          <Typography variant="h2" sx={{ mt: 4, mb: 1.5 }}>
            {t('payee.heading')}
          </Typography>
          {notice && (
            <Alert severity="success" onClose={() => setNotice(null)} sx={{ mb: 2 }}>
              {notice}
            </Alert>
          )}
          <Paper variant="outlined">
            <Table data-testid="payee-table">
              <TableHead>
                <TableRow>
                  <TableCell>{t('payee.name')}</TableCell>
                  <TableCell>{t('payee.bank')}</TableCell>
                  <TableCell>{t('payee.account')}</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {shownPayees.map((payee) => (
                  <TableRow key={payee.id}>
                    <TableCell>{payee.name}</TableCell>
                    <TableCell>{payee.bank}</TableCell>
                    <TableCell>{payee.account}</TableCell>
                    <TableCell align="right">
                      <IconButton size="small" aria-label={t('payee.options')} aria-haspopup="menu" onClick={(event) => setMenu({ anchor: event.currentTarget, payee })}>
                        <MoreVertIcon fontSize="small" />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
          <Stack direction="row" spacing={3} sx={{ mt: 1.5 }}>
            {payees.length > SHOWN_AT_FIRST && (
              <Link component="button" type="button" variant="body2" onClick={() => setShowAll((current) => !current)}>
                {showAll ? t('payee.showFewer') : t('payee.showAll')}
              </Link>
            )}
            <Link component={RouterLink} to="/payeeAdd" variant="body2" data-testid="payee-add">
              {t('payee.add')}
            </Link>
          </Stack>
        </>
      )}

      {tab === 'bills' && (
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <ActionCard label={t('pay.card.bill')} to="/payBills" testId="card-pay-bill" />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <ActionCard label={t('pay.card.billers')} to="/billerManage" />
          </Grid>
        </Grid>
      )}

      <Menu open={Boolean(menu)} anchorEl={menu?.anchor} onClose={() => setMenu(null)}>
        <MenuItem onClick={() => menu && openEdit(menu.payee)}>{t('common.edit')}</MenuItem>
        <MenuItem
          onClick={() => {
            if (menu) setDeleting(menu.payee);
            setMenu(null);
          }}
        >
          {t('common.delete')}
        </MenuItem>
      </Menu>

      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{t('payee.edit.title')}</DialogTitle>
        <DialogContent>
          <Box sx={{ pt: 1 }}>
            <DsTextField label={t('payee.name')} value={editName} onChange={setEditName} maxLength={40} testId="payee-edit-name" />
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" disabled={editName.trim() === ''} data-testid="payee-edit-save" onClick={saveEdit}>
            {t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(deleting)} onClose={() => setDeleting(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{t('payee.delete.title')}</DialogTitle>
        <DialogContent>
          <Typography variant="body2">{t('payee.delete.text', { name: deleting?.name ?? '' })}</Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleting(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" color="error" data-testid="payee-delete-confirm" onClick={confirmDelete}>
            {t('common.delete')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
