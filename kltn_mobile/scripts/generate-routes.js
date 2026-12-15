/* eslint-env node */
const path = require('path');
const fs = require('fs');

const mobileRoot = path.resolve(__dirname, '..');
process.chdir(mobileRoot);
process.env.EXPO_ROUTER_APP_ROOT = './src/app';

try {
  const requireFromMobile = (mod) => require(require.resolve(mod, { paths: [mobileRoot] }));
  const { requireContext } = requireFromMobile('expo-router/internal/testing');
  const { EXPO_ROUTER_CTX_IGNORE } = requireFromMobile('expo-router/_ctx-shared');
  const { getTypedRoutesDeclarationFile } = require(path.join(
    mobileRoot,
    'node_modules/expo/node_modules/@expo/cli/node_modules/@expo/router-server/build/typed-routes/generate'
  ));

  const ctx = requireContext('./src/app', true, EXPO_ROUTER_CTX_IGNORE);
  const file = getTypedRoutesDeclarationFile(ctx);
  if (file) {
    const typesDir = path.join(mobileRoot, '.expo/types');
    if (!fs.existsSync(typesDir)) {
      fs.mkdirSync(typesDir, { recursive: true });
    }
    fs.writeFileSync(path.join(typesDir, 'router.d.ts'), file, 'utf8');
    console.log('✅ Generated Expo Router typed routes (.expo/types/router.d.ts)');
  }
} catch (e) {
  console.error('Failed to generate Expo Router types:', e);
  process.exit(1);
}
