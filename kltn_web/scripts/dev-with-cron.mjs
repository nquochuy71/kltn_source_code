import { spawn } from "node:child_process";

const forwardedArgs = process.argv.slice(2);
console.log("[DevRunner] Khởi động Next.js và Cron Worker cho môi trường local...");
const children = [
  spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "dev", ...forwardedArgs],
    { cwd: process.cwd(), env: process.env, stdio: "inherit" },
  ),
  spawn(
    process.execPath,
    ["--env-file-if-exists=.env", "scripts/cron-worker.mjs"],
    { cwd: process.cwd(), env: process.env, stdio: "inherit" },
  ),
];

let shuttingDown = false;

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
  process.exitCode = exitCode;
}

for (const child of children) {
  child.on("error", (error) => {
    console.error("[DevRunner] Không thể khởi động tiến trình:", error.message);
    shutdown(1);
  });
  child.on("exit", (code, signal) => {
    if (shuttingDown) return;
    console.error(`[DevRunner] Một tiến trình đã dừng (${signal ?? `mã ${code ?? 1}`}).`);
    shutdown(code ?? 1);
  });
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
