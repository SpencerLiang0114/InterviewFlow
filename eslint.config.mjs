import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ['src/{components,hooks,lib,modules}/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(@/|(\\.\\./)+)app(/|$)',
              message: 'Import shared actions and data from the feature module that owns them.',
            },
          ],
        },
      ],
    },
  },
  // React Compiler is not enabled; RHF and TanStack manage their own subscriptions.
  {
    files: ['src/components/application-form.tsx', 'src/components/application-table.tsx'],
    rules: { 'react-hooks/incompatible-library': 'off' },
  },
  globalIgnores([
    '.next/**',
    'next-env.d.ts',
    'src/lib/database.types.ts',
    'test-results/**',
    'playwright-report/**',
  ]),
]);
