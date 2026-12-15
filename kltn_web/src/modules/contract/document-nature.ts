export function hasSignedContractFileName(name: string): boolean {
  return /(da[-_\s]?ky|ky[-_\s]?tay|ban[-_\s]?ky|signed|scan)/i.test(name);
}
