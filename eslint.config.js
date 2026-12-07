// Lint rules for the whole repository.
// The engine's module boundaries (docs/ARCHITECTURE.md, section 2) are enforced here.
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { mayImport, modules } from './packages/engine/boundaries.config.js';

/** One `no-restricted-imports` block per engine module, built from the boundary table. */
function engineBoundaryRules() {
  const blocks = [];
  for (const mod of modules) {
    const allowed = mayImport[mod];
    const patterns = [];
    for (const other of modules) {
      if (other === mod) continue;
      const whole = allowed.includes(other);
      const parts = allowed.filter((a) => a.startsWith(`${other}/`)).map((a) => a.slice(other.length + 1));
      if (whole) continue;
      const message = `"${mod}" may not import from "${other}". See docs/ARCHITECTURE.md, section 2.`;
      if (parts.length === 0) {
        patterns.push({ regex: `^\\.{1,2}/(.*/)?${other}(/|$)`, message });
      } else {
        // Only some sub-folders of the other module are allowed.
        patterns.push({
          regex: `^\\.{1,2}/(.*/)?${other}(/(?!(${parts.join('|')})(/|$))|$)`,
          message: `"${mod}" may import only ${parts.map((p) => `"${other}/${p}"`).join(', ')} from "${other}".`,
        });
      }
    }
    if (patterns.length > 0) {
      blocks.push({
        files: [`packages/engine/src/${mod}/**/*.ts`],
        rules: { 'no-restricted-imports': ['error', { patterns }] },
      });
    }
  }
  return blocks;
}

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', '**/reports/**', '**/.autoexplore/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,js,mjs}'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['apps/mock-bank/src/**/*.{ts,tsx}', 'apps/control-center/src/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
  },
  ...engineBoundaryRules(),
);
