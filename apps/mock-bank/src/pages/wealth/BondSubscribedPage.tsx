import { useI18n } from '../../app/i18n';
import { ResultScreen } from '../../components/flow/ResultScreen';

/** End screen of Subscribe on the Subscribe tab of Bond portfolio (DECISIONS B-63). */
export default function BondSubscribedPage() {
  const { t } = useI18n();
  return <ResultScreen kind="bondPortfolio" title={t('portfolio.subscribed')} againTo="/bondPortfolio" againLabel={t('result.portfolio')} />;
}
