import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'node_modules/**/*',
      'index.html',
      'admin.html',
      'data/**/*',
      'thumbs/**/*',
      'clips/**/*',
    ],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
