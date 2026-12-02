/**
 * ESLint flat config: the type-aware floor of `tbd guidelines typescript-lint-format-rules`,
 * modelled on tbd's own config. `scripts/check-eslint-contract.ts` is not needed here:
 * `npm run lint:check` runs with --max-warnings 0 and the rules below are errors.
 */

import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

const typed = (configs) =>
  configs.map((cfg) => ({
    ...cfg,
    files: ['**/*.ts'],
    languageOptions: {
      ...(cfg.languageOptions ?? {}),
      parserOptions: {
        ...(cfg.languageOptions?.parserOptions ?? {}),
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  }));

const atomicWrites = {
  name: 'node:fs',
  importNames: ['writeFile', 'writeFileSync'],
  message: 'Write files whole with writeFileAtomic (src/core/fsutil.ts).',
};

export default [
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'coverage/**',
      '.claude/**',
      '.agents/**',
      '.codex/**',
      '.tbd/**',
      'eslint.config.js',
      // Verbatim baselines, such as gui-demo's stage for the GUI same-frames check.
      'tests/fixtures/**',
    ],
  },
  js.configs.recommended,
  ...typed(tseslint.configs.strictTypeChecked),
  ...typed(tseslint.configs.stylisticTypeChecked),
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        { allowNumber: true, allowBoolean: true },
      ],
      // With noUncheckedIndexedAccess, a postfix ! after a bounds-checked index is the idiom.
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false } },
      ],
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports', disallowTypeAnnotations: true },
      ],
      '@typescript-eslint/no-import-type-side-effects': 'error',
      'no-restricted-syntax': [
        'error',
        { selector: 'TSImportType', message: 'Import the type at the top of the file instead.' },
      ],
      '@typescript-eslint/no-restricted-imports': ['error', { paths: [atomicWrites] }],
      // Terminal control sequences are what this tool reads and writes.
      'no-control-regex': 'off',
    },
  },
  {
    // The atomic writer itself, and the skill installer, which writes a staged
    // directory that is published whole by rename.
    files: ['src/core/fsutil.ts', 'src/core/skill.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': 'off' },
  },
  {
    files: ['tests/**/*.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': 'off' },
  },
  prettier,
  // eslint-config-prettier turns curly off; it is safe beside Prettier, so it comes back.
  { rules: { curly: ['error', 'all'] } },
];
