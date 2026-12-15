import { isAllowedChatAttachment } from "./constants";

const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp",
};

export function getClipboardImageFiles(clipboard: Pick<DataTransfer, "items" | "files">): File[] {
  const itemFiles = Array.from(clipboard.items)
    .filter(item => item.kind === "file" && item.type.startsWith("image/"))
    .map(item => item.getAsFile())
    .filter((file): file is File => file !== null);
  // Browsers expose the same image in items and files. Use one source so a
  // single paste cannot attach the same image twice.
  const files = itemFiles.length ? itemFiles : Array.from(clipboard.files);
  return files.filter(file => file.type.startsWith("image/")).map((file, index) => {
    const extension = IMAGE_EXTENSIONS[file.type.toLowerCase()];
    if (!extension || isAllowedChatAttachment(file.name, file.type)) return file;
    return new File([file], `image-${Date.now()}-${index + 1}.${extension}`, {
      type: file.type, lastModified: file.lastModified,
    });
  });
}
