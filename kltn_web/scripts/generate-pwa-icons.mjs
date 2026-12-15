import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
const root = new URL("../", import.meta.url);
GlobalFonts.registerFromPath(fileURLToPath(new URL("public/fonts/noto-sans/NotoSans-Bold.ttf", root)), "PwaBrand");
const dir = new URL("public/icons/", root);
await mkdir(dir, { recursive: true });
for (const [name, size, maskable] of [["icon-192x192.png", 192, false], ["icon-512x512.png", 512, false], ["icon-maskable-512x512.png", 512, true], ["apple-touch-icon.png", 180, true]]) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, size, size);
  // Static installation identity matches the default brand; runtime UI retains dynamic theme tokens.
  gradient.addColorStop(0, "#6F4E37"); gradient.addColorStop(1, "#5C402D");
  ctx.fillStyle = gradient;
  if (maskable) ctx.fillRect(0, 0, size, size);
  else { ctx.beginPath(); ctx.roundRect(0, 0, size, size, size * .2); ctx.fill(); }
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "white";
  ctx.font = `bold ${size * .18}px PwaBrand`;
  ctx.fillText("KLTN", size / 2, size * .43);
  ctx.globalAlpha = .8; ctx.font = `bold ${size * .105}px PwaBrand`;
  ctx.fillText("ERP", size / 2, size * .62);
  await writeFile(new URL(name, dir), canvas.toBuffer("image/png"));
}
