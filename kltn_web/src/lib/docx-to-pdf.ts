import "server-only";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const SOFFICE_PATHS = [
  process.env.SOFFICE_PATH,
  "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
  "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
  "/usr/bin/soffice",
  "/usr/bin/libreoffice",
  "/opt/libreoffice/program/soffice",
].filter(Boolean) as string[];

const MSWORD_PATHS = [
  process.env.MSWORD_PATH,
  "C:\\Program Files\\Microsoft Office\\root\\Office16\\WINWORD.EXE",
  "C:\\Program Files (x86)\\Microsoft Office\\root\\Office16\\WINWORD.EXE",
  "C:\\Program Files\\Microsoft Office\\Office16\\WINWORD.EXE",
  "C:\\Program Files (x86)\\Microsoft Office\\Office16\\WINWORD.EXE",
  "C:\\Program Files\\Microsoft Office\\Office15\\WINWORD.EXE",
  "C:\\Program Files (x86)\\Microsoft Office\\Office15\\WINWORD.EXE",
  "C:\\Program Files\\Microsoft Office\\Office14\\WINWORD.EXE",
  "C:\\Program Files (x86)\\Microsoft Office\\Office14\\WINWORD.EXE",
].filter(Boolean) as string[];

const CONVERT_TIMEOUT_MS = 90_000;

// Word/LibreOffice chỉ ổn định khi chuyển đổi tuần tự: chạy song song (preview, retry, nhiều tab)
// làm các tiến trình tranh nhau một instance Word và treo tới timeout.
let convertQueue: Promise<unknown> = Promise.resolve();
function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = convertQueue.then(task, task);
  convertQueue = run.catch(() => undefined);
  return run;
}

function killTree(pid: number | undefined) {
  if (!pid) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      process.kill(pid, "SIGKILL");
    }
  } catch {}
}

// ---------------------------------------------------------------------------
// Word worker chạy sẵn: khởi động Word (COM) là phần tốn thời gian nhất (vài giây tới chục giây).
// Giữ một tiến trình PowerShell + Word sống lâu, mỗi lần chỉ Open → Export → Close.
// ---------------------------------------------------------------------------
const WORKER_START_TIMEOUT_MS = 60_000;
const WORKER_IDLE_MS = 10 * 60_000;

