export function encodeBytes(bytes: Uint8Array) {
  const parts: string[] = [];
  const chunkSize = 12_288;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))));
  }
  return parts.join('');
}
