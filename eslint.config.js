import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // tmp/ is a developer's own scratch folder (it is in .gitignore), not part of the project.
  { ignores: ['**/dist/**', '**/node_modules/**', 'tmp/**', 'apps/api/src/generated/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['**/*.ts', '**/*.tsx'], rules: { '@typescript-eslint/consistent-type-imports': 'error' } },
  // Node scripts and tests run outside the browser, so Node's globals are expected there.
  { files: ['**/*.mjs', 'tests/**/*.ts'], languageOptions: { globals: { process: 'readonly', console: 'readonly', fetch: 'readonly', FormData: 'readonly', Blob: 'readonly', Headers: 'readonly', Buffer: 'readonly', URL: 'readonly', setTimeout: 'readonly' } } },
  // The browser test passes functions to Playwright that run inside the page, where these exist.
  { files: ['tests/e2e/**/*.mjs'], languageOptions: { globals: { window: 'readonly', document: 'readonly', getComputedStyle: 'readonly' } } },
  // A test client needs `any` to read arbitrary JSON bodies.
  { files: ['tests/**/*.ts'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
);