const WORKER_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$before = @(Get-Process WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try { $word.AutomationSecurity = 3 } catch {}
try { $word.Options.UpdateLinksAtOpen = $false } catch {}
$mine = Get-Process WINWORD -ErrorAction SilentlyContinue | Where-Object { $before -notcontains $_.Id } | Select-Object -First 1
$minePid = 0
if ($mine) { $minePid = $mine.Id }
$missing = [Type]::Missing
[Console]::Out.WriteLine("READY $minePid")
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line -or $line -eq 'QUIT') { break }
  $parts = $line.Split("\`t")
  $doc = $null
  try {
    $doc = $word.Documents.Open($parts[0], $false, $true, $false, $missing, $missing, $missing, $missing, $missing, $missing, $missing, $false)
    $doc.ExportAsFixedFormat($parts[1], 17)
    [Console]::Out.WriteLine('OK')
  } catch {
    $msg = ($_.Exception.Message -replace '[\\r\\n]+', ' ')
    [Console]::Out.WriteLine("ERR $msg")
  } finally {
    if ($doc) { try { $doc.Close([ref]0) } catch {} }
  }
  [Console]::Out.Flush()
}
try { $word.Quit() } catch {}
`;

type WordWorker = {
  child: ChildProcess;
  wordPid: number;
  ready: Promise<void>;
  waiter: ((line: string) => void) | null;
  idleTimer: NodeJS.Timeout | null;
  dead: boolean;
};

const workerHolder = globalThis as unknown as { __kltnWordWorker?: WordWorker | null };

function disposeWorker(w: WordWorker) {
  if (w.dead) return;
  w.dead = true;
  if (w.idleTimer) clearTimeout(w.idleTimer);
  killTree(w.child.pid);
  killTree(w.wordPid || undefined);
  if (workerHolder.__kltnWordWorker === w) workerHolder.__kltnWordWorker = null;
}

async function startWordWorker(): Promise<WordWorker> {
  const dir = path.join(os.tmpdir(), "kltn-word-worker");
  await mkdir(dir, { recursive: true });
  const scriptPath = path.join(dir, `worker-${process.pid}.ps1`);
  await writeFile(scriptPath, WORKER_SCRIPT, "utf8");

  const child = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
    { stdio: ["pipe", "pipe", "pipe"], windowsHide: true }
  );

  let resolveReady!: () => void;
  let rejectReady!: (e: Error) => void;
  const ready = new Promise<void>((res, rej) => {
    resolveReady = res;
    rejectReady = rej;
  });
  ready.catch(() => {});

  const w: WordWorker = { child, wordPid: 0, ready, waiter: null, idleTimer: null, dead: false };
  let stderr = "";
  let buf = "";
  let isReady = false;

  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    buf += chunk;
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      if (!isReady && line.startsWith("READY")) {
        isReady = true;
        w.wordPid = Number.parseInt(line.split(" ")[1] ?? "", 10) || 0;
        resolveReady();
      } else if (w.waiter) {
        const cb = w.waiter;
        w.waiter = null;
        cb(line);
      }
    }
  });
  child.stderr?.on("data", (d) => {
    if (stderr.length < 2000) stderr += String(d);
  });
  child.on("error", (e) => rejectReady(e));
  child.on("close", (code) => {
    const err = new Error(`Word worker dừng (mã ${code}): ${stderr.trim().slice(0, 300)}`);
    rejectReady(err);
    if (w.waiter) {
      const cb = w.waiter;
      w.waiter = null;
      cb(`ERR ${err.message}`);
    }
    w.dead = true;
    if (w.idleTimer) clearTimeout(w.idleTimer);
    if (workerHolder.__kltnWordWorker === w) workerHolder.__kltnWordWorker = null;
  });

  return w;
}

async function getWordWorker(): Promise<WordWorker> {
  let w = workerHolder.__kltnWordWorker;
  if (!w || w.dead) {
    w = await startWordWorker();
    workerHolder.__kltnWordWorker = w;
    process.once("exit", () => disposeWorker(w!));
  }
  const startTimer = setTimeout(() => disposeWorker(w!), WORKER_START_TIMEOUT_MS);
  try {
    await w.ready;
  } finally {
    clearTimeout(startTimer);
  }
  return w;
}

class WordTimeoutError extends Error {}

async function convertViaWordWorker(srcPath: string, dstPath: string): Promise<void> {
  const w = await getWordWorker();
  if (w.idleTimer) clearTimeout(w.idleTimer);

  const reply = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      w.waiter = null;
      disposeWorker(w);
      reject(new WordTimeoutError("Chuyển đổi .docx sang PDF quá thời gian (Word COM timeout)."));
    }, CONVERT_TIMEOUT_MS);
    w.waiter = (line) => {
      clearTimeout(timer);
      resolve(line);
    };
    w.child.stdin?.write(`${srcPath}\t${dstPath}\n`, (err) => {
      if (err) {
        clearTimeout(timer);
        w.waiter = null;
        reject(err);
      }
    });
  });

  if (!w.dead) {
    w.idleTimer = setTimeout(() => {
      try {
        w.child.stdin?.write("QUIT\n");
      } catch {}
      setTimeout(() => disposeWorker(w), 5_000);
    }, WORKER_IDLE_MS);
    w.idleTimer.unref?.();
  }

  if (reply.startsWith("ERR")) throw new Error(`Word COM: ${reply.slice(4).slice(0, 300)}`);
}

/** Khởi động sẵn Word (gọi nền, bỏ qua lỗi) để lần xem đầu tiên không phải chờ khởi động. */
export function warmUpDocxToPdf(): void {
  if (sofficePath() || !isWordAvailable()) return;
  void runExclusive(() => getWordWorker()).catch(() => {});
}

export function sofficePath(): string | null {
  for (const p of SOFFICE_PATHS) {
    if (existsSync(p)) return p;
  }
  return null;
}

export function isWordAvailable(): boolean {
  if (process.platform !== "win32") return false;
  return MSWORD_PATHS.some((p) => existsSync(p));
}

export function isDocxToPdfAvailable(): boolean {
  return sofficePath() !== null || isWordAvailable();
}

async function convertViaSoffice(soffice: string, srcPath: string, dir: string): Promise<void> {
  const profile = `file:///${path.join(dir, "profile").replace(/\\/g, "/")}`;

  return new Promise<void>((resolve, reject) => {
    const child = spawn(
      soffice,
      [
        "--headless",
        "--norestore",
        "--convert-to",
        "pdf:writer_pdf_Export",
        "--outdir",
        dir,
        `-env:UserInstallation=${profile}`,
        srcPath,
      ],
      { stdio: "ignore" }
    );

    const timer = setTimeout(() => {
      killTree(child.pid);
      reject(new Error("Chuyển đổi .docx sang PDF quá thời gian (soffice timeout)."));
    }, CONVERT_TIMEOUT_MS);

    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`soffice kết thúc với mã lỗi ${code}`));
    });
  });
}

