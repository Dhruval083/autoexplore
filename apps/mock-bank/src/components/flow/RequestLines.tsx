import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useI18n } from '../../app/i18n';
import type { ReviewLine } from '../../data/store';

/**
 * The label and value pairs of a request, as shown on review and result screens.
 * Each value carries a test id made from its label key, such as `line-field-when`, which is the
 * same in every language. A journey uses it to leave a changing value out of a snapshot.
 */
export function RequestLines({ lines }: { lines: ReviewLine[] }) {
  const { t } = useI18n();
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'minmax(140px, 1fr) 2fr', rowGap: 1.5, columnGap: 2 }}>
      {lines.map((line) => (
        <Box key={line.label} sx={{ display: 'contents' }}>
          <Typography component="dt" variant="body2" color="text.secondary">
            {t(line.label)}
          </Typography>
          <Typography component="dd" variant="body1" sx={{ m: 0, overflowWrap: 'anywhere' }} data-testid={`line-${line.label.replace(/\./g, '-')}`}>
            {line.value}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}
