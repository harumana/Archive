import globals from 'globals';

/**
 * Lint scope: the ES modules under src/. The generated bundle, the static host
 * copy in dist/, and the data pipeline scripts are not linted here.
 */
export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'data/**', 'browser/**'],
  },
  {
    files: ['src/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    rules: {
      // A reference with no import and no declaration is a broken module split.
      'no-undef': 'error',
      // Legacy code has plenty of intentionally unused locals; keep this advisory off.
      'no-unused-vars': 'off',
      'no-redeclare': 'error',
      'no-dupe-keys': 'error',
      'no-unreachable': 'error',
      'no-const-assign': 'error',
    },
  },
  {
    files: ['src/sw.js'],
    languageOptions: {
      globals: { ...globals.serviceworker },
    },
  },
];
