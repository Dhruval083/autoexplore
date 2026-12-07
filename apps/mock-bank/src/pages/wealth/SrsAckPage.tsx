import { useI18n } from '../../app/i18n';
import { ResultScreen } from '../../components/flow/ResultScreen';

/** End screen of the SRS flow: "Submitted". */
export default function SrsAckPage() {
  const { t } = useI18n();
  return <ResultScreen kind="srs" title={t('result.submitted')} againTo="/wealthHome" againLabel={t('result.wealth')} />;
}
