import Grid from '@mui/material/Grid2';
import { useI18n } from '../../app/i18n';
import { ActionCard, type ActionCardProps } from '../../components/ds/ActionCard';
import { PageHeader } from '../../components/ds/PageHeader';
import type { StringKey } from '../../i18n/strings';

interface WealthCard {
  label: StringKey;
  description: StringKey;
  to: string;
  testId?: string;
  variant?: ActionCardProps['variant'];
}

/**
 * Eight cards. Contribute to SRS, Savings bonds and Bond portfolio lead to pages with mock data;
 * the other five are white. Savings bonds has documents to open before Continue (DECISIONS
 * B-61). Bond portfolio has its tabs above its own `<main>` (B-63); it is last, so the places of
 * the cards before it stay as they were.
 */
const cards: WealthCard[] = [
  { label: 'wealth.srs', description: 'wealth.srs.text', to: '/contributeToSRS', testId: 'wealth-srs' },
  { label: 'wealth.bonds', description: 'wealth.bonds.text', to: '/savingsBonds', testId: 'wealth-bonds' },
  { label: 'wealth.unitTrusts', description: 'wealth.unitTrusts.text', to: '/unitTrusts' },
  { label: 'wealth.fixedDeposits', description: 'wealth.fixedDeposits.text', to: '/fixedDeposits', testId: 'wealth-fixed-deposits' },
  { label: 'wealth.insurance', description: 'wealth.insurance.text', to: '/insuranceHome', variant: 'button' },
  { label: 'wealth.gold', description: 'wealth.gold.text', to: '/goldSilver' },
  { label: 'wealth.robo', description: 'wealth.robo.text', to: '/roboInvest', testId: 'wealth-robo' },
  { label: 'wealth.portfolio', description: 'wealth.portfolio.text', to: '/bondPortfolio' },
];

/** Wealth is the slow area: its first visit takes about 2.5 seconds, with its own loader. */
export default function WealthHomePage() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t('nav.wealth')} />
      <Grid container spacing={2}>
        {cards.map((card) => (
          <Grid key={card.to} size={{ xs: 12, sm: 6, md: 4 }}>
            <ActionCard label={t(card.label)} description={t(card.description)} to={card.to} testId={card.testId} variant={card.variant} />
          </Grid>
        ))}
      </Grid>
    </>
  );
}
