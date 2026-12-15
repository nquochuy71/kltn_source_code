import { mobileOptions } from "@/lib/mobile-auth";

export function contractFile(bytes: Buffer, name: string, contentType: string) {
  const headers = new Headers(mobileOptions().headers);
  const safeName = name.toWellFormed().replace(/[\r\n/\\]/g, "_");
  headers.set("Content-Type", /^[\w.+-]+\/[\w.+-]+$/.test(contentType) ? contentType : "application/octet-stream");
  headers.set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(safeName).replace(/'/g, "%27")}`);
  headers.set("Access-Control-Expose-Headers", "Content-Disposition");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(new Uint8Array(bytes), { headers });
}
