import fs from 'node:fs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const app = JSON.parse(fs.readFileSync(new URL('../app.json', import.meta.url), 'utf8')).expo;
const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID || app.extra?.eas?.projectId;
const file = process.env.GOOGLE_SERVICES_JSON || app.android?.googleServicesFile;
const errors = [];
if (!uuid.test(projectId || '')) errors.push('EXPO_PUBLIC_EAS_PROJECT_ID must contain the Expo/EAS project UUID.');
try {
  const url = new URL(process.env.EXPO_PUBLIC_API_BASE_URL || '');
  if (!/^https?:$/.test(url.protocol) || ['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(url.hostname)) throw new Error();
} catch { errors.push('EXPO_PUBLIC_API_BASE_URL must use a phone-accessible LAN address or HTTPS domain, not localhost.'); }
if (process.env.EAS_BUILD_PLATFORM !== 'ios' && (!file || !fs.existsSync(file))) errors.push('GOOGLE_SERVICES_JSON or android.googleServicesFile must point to the Firebase Android configuration file.');
else if (process.env.EAS_BUILD_PLATFORM !== 'ios') {
  try {
    const firebase = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!firebase.client?.some(client => client.client_info?.android_client_info?.package_name === app.android.package)) {
      errors.push(`The Firebase Android package must match ${app.android.package}.`);
    }
  } catch { errors.push('GOOGLE_SERVICES_JSON is not valid JSON.'); }
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else console.info(`Push build configuration is ready for ${app.android.package}.`);
