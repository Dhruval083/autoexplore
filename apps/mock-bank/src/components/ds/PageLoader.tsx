import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import { areaLoader } from '../../app/lazyPage';
import type { Area } from '../../app/screens';

/**
 * Shown while a lazily loaded page arrives. Which loader an area uses is set in
 * app/lazyPage.ts (areaLoader):
 * - "dots" (Wealth): the sample bank's own loader, three dots with no role and no Material UI
 *   class. A tool can only know it means "loading" if it is told (config: busy indicators).
 * - "spinner" (Pay & transfer): Material UI's CircularProgress, which has role="progressbar".
 * - "none" (the other areas): nothing is shown.
 */
export function PageLoader({ area }: { area: Area }) {
  const kind = areaLoader[area];
  if (kind === 'none') return null;
  if (kind === 'dots') {
    return (
      <Box className="DemoLoader" data-testid="page-loader" sx={{ display: 'flex', gap: 1, justifyContent: 'center', py: 8 }}>
        {[0, 1, 2].map((dot) => (
          <Box
            key={dot}
            sx={{
              width: 12,
              height: 12,
              borderRadius: '50%',
              bgcolor: 'primary.main',
              animation: 'demo-loader 1s infinite ease-in-out',
              animationDelay: `${dot * 0.15}s`,
              '@keyframes demo-loader': { '0%, 80%, 100%': { opacity: 0.2 }, '40%': { opacity: 1 } },
            }}
          />
        ))}
      </Box>
    );
  }
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
      <CircularProgress />
    </Box>
  );
}
