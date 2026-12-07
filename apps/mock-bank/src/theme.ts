import { createTheme } from '@mui/material/styles';

// Neutral "Demo Bank" look. No real bank's colours, logo or artwork (CLAUDE.md, hard rule 10).
export const theme = createTheme({
  palette: {
    primary: { main: '#1f5f8b' },
    secondary: { main: '#5c6f7b' },
    background: { default: '#ffffff', paper: '#ffffff' },
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif',
    h1: { fontSize: '1.75rem', fontWeight: 600 },
    h2: { fontSize: '1.25rem', fontWeight: 600 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
});

/** Background of every normal page. A page without mock data stays fully white instead. */
export const pageBackground = '#f3f5f7';
