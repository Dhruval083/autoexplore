import { useI18n } from '../../app/i18n';
import { ResultScreen } from '../../components/flow/ResultScreen';

/** End screen of the savings bonds flow, after the three documents were opened (DECISIONS B-61). */
export default function BondReadyPage() {
  const { t } = useI18n();
  return <ResultScreen kind="bonds" title={t('bonds.ready')} againTo="/wealthHome" againLabel={t('result.wealth')} />;
}
