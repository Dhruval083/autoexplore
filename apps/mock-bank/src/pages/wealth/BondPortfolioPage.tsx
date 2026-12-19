import Box from '@mui/material/Box';
import Grid from '@mui/material/Grid2';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/i18n';
import { CheckCircleIcon, VisibilityIcon } from '../../components/ds/icons';
import { PageHeader } from '../../components/ds/PageHeader';
import { useStore } from '../../data/store';

type PortfolioTab = 'holdings' | 'subscribe' | 'redeem';

interface Bond {
  code: string;
  coupon: string;
  maturity: string;
}

const holdings: Bond[] = [
  { code: 'RB-2029', coupon: '4.10%', maturity: '15 May 2029' },
  { code: 'RB-2031', coupon: '4.35%', maturity: '15 Nov 2031' },
];

const offers: Bond[] = [
  { code: 'RB-2033', coupon: '4.50%', maturity: '15 Jun 2033' },
  { code: 'RB-2035', coupon: '4.65%', maturity: '15 Aug 2035' },
];

/** An icon button with its name written under it, like the real app's. */
function LabelledIconButton({ label, icon, onClick }: { label: string; icon: ReactNode; onClick: () => void }) {
  return (
    <Stack alignItems="center" spacing={0.25}>
      <IconButton color="primary" title={label} aria-label={label} onClick={onClick}>
        {icon}
      </IconButton>
      <Typography variant="caption">{label}</Typography>
    </Stack>
  );
}

function BondCard({ bond, children }: { bond: Bond; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <Paper variant="outlined" sx={{ p: 2.5 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1.5 }}>
        {bond.code}
      </Typography>
      <Stack direction="row" spacing={4} sx={{ mb: 2 }}>
        <Box>
          <Typography variant="body2" color="text.secondary">
            {t('portfolio.coupon')}
          </Typography>
          <Typography variant="body1">{bond.coupon}</Typography>
        </Box>
        <Box>
          <Typography variant="body2" color="text.secondary">
            {t('portfolio.maturity')}
          </Typography>
          <Typography variant="body1">{bond.maturity}</Typography>
        </Box>
      </Stack>
      <Stack direction="row" spacing={2}>
        {children}
      </Stack>
    </Paper>
  );
}

/**
 * Bond portfolio (DECISIONS B-63). Like the real app, the breadcrumb, the title and the
 * Portfolio, Subscribe and Redeem tabs sit above the page's own `<main>`, and only the chosen
 * tab's bonds are inside it. The tabs have no test id, and the chosen tab is not kept: every
 * visit starts on Portfolio. Subscribe is only on the Subscribe tab.
 */
export default function BondPortfolioPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { completeWith } = useStore();
  const [tab, setTab] = useState<PortfolioTab>('holdings');

  const subscribe = (bond: Bond) => {
    completeWith({ kind: 'bondPortfolio', lines: [{ label: 'portfolio.line.bond', value: bond.code }] });
    navigate('/bondPortfolio/subscribed');
  };

  return (
    <>
      <PageHeader crumbs={[{ label: t('nav.wealth'), to: '/wealthHome' }, { label: t('wealth.portfolio') }]} title={t('wealth.portfolio')} />
      <Typography variant="body1" sx={{ mt: -2, mb: 2 }}>
        {t('portfolio.intro')}
      </Typography>
      <Tabs value={tab} onChange={(_, next: PortfolioTab) => setTab(next)} sx={{ mb: 3 }}>
        <Tab value="holdings" label={t('portfolio.tab.holdings')} />
        <Tab value="subscribe" label={t('portfolio.tab.subscribe')} />
        <Tab value="redeem" label={t('portfolio.tab.redeem')} />
      </Tabs>
      <Box component="main">
        {tab === 'holdings' && (
          <>
            <Typography variant="h2" sx={{ mb: 2 }}>
              {t('portfolio.holdings')}
            </Typography>
            <Grid container spacing={2}>
              {holdings.map((bond) => (
                <Grid key={bond.code} size={{ xs: 12, md: 6 }}>
                  <BondCard bond={bond}>
                    <LabelledIconButton
                      label={t('portfolio.viewTransactions')}
                      icon={<VisibilityIcon />}
                      onClick={() => navigate('/bondPortfolio/transactions', { state: { code: bond.code } })}
                    />
                  </BondCard>
                </Grid>
              ))}
            </Grid>
          </>
        )}
        {tab === 'subscribe' && (
          <>
            <Typography variant="h2" sx={{ mb: 2 }}>
              {t('portfolio.offers')}
            </Typography>
            <Grid container spacing={2}>
              {offers.map((bond) => (
                <Grid key={bond.code} size={{ xs: 12, md: 6 }}>
                  <BondCard bond={bond}>
                    <LabelledIconButton label={t('portfolio.subscribe')} icon={<CheckCircleIcon />} onClick={() => subscribe(bond)} />
                  </BondCard>
                </Grid>
              ))}
            </Grid>
          </>
        )}
        {tab === 'redeem' && <Typography variant="body1">{t('portfolio.nothingToRedeem')}</Typography>}
      </Box>
    </>
  );
}
