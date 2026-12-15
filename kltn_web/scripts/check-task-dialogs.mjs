import { build } from "esbuild";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

// Real pointer-input regression: Radix dialogs must remain usable inside Sheet.
// Uses the installed browser, real React/WorkBoard/Sheet, and fake server actions.
const candidates = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].filter(Boolean);
let executable;
for (const candidate of candidates) { try { await access(candidate); executable = candidate; break; } catch { /* Try the next installed browser. */ } }
if (!executable) throw new Error("Set CHROME_PATH to an installed Chrome/Chromium browser.");

const actions = ["startTaskAction", "completeTaskAction", "waitForDocsAction", "docsReceivedAction", "markStuckAction", "revertTaskAction", "pauseTaskAction", "resumeTaskAction", "resolveStuckAction", "approveGateTaskAction", "getQcReviewSnapshotAction", "submitForReviewAction", "assignExecutor", "assignAllSteps", "addTaskDeliverableLinkAction", "toggleDeliverableFinalAction", "uploadTaskDeliverableFileAction"];
const bundle = await build({
  stdin: { contents: `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { Sheet, SheetContent, SheetTitle } from "./src/components/ui/sheet";
    import { WorkBoard } from "./src/modules/ops/components/WorkBoard";
    function Harness() {
      const [open, setOpen] = React.useState(true);
      return <Sheet open={open} onOpenChange={setOpen}><SheetContent data-testid="drawer" style={{position:"fixed",top:0,right:0,width:680,height:"100vh",background:"white",padding:20,zIndex:50}}>
        <SheetTitle>Task drawer fixture</SheetTitle>
        <WorkBoard compact meId="worker" tasks={[{id:"test-task",title:"Dialog pointer regression",phase:1,status:"IN_PROGRESS",benchmarkHours:1,actualHours:null,startedAt:null,completedAt:null,dueAt:null,executorId:"worker",executorName:"Worker"}]} />
      </SheetContent></Sheet>;
    }
    window.__calls = [];
    createRoot(document.getElementById("root")).render(<Harness />);
  `, resolveDir: process.cwd(), loader: "tsx" },
  bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"development"' },
  plugins: [{ name: "fake-server-boundary", setup(builder) {
    builder.onResolve({ filter: /^(next\/navigation|.*(?:actions|deliverables-actions))$/ }, args => ({ path: args.path, namespace: "fake-actions" }));
    builder.onLoad({ filter: /.*/, namespace: "fake-actions" }, args => ({ loader: "js", contents: args.path === "next/navigation"
      ? "export const useRouter=()=>({refresh(){}});"
      : actions.map(name => `export async function ${name}(...args){window.__calls.push({name:${JSON.stringify(name)},args});return {success:true,ok:true};}`).join("\n") }));
  } }],
});
const html = `<!doctype html><html><head><style>
  body{margin:0;font:14px Arial;background:#eee}button{min-height:32px;cursor:pointer}textarea{box-sizing:border-box;width:100%;height:90px}
  [role="dialog"]:not([data-testid="drawer"]){position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:480px;z-index:1101;background:white;padding:20px;border:1px solid #aaa}
</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`;
const server = createServer((req, res) => { res.setHeader("Content-Type", req.url === "/fixture.js" ? "text/javascript" : "text/html"); res.end(req.url === "/fixture.js" ? bundle.outputFiles[0].text : html); });
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const profile = await mkdtemp(path.join(tmpdir(), "kltn-dialog-"));
const browser = spawn(executable, ["--headless=new", "--remote-debugging-port=0", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
let socket;
try {
  const endpoint = await new Promise((resolve, reject) => {
    let stderr = "";
    const timeout = setTimeout(() => reject(new Error("Browser startup timed out")), 15000);
    browser.once("error", reject);
    browser.stderr.on("data", chunk => { stderr += chunk; const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/); if (match) { clearTimeout(timeout); resolve(match[1]); } });
  });
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener("message", event => { const message = JSON.parse(event.data); const entry = pending.get(message.id); if (!entry) return; pending.delete(message.id); if (message.error) entry.reject(new Error(JSON.stringify(message.error))); else entry.resolve(message.result); });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const until = async expression => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) { if (await evaluate(expression)) return; await new Promise(resolve => setTimeout(resolve, 30)); }
    throw new Error(`Timed out waiting for ${expression}`);
  };
  const click = async expression => {
    const point = await evaluate(`(()=>{const element=${expression};if(!element)throw Error("Missing click target");element.scrollIntoView({block:"center"});const r=element.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point }, sessionId);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 }, sessionId);
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 }, sessionId);
  };
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}` }, sessionId);
  await until(`!!document.querySelector('[aria-label="Thao tác khác"]')`);
  for (const scenario of [{ label: "Chờ tài liệu KH", action: "waitForDocsAction", note: "Missing bank statement" }, { label: "Báo vướng mắc", action: "markStuckAction", note: "Opening balance mismatch" }]) {
    await click(`document.querySelector('[aria-label="Thao tác khác"]')`);
    await click(`Array.from(document.querySelectorAll("button[role=menuitem]")).find(b=>b.textContent.includes(${JSON.stringify(scenario.label)}))`);
    await until('document.querySelectorAll("[role=dialog]").length===2');
    await click('document.querySelector("textarea")');
    assert.equal(await evaluate('!!document.querySelector("[data-testid=drawer]")'), true, "Pointer inside child modal must not dismiss drawer");
    await send("Input.insertText", { text: scenario.note }, sessionId);
    await until('Array.from(document.querySelectorAll("button")).some(b=>b.textContent.trim()==="Xác nhận lưu"&&!b.disabled)');
    await click('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==="Xác nhận lưu")');
    await until(`window.__calls.some(call=>call.name===${JSON.stringify(scenario.action)})`);
    const call = await evaluate(`window.__calls.find(call=>call.name===${JSON.stringify(scenario.action)})`);
    assert.deepEqual(call.args, ["test-task", scenario.note]);
    await until('document.querySelectorAll("[role=dialog]").length===1');
    assert.equal(await evaluate('!!document.querySelector("[data-testid=drawer]")'), true);
    console.log(`PASS: ${scenario.label} accepts real mouse input and saves without closing drawer`);
  }
} finally {
  socket?.close();
  browser.kill();
  server.close();
  // Delete only this run's explicitly validated temporary browser profile.
  if (path.dirname(profile) === tmpdir() && path.basename(profile).startsWith("kltn-dialog-")) await rm(profile, { recursive: true, force: true }).catch(() => {});
}
