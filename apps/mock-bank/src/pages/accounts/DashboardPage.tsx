import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid2';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { useSession } from '../../app/session';
import { formatAmount, formatDateTime } from '../../data/format';
import type { AccountType } from '../../data/mockData';
import { useStore } from '../../data/store';
import type { StringKey } from '../../i18n/strings';

type Filter = 'all' | AccountType;

const filters: Array<{ id: Filter; label: StringKey }> = [
  { id: 'all', label: 'dash.filter.all' },
  { id: 'deposit', label: 'dash.filter.deposits' },
  { id: 'card', label: 'dash.filter.cards' },
  { id: 'loan', label: 'dash.filter.loans' },
  { id: 'investment', label: 'dash.filter.investments' },
];

/** Quick actions per kind of account. Loans and investments have none. */
const quickActions: Record<AccountType, Array<{ label: StringKey; to: string }>> = {
  deposit: [
    { label: 'dash.action.transfer', to: '/transferToOwnAccount' },
    { label: 'dash.action.bills', to: '/payBills' },
  ],
  card: [{ label: 'dash.action.cardBill', to: '/payCardBill' }],
  loan: [],
  investment: [],
};

function greetingKey(hour: number): StringKey {
  if (hour < 12) return 'dash.morning';
  if (hour < 18) return 'dash.afternoon';
  return 'dash.evening';
}

/**
 * The home screen after login. The greeting and the "last login" time are different on every
 * run. Every account card carries the same test id on purpose (a duplicate test id).
 */
export default function DashboardPage() {
  const { t, language } = useI18n();
  const { user } = useSession();
  const { accounts } = useStore();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');
  const [now] = useState(() => new Date());
  const shown = accounts.filter((account) => filter === 'all' || account.type === filter);

  return (
    <>
      {/* The greeting and the time change from run to run: journeys leave them out of snapshots by these ids. */}
      <Typography variant="h1" data-testid="dashboard-greeting">
        {t(greetingKey(now.getHours()))} {user?.displayName}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }} data-testid="dashboard-last-login">
        {t('dash.lastLogin')} {formatDateTime(now, language)}
      </Typography>

      <Stack direction="row" spacing={1} sx={{ mb: 3 }} flexWrap="wrap" useFlexGap>
        {filters.map((item) => (
          <Chip
            key={item.id}
            label={t(item.label)}
            clickable
            color={filter === item.id ? 'primary' : 'default'}
            variant={filter === item.id ? 'filled' : 'outlined'}
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          />
        ))}
      </Stack>

      <Grid container spacing={2}>
        {shown.map((account) => (
          <Grid key={account.id} size={{ xs: 12, md: 6 }}>
            <Paper variant="outlined" data-testid="account-card" sx={{ p: 2.5, height: '100%' }}>
              <Typography variant="h2">{account.name}</Typography>
              <Typography variant="body2" color="text.secondary">
                {account.number}
              </Typography>
              <Typography variant="h5" component="p" sx={{ my: 1.5 }}>
                SGD {formatAmount(account.balance)}
              </Typography>
              <Stack direction="row" spacing={1}>
                {quickActions[account.type].map((action) => (
                  <Button key={action.to} size="small" variant="outlined" onClick={() => navigate(action.to)}>
                    {t(action.label)}
                  </Button>
                ))}
              </Stack>
            </Paper>
          </Grid>
        ))}
      </Grid>
    </>
  );
}
