import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import { chatFileName } from '@/utils/chat';
import type { ChatAttachmentData, ChatPickedFile } from '@/utils/types';

export function chatPickedFileSize(file: ChatPickedFile) { return file.size ?? new File(file.uri).size; }
export function releaseChatFiles(files: ChatPickedFile[]) {
  for (const asset of files) {
    if (!asset.uri.startsWith(Paths.cache.uri)) continue;
    try { const file = new File(asset.uri); if (file.exists) file.delete(); } catch { /* The OS may have evicted this cache file. */ }
  }
}
export async function openChatAttachment(data: ChatAttachmentData) {
  if (!await Sharing.isAvailableAsync()) throw new Error('Thiết bị chưa hỗ trợ mở hoặc chia sẻ tệp.');
  const directory = new Directory(Paths.cache, `chat-download-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  directory.create();
  try {
    const name = savedFileName(data.name);
    const file = new File(directory, name); file.create();
    file.write(data.base64, { encoding: 'base64' });
    await Sharing.shareAsync(file.uri, { mimeType: data.contentType, dialogTitle: 'Mở hoặc lưu tệp' });
  } finally { if (directory.exists) directory.delete(); }
}

function savedFileName(value: string) {
  const name = chatFileName(value).replace(/^\.+$/, 'attachment');
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : '';
  const stem = Array.from(extension ? name.slice(0, dot) : name);
  // Stay below common filesystem limits measured in UTF-8 bytes, retaining the extension.
  while (stem.length && encodeURIComponent(stem.join('') + extension).replace(/%[0-9a-f]{2}/gi, 'x').length > 200) stem.pop();
  return stem.join('') + extension || 'attachment';
}

export async function downloadChatAttachment(data: ChatAttachmentData): Promise<boolean> {
  // iOS exposes Save to Files through its system share sheet.
  if (Platform.OS !== 'android') { await openChatAttachment(data); return false; }
  let directory: Directory;
  try { directory = await Directory.pickDirectoryAsync(); }
  catch (error) {
    if (error instanceof Error && (error.message.includes('picker was cancelled') ||
      ('code' in error && error.code === 'ERR_PICKER_CANCELLED'))) return false;
    throw new Error('Không thể chọn thư mục lưu tệp. Vui lòng thử lại.');
  }
  const file = directory.createFile(savedFileName(data.name), data.contentType);
  try { file.write(data.base64, { encoding: 'base64' }); }
  catch {
    try { if (file.exists) file.delete(); } catch { /* Keep the original write error. */ }
    throw new Error('Không thể lưu tệp vào thư mục đã chọn. Vui lòng chọn thư mục khác.');
  }
  return true;
}
