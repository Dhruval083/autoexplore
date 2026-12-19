import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useLocation } from 'react-router';
import { useI18n } from '../../app/i18n';
import { PageHeader } from '../../components/ds/PageHeader';
import type { StringKey } from '../../i18n/strings';

const rows: Array<{ date: string; type: StringKey; amount: string }> = [
  { date: '15 May 2025', type: 'portfolio.type.subscription', amount: 'SGD 10,000.00' },
  { date: '15 Nov 2025', type: 'portfolio.type.coupon', amount: 'SGD 205.00' },
  { date: '15 May 2026', type: 'portfolio.type.coupon', amount: 'SGD 205.00' },
];

/** The transactions of one bond, from View transactions on the Portfolio tab of Bond portfolio (DECISIONS B-63). */
export default function BondTransactionsPage() {
  const { t } = useI18n();
  const { state } = useLocation() as { state: { code?: string } | null };
  const code = state?.code ?? 'RB-2029';
  return (
    <>
      <PageHeader
        crumbs={[
          { label: t('nav.wealth'), to: '/wealthHome' },
          { label: t('wealth.portfolio'), to: '/bondPortfolio' },
          { label: t('portfolio.transactions') },
        ]}
        title={code}
      />
      <Paper variant="outlined" sx={{ maxWidth: 720 }}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>{t('portfolio.col.date')}</TableCell>
              <TableCell>{t('portfolio.col.type')}</TableCell>
              <TableCell align="right">{t('portfolio.col.amount')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.date}>
                <TableCell>{row.date}</TableCell>
                <TableCell>{t(row.type)}</TableCell>
                <TableCell align="right">{row.amount}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>
    </>
  );
}
