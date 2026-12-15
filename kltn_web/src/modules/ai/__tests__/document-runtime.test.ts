import { describe, expect, it } from "vitest";
import { aiDocumentRuntimeGlobs } from "../../../../scripts/ai-document-runtime.mjs";

describe("deployable document worker dependency closure", () => {
  it("traces packaged OCR assets, transitive ESM dependencies and installed native modules", () => {
    const globs = aiDocumentRuntimeGlobs();
    expect(globs).toContain("./scripts/ai-document-*.mjs");
    for (const name of ["@tesseract.js-data/eng", "@tesseract.js-data/vie", "tesseract.js-core", "anynum", "pako", "node-fetch", "xml-naming"]) {
      expect(globs.some((glob) => glob.endsWith(`/node_modules/${name}/**/*`) || glob === `./node_modules/${name}/**/*`)).toBe(true);
    }
    expect(globs.some((glob) => glob.includes("@napi-rs/canvas-"))).toBe(true);
    expect(new Set(globs).size).toBe(globs.length);
    expect(globs.every((glob) => glob.startsWith("./") && !glob.includes("../"))).toBe(true);
  });
});
