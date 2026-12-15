import { createECDH } from "node:crypto";

const env = process.env;
const problems = [];

function requireLength(key, length) {
  if ((env[key] ?? "").trim().length < length) problems.push(`${key} needs at least ${length} characters`);
}

function isPublicHostname(hostname) {
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(hostname) &&
    !/\.(?:localhost|local)$/i.test(hostname);
}

function isPublicHttpsOrigin(value) {
  const hostname = value.match(/^https:\/\/([a-z0-9.-]+)\/?$/i)?.[1];
  return Boolean(hostname && isPublicHostname(hostname));
}

function isMatchingVapidPair(publicKey, privateKey) {
  if (!/^[A-Za-z0-9_-]{87}$/.test(publicKey) || !/^[A-Za-z0-9_-]{43}$/.test(privateKey)) return false;
  try {
    const pair = createECDH("prime256v1");
    pair.setPrivateKey(privateKey, "base64url");
    return pair.getPublicKey().equals(Buffer.from(publicKey, "base64url"));
  } catch {
    return false;
  }
}

if (!/^[a-fA-F0-9]{32,128}$/.test(env.POSTGRES_PASSWORD ?? "")) problems.push("POSTGRES_PASSWORD must be 32–128 hex characters");
requireLength("AUTH_SECRET", 32);
requireLength("CRON_SECRET", 32);
if (env.MOBILE_JWT_SECRET) requireLength("MOBILE_JWT_SECRET", 32);
if (env.FINANCE_PAYMENT_LINK_SECRET) requireLength("FINANCE_PAYMENT_LINK_SECRET", 32);

const domain = env.PUBLIC_DOMAIN ?? "";
if (!isPublicHostname(domain)) problems.push("PUBLIC_DOMAIN must be a public hostname without a scheme");
for (const key of ["APP_URL", "NEXTAUTH_URL"]) {
  if (env[key] !== `https://${domain}`) problems.push(`${key} must be https://PUBLIC_DOMAIN`);
}
for (const key of ["GOOGLE_MOBILE_PUBLIC_ORIGIN", "FINANCE_PUBLIC_PAYMENT_ORIGIN"]) {
  if (env[key] && !isPublicHttpsOrigin(env[key])) {
    problems.push(`${key} must be a public HTTPS origin without a port or path`);
  }
}

if (env.FINANCE_PAYMENT_LINK_TTL_DAYS) {
  const days = Number(env.FINANCE_PAYMENT_LINK_TTL_DAYS);
  if (!Number.isInteger(days) || days < 1 || days > 90) problems.push("FINANCE_PAYMENT_LINK_TTL_DAYS must be an integer from 1 to 90");
}
for (const key of ["WEB_PUSH_ENABLED", "MOBILE_PUSH_ENABLED", "MISA_TEST_ENABLED", "SEPAY_TEST_ENABLED", "AWS_S3_FORCE_PATH_STYLE"]) {
  if (env[key] && !["true", "false"].includes(env[key])) problems.push(`${key} must be true or false`);
}
if (env.INTERNAL_APP_URL !== "http://127.0.0.1:3000") problems.push("Set INTERNAL_APP_URL=http://127.0.0.1:3000 in cron.env");
if (!["local", "s3"].includes(env.STORAGE_DRIVER ?? "")) problems.push("STORAGE_DRIVER must be local or s3");
if (env.STORAGE_DRIVER === "s3") {
  for (const key of ["AWS_REGION", "AWS_S3_BUCKET_NAME", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) requireLength(key, 1);
}

for (const key of ["EMAIL_SETTINGS_ENCRYPTION_KEY", "AI_SETTINGS_ENCRYPTION_KEY", "GOOGLE_OAUTH_ENCRYPTION_KEY"]) {
  const keyValue = env[key];
  if (!keyValue) console.warn(`${key} is unset; the corresponding saved integration credentials require this key`);
  else if (!/^[A-Za-z0-9+/]{43}=$/.test(keyValue)) problems.push(`${key} must encode 32 bytes in Base64`);
}
for (const [serverKey, publicKey] of [["MAX_FILE_SIZE_MB", "NEXT_PUBLIC_MAX_FILE_SIZE_MB"], ["MAX_FILES_PER_BATCH", "NEXT_PUBLIC_MAX_FILES_PER_UPLOAD"]]) {
  if (!/^[1-9]\d*$/.test(env[serverKey] ?? "") || env[serverKey] !== env[publicKey]) {
    problems.push(`${serverKey} must match the positive integer built into ${publicKey}`);
  }
}

if (Boolean(env.RESEND_API_KEY?.trim()) !== Boolean(env.RESEND_FROM_EMAIL?.trim())) {
  problems.push("Set RESEND_API_KEY and RESEND_FROM_EMAIL together, or leave both empty when using Web settings");
}
if (env.WEB_PUSH_ENABLED === "true") {
  if (!isMatchingVapidPair(env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "", env.VAPID_PRIVATE_KEY ?? "")) {
    problems.push("NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be a matching Base64URL VAPID pair");
  }
  const subject = URL.parse(env.VAPID_SUBJECT ?? "");
  if (!subject || !["https:", "mailto:"].includes(subject.protocol) || (subject.protocol === "mailto:" && !subject.pathname.includes("@"))) {
    problems.push("VAPID_SUBJECT must be a mailto: address or HTTPS URL");
  }
}
if (env.MOBILE_PUSH_ENABLED === "true" && !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(env.EXPO_PUSH_PROJECT_ID ?? "")) {
  problems.push("EXPO_PUSH_PROJECT_ID must be the UUID of the Expo EAS project");
}
if (env.MISA_TEST_ENABLED === "true") {
  for (const key of ["CLIENT_ID", "CLIENT_SECRET", "TAX_CODE", "USERNAME", "PASSWORD", "SERIES", "CERTIFICATE_SERIAL"]) requireLength(`MISA_TEST_${key}`, 1);
}
if (env.SEPAY_TEST_ENABLED === "true") {
  for (const key of ["SEPAY_TEST_BANK", "SEPAY_TEST_ACCOUNT_NUMBER"]) requireLength(key, 1);
  requireLength("SEPAY_TEST_WEBHOOK_API_KEY", 32);
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else {
  console.log("Production environment validated.");
}
