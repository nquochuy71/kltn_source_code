import { describe, expect, it } from "vitest";
import { getClipboardImageFiles } from "../clipboard";
import { isAllowedChatAttachment } from "../constants";

function clipboard(files: File[], items: Array<{ kind: string; type: string; getAsFile: () => File | null }> = files.map(file => ({ kind: "file", type: file.type, getAsFile: () => file }))) {
  return { files, items } as unknown as Pick<DataTransfer, "items" | "files">;
}

describe("chat clipboard images", () => {
  it("attaches each pasted image once even when both clipboard collections contain it", () => {
    const image = new File(["image bytes"], "screenshot.png", { type: "image/png" });
    expect(getClipboardImageFiles(clipboard([image]))).toEqual([image]);
  });

  it("leaves text and document pastes alone", () => {
    const document = new File(["document"], "report.pdf", { type: "application/pdf" });
    expect(getClipboardImageFiles(clipboard([document], [
      { kind: "string", type: "text/plain", getAsFile: () => null },
      { kind: "file", type: document.type, getAsFile: () => document },
    ]))).toEqual([]);
  });

  it("falls back to clipboard files when image items cannot produce a file", () => {
    const image = new File(["image bytes"], "screenshot.png", { type: "image/png" });
    expect(getClipboardImageFiles(clipboard([image], [
      { kind: "file", type: "image/png", getAsFile: () => null },
    ]))).toEqual([image]);
  });

  it("gives unnamed clipboard images an uploadable extension without changing their content", async () => {
    const image = new File([new Uint8Array([255, 216, 255, 217])], "blob", { type: "image/jpeg", lastModified: 123 });
    const [result] = getClipboardImageFiles(clipboard([image]));
    expect(result.name).toMatch(/^image-\d+-1\.jpg$/);
    expect(result.type).toBe("image/jpeg");
    expect(result.lastModified).toBe(123);
    expect(await result.arrayBuffer()).toEqual(await image.arrayBuffer());
    expect(isAllowedChatAttachment(result.name, result.type)).toBe(true);
  });

  it("keeps multiple image files and leaves unsupported image types for the existing validator to reject", () => {
    const png = new File(["png"], "one.png", { type: "image/png" });
    const webp = new File(["webp"], "two.webp", { type: "image/webp" });
    const svg = new File(["<svg/>"], "three.svg", { type: "image/svg+xml" });
    expect(getClipboardImageFiles(clipboard([png, webp, svg]))).toEqual([png, webp, svg]);
    expect(isAllowedChatAttachment(svg.name, svg.type)).toBe(false);
  });
});
