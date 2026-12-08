import Grid from '@mui/material/Grid2';
import Typography from '@mui/material/Typography';
import { Fragment } from 'react';
import { useI18n } from '../../app/i18n';
import { ActionCard, type ActionCardProps } from '../../components/ds/ActionCard';
import { PageHeader } from '../../components/ds/PageHeader';
import type { StringKey } from '../../i18n/strings';

interface ServiceCard {
  label: StringKey;
  to: string;
  testId?: string;
  variant?: ActionCardProps['variant'];
}

/** Cards grouped under section headings. Half of them lead to white pages. */
const sections: Array<{ heading: StringKey; cards: ServiceCard[] }> = [
  {
    heading: 'services.section.security',
    cards: [
      { label: 'services.changePassword', to: '/servicesChangePassword', testId: 'services-change-password' },
      { label: 'services.devices', to: '/deviceManage' },
      { label: 'services.limits', to: '/transferLimits', variant: 'button' },
    ],
  },
  {
    heading: 'services.section.cards',
    cards: [
      { label: 'services.cardApply', to: '/cardApply', testId: 'services-card-apply' },
      { label: 'services.cardActivate', to: '/cardActivate' },
    ],
  },
  {
    heading: 'services.section.alerts',
    cards: [
      { label: 'services.notifications', to: '/notificationManage' },
      { label: 'services.statements', to: '/eStatements', testId: 'services-statements' },
    ],
  },
  {
    heading: 'services.section.profile',
    cards: [
      { label: 'services.details', to: '/yourDetails' },
      { label: 'services.upload', to: '/documentUpload', testId: 'services-upload', variant: 'button' },
    ],
  },
  {
    heading: 'services.section.payments',
    cards: [
      { label: 'services.standing', to: '/standingInstruction' },
      { label: 'services.promo', to: '/promoRedeem', testId: 'services-promo' },
    ],
  },
];

export default function ServicesHomePage() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t('nav.services')} />
      {sections.map((section) => (
        <Fragment key={section.heading}>
          <Typography variant="h2" sx={{ mt: 3, mb: 1.5 }}>
            {t(section.heading)}
          </Typography>
          <Grid container spacing={2}>
            {section.cards.map((card) => (
              <Grid key={card.to} size={{ xs: 12, sm: 6, md: 4 }}>
                <ActionCard label={t(card.label)} to={card.to} testId={card.testId} variant={card.variant} />
              </Grid>
            ))}
          </Grid>
        </Fragment>
      ))}
    </>
  );
}
