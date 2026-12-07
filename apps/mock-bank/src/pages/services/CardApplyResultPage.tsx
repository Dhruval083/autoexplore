import { useI18n } from '../../app/i18n';
import { ResultScreen } from '../../components/flow/ResultScreen';

/** End screen of the card application. */
export default function CardApplyResultPage() {
  const { t } = useI18n();
  return <ResultScreen kind="card" title={t('card.received')} againTo="/servicesHome" againLabel={t('result.services')} />;
}
