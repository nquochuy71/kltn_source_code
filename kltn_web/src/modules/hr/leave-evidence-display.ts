// Only passive document/image formats are offered for browser preview.
export function canPreviewLeaveEvidence(contentType: string) {
  return ["application/pdf", "image/png", "image/jpeg"].includes(contentType);
}
