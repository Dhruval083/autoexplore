import { useI18n } from '../../app/i18n';
import { ReviewScreen } from '../../components/flow/ReviewScreen';

/** Review screen of the SRS flow. Same heading as the pay and transfer reviews, other address. */
export default function SrsReviewPage() {
  const { t } = useI18n();
  return (
    <ReviewScreen
      kind="srs"
      crumbs={[{ label: t('nav.wealth'), to: '/wealthHome' }, { label: t('wealth.srs'), to: '/contributeToSRS' }, { label: t('review.title') }]}
      backTo="/contributeToSRS/precapture"
      resultTo="/investmentsAcknowledgement"
      needsOtp={false}
    />
  );
}