async function convertViaWordCom(srcPath: string, dstPath: string, dir: string): Promise<void> {
  const scriptPath = path.join(dir, "convert_word.ps1");
  const pidPath = path.join(dir, "word.pid");
  const psScript = `
param([string]$src, [string]$dst, [string]$pidFile)
$ErrorActionPreference = 'Stop'
$word = $null
$doc = $null
$before = @(Get-Process WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
try {
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  try { $word.AutomationSecurity = 3 } catch {}
  try { $word.Options.UpdateLinksAtOpen = $false } catch {}
  $mine = Get-Process WINWORD -ErrorAction SilentlyContinue | Where-Object { $before -notcontains $_.Id } | Select-Object -First 1
  if ($mine) { Set-Content -Path $pidFile -Value $mine.Id }
  $missing = [Type]::Missing
  $doc = $word.Documents.Open($src, $false, $true, $false, $missing, $missing, $missing, $missing, $missing, $missing, $missing, $false)
  $doc.ExportAsFixedFormat($dst, 17)
} finally {
  if ($doc) {
    try { $doc.Close([ref]0) } catch {}
    try { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($doc) | Out-Null } catch {}
  }
  if ($word) {
    try { $word.Quit() } catch {}
    try { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null } catch {}
  }
  [System.GC]::Collect()
  [System.GC]::WaitForPendingFinalizers()
}
`;
  await writeFile(scriptPath, psScript, "utf8");

  return new Promise<void>((resolve, reject) => {
    const child = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        scriptPath,
        srcPath,
        dstPath,
        pidPath,
      ],
      { stdio: ["ignore", "ignore", "pipe"] }
    );

    let stderr = "";
    child.stderr?.on("data", (d) => {
      if (stderr.length < 2000) stderr += String(d);
    });

    const timer = setTimeout(() => {
      killTree(child.pid);
      // Dọn instance WINWORD do chính tiến trình này mở, tránh treo dồn cho lần sau.
      readFile(pidPath, "utf8")
        .then((t) => killTree(Number.parseInt(t.trim(), 10) || undefined))
        .catch(() => {});
      reject(new Error("Chuyển đổi .docx sang PDF quá thời gian (Word COM timeout)."));
    }, CONVERT_TIMEOUT_MS);

    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`PowerShell Word COM kết thúc với mã lỗi ${code}: ${stderr.trim().slice(0, 300)}`));
    });
  });
}

export function convertDocxToPdf(buf: Buffer): Promise<Buffer> {
  return runExclusive(() => convertDocxToPdfNow(buf));
}

async function convertDocxToPdfNow(buf: Buffer): Promise<Buffer> {
  const soffice = sofficePath();
  const wordAvailable = isWordAvailable();

  if (!soffice && !wordAvailable) {
    throw new Error(
      "Chưa cài đặt LibreOffice hoặc Microsoft Word trên máy chủ — không thể chuyển .docx sang PDF."
    );
  }

  const dir = await mkdtemp(path.join(os.tmpdir(), "kltn-docx-"));
  const srcPath = path.join(dir, "in.docx");

  try {
    await writeFile(srcPath, buf);

    if (soffice) {
      await convertViaSoffice(soffice, srcPath, dir);
    } else {
      const dstPath = path.join(dir, "out.pdf");
      try {
        await convertViaWordWorker(srcPath, dstPath);
      } catch (e) {
        // Timeout: không thử lại (sẽ chờ thêm). Lỗi khác (worker không khởi động được...): thử cách one-shot.
        if (e instanceof WordTimeoutError) throw e;
        await convertViaWordCom(srcPath, dstPath, dir);
      }
    }

    const files = await readdir(dir);
    const pdfName = files.find((f) => f.toLowerCase().endsWith(".pdf"));
    if (!pdfName) throw new Error("Không tạo được file PDF đầu ra.");
    const out = await readFile(path.join(dir, pdfName));
    if (out.length < 5 || out.subarray(0, 5).toString("latin1") !== "%PDF-") {
      throw new Error("File PDF sinh ra không hợp lệ.");
    }
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

