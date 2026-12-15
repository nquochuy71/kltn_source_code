// Build-time dependency closure for the plain Node child, including nested versions
// and installed platform-specific optional native packages. Never execute packages.
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

export function aiDocumentRuntimeGlobs(projectRoot = process.cwd()) {
  const roots = ["pdf-parse", "@napi-rs/canvas", "tesseract.js", "@tesseract.js-data/eng", "@tesseract.js-data/vie", "pizzip", "fast-xml-parser", "xlsx"];
  const directories = new Set();
  const visit = (name, parentManifest, optional = false) => {
    // Locate manifests via Node's module search paths rather than require.resolve(name):
    // some ESM-only packages deliberately have no 'require' export condition.
    const search = createRequire(parentManifest).resolve.paths(name) ?? [];
    const directory = search.map((base) => path.join(base, name)).find((candidate) => existsSync(path.join(candidate, "package.json")));
    if (!directory) {
      if (optional) return;
      throw new Error(`Cannot locate worker dependency ${name}`);
    }
    const manifest = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));
    if (directories.has(directory)) return;
    directories.add(directory);
    const manifestPath = path.join(directory, "package.json");
    const optionalNames = Object.keys(manifest.optionalDependencies ?? {});
    for (const dependency of Object.keys(manifest.dependencies ?? {})) visit(dependency, manifestPath, optionalNames.includes(dependency));
    for (const dependency of optionalNames) visit(dependency, manifestPath, true);
  };
  for (const name of roots) visit(name, path.join(projectRoot, "package.json"));
  return ["./scripts/ai-document-*.mjs", ...[...directories].map((directory) => `./${path.relative(projectRoot, directory).replaceAll("\\", "/")}/**/*`)];
}
