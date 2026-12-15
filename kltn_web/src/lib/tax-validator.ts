export const VIETNAM_TAX_CODE_REGEX = /^(?:\d{10}|\d{12}|\d{13}|\d{10}-\d{3})$/;

export function normalizeTaxCode(value: string) {
  const code = value.trim();
  return /^\d{13}$/.test(code) ? code.slice(0, 10) + "-" + code.slice(10) : code;
}

export function taxCodeVariants(value: string) {
  const code = normalizeTaxCode(value);
  return [...new Set([code, code.replace("-", "")])];
}
