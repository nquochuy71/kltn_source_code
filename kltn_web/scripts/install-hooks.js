/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');

const hookSource = `#!/bin/sh
# Pre-push Hook to run local CI checks for Monorepo (kltn_web + kltn_mobile)

echo "=== Running local CI checks before git push ==="

# 1. Check kltn_web
echo "=== Checking kltn_web (Prisma, TypeScript, ESLint) ==="
cd kltn_web

echo "Generating Prisma Client..."
npx prisma generate
if [ $? -ne 0 ]; then
  echo "❌ Prisma Client generation failed. Push aborted."
  exit 1
fi

echo "Checking Prisma schema..."
npx prisma validate
if [ $? -ne 0 ]; then
  echo "❌ Prisma schema validation failed. Push aborted."
  exit 1
fi

echo "Checking TypeScript types in kltn_web..."
npx tsc --noEmit
if [ $? -ne 0 ]; then
  echo "❌ Web TypeScript compilation failed. Push aborted."
  exit 1
fi

echo "Running linter in kltn_web..."
npm run lint
if [ $? -ne 0 ]; then
  echo "❌ ESLint checks failed. Push aborted."
  exit 1
fi

cd ..

# 2. Check kltn_mobile
echo "=== Checking kltn_mobile (TypeScript) ==="
cd kltn_mobile

echo "Checking TypeScript types in kltn_mobile..."
npx tsc --noEmit
if [ $? -ne 0 ]; then
  echo "❌ Mobile TypeScript compilation failed. Push aborted."
  exit 1
fi

cd ..

echo "✅ All monorepo local checks passed. Proceeding with push."
exit 0
`;

let rootDir = path.join(__dirname, '..');
if (!fs.existsSync(path.join(rootDir, '.git')) && fs.existsSync(path.join(rootDir, '..', '.git'))) {
  rootDir = path.join(rootDir, '..');
}
const gitHooksDir = path.join(rootDir, '.git', 'hooks');
const prePushFile = path.join(gitHooksDir, 'pre-push');

try {
  if (fs.existsSync(gitHooksDir)) {
    fs.writeFileSync(prePushFile, hookSource, { mode: 0o755 });
    console.log('✅ Git pre-push hook installed successfully.');
  } else {
    console.warn('⚠️ .git/hooks directory not found. Skipping hook installation.');
  }
} catch (err) {
  console.error('❌ Failed to install Git hooks:', err.message);
}
