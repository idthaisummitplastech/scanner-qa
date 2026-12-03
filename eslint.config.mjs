import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    ignores: ['**/dist/**', '**/dev-dist/**', '**/node_modules/**', '**/uploads/**', 'server/scripts/**', 'client/android/**', 'client/scripts/**', 'docs/**', '.gemini/**']
  }
);
