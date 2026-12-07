import { Navigate, useLocation } from 'react-router';
import { useI18n } from '../../app/i18n';
import { ResultScreen } from '../../components/flow/ResultScreen';
import { flowDetails, flowKindOf } from './flowDetails';

/** End screen of the five pay and transfer flows: /transferResult/<kind>. */
export default function ResultPage() {
  const { t } = useI18n();
  const kind = flowKindOf(useLocation().pathname);
  if (!kind) return <Navigate to="/paymentTransfer" replace />;
  return <ResultScreen kind={kind} title={t('result.successful')} againTo={flowDetails[kind].form} againLabel={t('result.again')} />;
}
