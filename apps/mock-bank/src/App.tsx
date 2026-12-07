import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { BrowserRouter } from 'react-router';
import { I18nProvider } from './app/i18n';
import { AppRoutes } from './app/routes';
import { SessionProvider } from './app/session';
import { StoreProvider } from './data/store';
import { theme } from './theme';

export function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <I18nProvider>
        <SessionProvider>
          <StoreProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </StoreProvider>
        </SessionProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
