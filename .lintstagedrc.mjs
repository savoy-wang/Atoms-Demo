export default {
  '*.{js,jsx,mjs,ts,tsx}': ['eslint --fix --max-warnings 0', 'prettier --write'],
  '*.{json,css,scss,md}': ['prettier --write'],
  '*.{ts,tsx}': () => 'npm run typecheck',
};
