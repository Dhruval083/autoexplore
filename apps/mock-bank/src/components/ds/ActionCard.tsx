import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useNavigate } from 'react-router';
import { TileIcon } from './icons';

export interface ActionCardProps {
  label: string;
  description?: string;
  to: string;
  testId?: string;
  /**
   * "div": a plain box with a click handler and no role or link, like most cards in the real
   * app. It can only be found through React's onClick or the pointer cursor.
   * "button": Material UI's CardActionArea, which is a real button.
   */
  variant?: 'div' | 'button';
}

export function ActionCard({ label, description, to, testId, variant = 'div' }: ActionCardProps) {
  const navigate = useNavigate();
  const content = (
    <Stack direction="row" spacing={1.5} alignItems="center">
      <TileIcon color="primary" />
      <div>
        <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
          {label}
        </Typography>
        {description && (
          <Typography variant="body2" color="text.secondary">
            {description}
          </Typography>
        )}
      </div>
    </Stack>
  );

  if (variant === 'button') {
    return (
      <Card variant="outlined" sx={{ height: '100%' }}>
        <CardActionArea data-testid={testId} onClick={() => navigate(to)} sx={{ p: 2, height: '100%' }}>
          {content}
        </CardActionArea>
      </Card>
    );
  }

  return (
    <Paper
      variant="outlined"
      className="DemoCard"
      data-testid={testId}
      onClick={() => navigate(to)}
      sx={{ p: 2, height: '100%', cursor: 'pointer', '&:hover': { borderColor: 'primary.main' } }}
    >
      {content}
    </Paper>
  );
}
