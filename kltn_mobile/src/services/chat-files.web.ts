import type { ChatAttachmentData, ChatPickedFile } from '@/utils/types';
import { chatFileName } from '@/utils/chat';

export function chatPickedFileSize(file: ChatPickedFile) { return file.size ?? file.file?.size ?? 0; }
export function releaseChatFiles(files: ChatPickedFile[]) {
  for (const file of files) if (file.uri.startsWith('blob:')) URL.revokeObjectURL(file.uri);
}
export async function openChatAttachment(data: ChatAttachmentData) {
  const bytes = Uint8Array.from(atob(data.base64), value => value.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: data.contentType }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = chatFileName(data.name); document.body.appendChild(anchor);
  try { anchor.click(); } finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
export async function downloadChatAttachment(data: ChatAttachmentData): Promise<boolean> {
  await openChatAttachment(data);
  return false;
}
