import "server-only";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type {
  SaveFileOptions,
  PresignedDownloadOptions,
  PresignedUploadOptions,
} from "./types";

let s3ClientInstance: S3Client | null = null;

export function getS3BucketName(): string {
  const bucket = process.env.AWS_S3_BUCKET_NAME;
  if (!bucket) {
    throw new Error(
      "Cấu hình AWS_S3_BUCKET_NAME chưa được thiết lập trong biến môi trường (.env)."
    );
  }
  return bucket;
}

export function getS3Client(): S3Client {
  if (s3ClientInstance) return s3ClientInstance;

  const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
  const region = process.env.AWS_REGION || "ap-southeast-1";

  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      "Thiếu thông tin xác thực AWS S3 (AWS_ACCESS_KEY_ID hoặc AWS_SECRET_ACCESS_KEY)."
    );
  }

  s3ClientInstance = new S3Client({
    region,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
    endpoint: process.env.AWS_S3_ENDPOINT || undefined,
    forcePathStyle: process.env.AWS_S3_FORCE_PATH_STYLE === "true",
  });

  return s3ClientInstance;
}

/**
 * Hàm phục vụ cho unit testing để reset singleton client
 */
export function _resetS3Client(): void {
  if (s3ClientInstance) {
    s3ClientInstance.destroy();
    s3ClientInstance = null;
  }
}

export async function saveFileS3(
  buffer: Buffer,
  storageKey: string,
  options?: SaveFileOptions
): Promise<void> {
  const client = getS3Client();
  const bucket = getS3BucketName();

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: storageKey,
    Body: buffer,
    ContentType: options?.contentType || "application/octet-stream",
    Metadata: options?.metadata,
  });

  await client.send(command);
}

export async function loadFileS3(storageKey: string, options?: { signal?: AbortSignal }): Promise<Buffer> {
  const signal = options?.signal;
  signal?.throwIfAborted();
  const client = getS3Client();
  const bucket = getS3BucketName();

  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: storageKey,
  });

  const response = await client.send(command, { abortSignal: signal });
  if (!response.Body) {
    throw new Error(`Tệp tin ${storageKey} trên S3 có nội dung rỗng.`);
  }

  const body = response.Body;
  const webReader: { current: ReadableStreamDefaultReader<Uint8Array> | null } = { current: null };
  const stopBody = () => {
    // Node HTTP responses are Readable/IncomingMessage. Closing that stream
    // aborts the actual transfer, not merely the caller's waiting promise.
    if ("destroy" in body && typeof body.destroy === "function") body.destroy();
    else if (webReader.current) void webReader.current.cancel().catch(() => undefined);
    else if ("cancel" in body && typeof body.cancel === "function") void body.cancel().catch(() => undefined);
  };
  if (signal?.aborted) { stopBody(); signal.throwIfAborted(); }
  let rejectCancellation: ((reason: unknown) => void) | undefined;
  const abort = () => {
    stopBody();
    rejectCancellation?.(signal?.reason ?? new DOMException("Download aborted", "AbortError"));
  };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const readBytes = async (): Promise<Uint8Array> => {
      if (signal && "getReader" in body && typeof body.getReader === "function") {
        // Fetch-based handlers return a Web stream; own its reader so abort
        // can cancel even while the stream is locked during consumption.
        webReader.current = body.getReader();
        const chunks: Uint8Array[] = [];
        while (true) {
          const { value, done } = await webReader.current!.read();
          signal.throwIfAborted();
          if (done) break;
          chunks.push(value);
        }
        return Buffer.concat(chunks);
      }
      return body.transformToByteArray();
    };
    const cancelled = signal ? new Promise<never>((_resolve, reject) => { rejectCancellation = reject; }) : null;
    const bytes = await (cancelled ? Promise.race([readBytes(), cancelled]) : readBytes());
    signal?.throwIfAborted();
    return Buffer.from(bytes);
  } finally {
    signal?.removeEventListener("abort", abort);
    webReader.current?.releaseLock();
  }
}

export async function deleteFileS3(storageKey: string): Promise<void> {
  const client = getS3Client();
  const bucket = getS3BucketName();

  const command = new DeleteObjectCommand({
    Bucket: bucket,
    Key: storageKey,
  });

  await client.send(command);
}

export async function fileExistsS3(storageKey: string): Promise<boolean> {
  const client = getS3Client();
  const bucket = getS3BucketName();

  try {
    const command = new HeadObjectCommand({
      Bucket: bucket,
      Key: storageKey,
    });
    await client.send(command);
    return true;
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      ("name" in err || "$metadata" in err)
    ) {
      const errorObj = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (
        errorObj.name === "NotFound" ||
        errorObj.name === "NoSuchKey" ||
        errorObj.$metadata?.httpStatusCode === 404
      ) {
        return false;
      }
    }
    throw err;
  }
}

export async function streamFileS3(storageKey: string): Promise<ReadableStream<Uint8Array>> {
  const response = await getS3Client().send(new GetObjectCommand({ Bucket: getS3BucketName(), Key: storageKey }));
  if (!response.Body) throw new Error(`Tệp tin ${storageKey} trên S3 có nội dung rỗng.`);
  return response.Body.transformToWebStream();
}

export async function getPresignedDownloadUrlS3(
  storageKey: string,
  options?: PresignedDownloadOptions
): Promise<string> {
  const client = getS3Client();
  const bucket = getS3BucketName();

  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: storageKey,
    ResponseContentDisposition: options?.downloadFilename
      ? `attachment; filename="${encodeURIComponent(options.downloadFilename)}"`
      : undefined,
  });

  return getSignedUrl(client, command, {
    expiresIn: options?.expiresInSeconds ?? 3600, // Mặc định 1 giờ
  });
}

export async function getPresignedUploadUrlS3(
  storageKey: string,
  contentType: string,
  options?: PresignedUploadOptions
): Promise<string> {
  const client = getS3Client();
  const bucket = getS3BucketName();

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: storageKey,
    ContentType: contentType,
    Metadata: options?.metadata,
  });

  return getSignedUrl(client, command, {
    expiresIn: options?.expiresInSeconds ?? 900, // Mặc định 15 phút
  });
}
