const mimeByExtension: Record<string, readonly string[]> = {
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  png: ["image/png"],
  gif: ["image/gif"],
  webp: ["image/webp"],
  pdf: ["application/pdf"],
  doc: ["application/msword"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xls: ["application/vnd.ms-excel"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ppt: ["application/vnd.ms-powerpoint"],
  pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  csv: ["text/csv", "application/csv", "application/vnd.ms-excel"],
  txt: ["text/plain"],
};

export const OFFICE_ATTACHMENT_EXTENSIONS = Object.keys(mimeByExtension);
export const OFFICE_ATTACHMENT_ACCEPT = OFFICE_ATTACHMENT_EXTENSIONS.map(extension => `.${extension}`).join(",");

export function getOfficeAttachmentExtension(fileName: string) {
  return fileName.split(".").pop()?.toLowerCase() ?? "";
}

export function isAllowedOfficeAttachment(fileName: string, contentType: string) {
  const extension = getOfficeAttachmentExtension(fileName);
  if (!Object.hasOwn(mimeByExtension, extension)) return false;

  // Một số trình duyệt/OS không nhận diện MIME của tệp Office cũ.
  return !contentType || mimeByExtension[extension].includes(contentType.toLowerCase());
}

export function getOfficeAttachmentContentType(fileName: string, contentType: string) {
  if (contentType) return contentType.toLowerCase();
  const extension = getOfficeAttachmentExtension(fileName);
  return mimeByExtension[extension]?.[0] ?? "application/octet-stream";
}
