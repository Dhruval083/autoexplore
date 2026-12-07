import { Navigate, useLocation } from 'react-router';
import { useI18n } from '../../app/i18n';
import { ReviewScreen } from '../../components/flow/ReviewScreen';
import { flowDetails, flowKindOf } from './flowDetails';

/** Review screen of the five pay and transfer flows: /reviewAndConfirm/<kind>. */
export default function ReviewPage() {
  const { t } = useI18n();
  const kind = flowKindOf(useLocation().pathname);
  if (!kind) return <Navigate to="/paymentTransfer" replace />;
  const details = flowDetails[kind];
  return (
    <ReviewScreen
      kind={kind}
      crumbs={[{ label: t('pay.title'), to: '/paymentTransfer' }, { label: t(details.name), to: details.form }, { label: t('review.title') }]}
      backTo={details.form}
      resultTo={`/transferResult/${kind}`}
      needsOtp={details.otp}
    />
  );
}
