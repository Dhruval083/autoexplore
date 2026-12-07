import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The sample bank always runs on http://localhost:3000, like the real app's local build.
// Browser console output stays in the browser: one white page fails on purpose, and its error
// should not fill the terminal.
export default defineConfig({
  plugins: [react()],
  server: { port: 3000, strictPort: true, forwardConsole: false },
  preview: { port: 3000, strictPort: true },
});
