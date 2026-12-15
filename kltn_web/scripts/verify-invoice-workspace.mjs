// Local browser QA with fake fixtures and mocked server actions; no database writes.
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const output = await mkdtemp(join(tmpdir(), "kltn-invoice-ux-"));
const fixture = { invoice: null, company: { name: "CÔNG TY DỊCH VỤ MINH HỌA", address: "Địa chỉ kiểm thử", phone: "" }, actor: { id: "tester", name: "Người lập thử", email: "test@example.invalid" }, creator: { id: "tester", name: "Người lập thử", email: "test@example.invalid" }, customers: [{ id: "customer-test", name: "Khách hàng kiểm thử", taxCode: "0310000000", address: "Địa chỉ minh họa" }], canWrite: true, canPay: true, today: "2026-10-11" };
fixture.customers.push({ id: "other-customer-test", name: "Khách hàng thứ hai", taxCode: "0320000000", address: "Địa chỉ khách hàng thứ hai" });
const postedFixture = { ...fixture, invoice: { id: "invoice-test", customerId: "customer-test", contractId: null, number: "INV-2026-000001", status: "SENT", amount: "5400000", paidAmount: "0", issueDate: "2026-10-11", dueDate: "2026-10-26", period: "2026-10", vatPercent: 8, isOpening: false, currency: "VND", note: "", referenceCode: "", createdAt: "2026-10-11T00:00:00Z", customer: fixture.customers[0], vatDemo: { id: "doc-test", number: "INV-2026-000001", createdById: "tester", snapshot: { version: 1, mode: "DEMO", seller: { name: fixture.company.name, taxCode: "0300000000", address: fixture.company.address, phone: "", bankAccount: "" }, buyer: { ...fixture.customers[0] }, receivableNumber: "INV-2026-000001", period: "2026-10", issueDate: "2026-10-11", paymentMethod: "CK", description: "Dịch vụ kiểm thử kỳ 10/2026", vatPercent: 8, net: "5000000", vat: "400000", gross: "5400000", amountInWords: "Năm triệu bốn trăm nghìn đồng" } } } };
const mocks = {
  "next/navigation": "export const useRouter=()=>({push:(url)=>window.lastNavigation=url,replace:()=>{},refresh:()=>{}});",
  "next/link": "import React from 'react';export default function Link({children,...props}){return React.createElement('a',props,children)}",
  "@/components/common/ConfirmProvider": "export const useConfirm=()=>async()=>true;",
  "@/modules/finance/invoice-workspace-actions": "export const getInvoicePricingOptionsAction=async(id)=>({success:true,data:[id==='other-customer-test'?{id:'other-contract',contractId:'other-contract',label:'HD khách thứ hai',description:'Dịch vụ khách thứ hai',netAmount:'7000000',vatPercent:10}:{id:'contract-test',contractId:'contract-test',label:'HD kiểm thử',description:'Dịch vụ thử kỳ 10/2026',netAmount:'5000000',vatPercent:8}]});export const saveWorkspaceDraftAction=async(fields)=>{window.lastSaved=fields;return {success:true}};export const getInvoiceWorkspaceAction=async()=>({success:false});",
  "@/modules/finance/invoice-workflow-actions": "export const confirmInvoiceAction=async()=>({success:false,error:'Mock only'});export const resetInvoiceToDraftAction=async()=>{window.resetCalls=(window.resetCalls||0)+1;return {success:true,data:{invoiceId:'invoice-test',alreadyDraft:false}}};",
  "@/modules/finance/actions": "export const getInvoicesAction=async()=>({success:true,data:{items:[],pagination:{total:0}}});export const getCustomersListAction=async()=>({success:true,data:[]});export const getCustomerUnpaidInvoicesAction=async()=>({success:true,data:[]});export const generateInvoicesAction=async()=>({success:false});export const recordPaymentAction=async()=>({success:false});",
  "@/modules/finance/bank-transfer-actions": "export const createInvoicePaymentRequestAction=async()=>({success:false});export const getInvoiceTransferStatusAction=async()=>({success:false});",
  "@/modules/finance/misa-actions": `export const getMisaInvoiceAction=async()=>({success:true,data:{ready:true,series:'1K26TYY',issue:window.misaIssue||null}});export const checkMisaSetupAction=async()=>({success:true,data:{sellerName:'MISA SANDBOX',templateName:'GTGT TEST',series:'1K26TYY'}});export const previewMisaInvoiceAction=async()=>{window.misaPreviewCalls=(window.misaPreviewCalls||0)+1;return {success:true,data:{previewUrl:location.origin+'/mock-misa-preview',refId:'7d0f5713-e1f6-41ec-95b1-1a3cb0de1379',payloadHash:'${"a".repeat(64)}',sellerName:'MISA SANDBOX',series:'1K26TYY'}}};export const publishMisaInvoiceAction=async()=>{window.misaPublishCalls=(window.misaPublishCalls||0)+1;window.misaIssue={status:'ISSUED',attemptedAt:'2026-10-16',series:'1K26TYY',invoiceNo:'00000001',transactionId:'MOCK-ONLY',sendTaxStatus:null};return {success:true,data:window.misaIssue}};export const syncMisaInvoiceAction=async()=>({success:true,data:window.misaIssue});`,
  "@prisma/client": "export const PaymentChannel={CASH:'CASH',BANK_TRANSFER:'BANK_TRANSFER'};export const PaymentLedgerKind={PAYMENT:'PAYMENT',PREPAID:'PREPAID'};export const InvoiceStatus={DRAFT:'DRAFT',SENT:'SENT',PAID:'PAID',PARTIAL:'PARTIAL',OVERDUE:'OVERDUE'};export const CustomerType={DOANH_NGHIEP:'DOANH_NGHIEP',HO_KINH_DOANH:'HO_KINH_DOANH'};",
};
await build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {InvoiceWorkspace} from '@/app/(dashboard)/finance/components/InvoiceWorkspace';window.pdfCount=0;const original=URL.createObjectURL.bind(URL);URL.createObjectURL=(blob)=>{window.pdfCount++;return original(blob)};const data=new URLSearchParams(location.search).has('posted')?${JSON.stringify(postedFixture)}:${JSON.stringify(fixture)};createRoot(document.getElementById('root')).render(React.createElement(InvoiceWorkspace,{data}));`, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, platform: "browser", format: "esm", outfile: join(output, "app.js"), define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "qa-mocks", setup(context) { context.onResolve({ filter: /^(next\/navigation|next\/link|@\/components\/common\/ConfirmProvider|@\/modules\/finance\/(invoice-workspace-actions|invoice-workflow-actions|misa-actions|bank-transfer-actions|actions)|@prisma\/client)$/ }, args => ({ path: args.path, namespace: "mock" })); context.onLoad({ filter: /.*/, namespace: "mock" }, args => ({ contents: mocks[args.path], loader: "jsx", resolveDir: process.cwd() })); } }] });
const css = await postcss([tailwind({ base: process.cwd() })]).process(await readFile("src/app/globals.css", "utf8"), { from: resolve("src/app/globals.css") });
await writeFile(join(output, "app.css"), css.css);
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://127.0.0.1");
    if (url.pathname.startsWith("/fonts/noto-sans/") && ["NotoSans-Regular.ttf", "NotoSans-Bold.ttf"].includes(url.pathname.split("/").pop())) { response.setHeader("Content-Type", "font/ttf"); response.end(await readFile(join(process.cwd(), "public", url.pathname))); }
    else if (["/app.js", "/app.css"].includes(url.pathname)) { response.setHeader("Content-Type", url.pathname.endsWith(".js") ? "text/javascript" : "text/css"); response.end(await readFile(join(output, url.pathname))); }
    else { response.setHeader("Content-Type", "text/html"); response.end('<html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><body style="padding:24px;background:var(--background);font-family:Arial"><div id="root"></div><script type="module" src="/app.js"></script></body></html>'); }
  } catch { response.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const profile = await mkdtemp(join(output, "chrome-"));
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: "ignore" });
const pause = ms => new Promise(done => setTimeout(done, ms));
let socket;
try {
  let port;
  for (let i = 0; i < 50; i++) { try { port = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]; break; } catch { await pause(200); } }
  assert(port, "Chrome debugging port");
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(10_000) })).json();
  socket = new WebSocket(pages.find(page => page.type === "page").webSocketDebuggerUrl);
  await new Promise((done, reject) => {
    const timer = setTimeout(() => reject(new Error("Chrome debugging connection timed out")), 10_000);
    socket.addEventListener("open", () => { clearTimeout(timer); done(); }, { once: true });
    socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("Chrome debugging connection failed")); }, { once: true });
  });
  let serial = 0; const pending = new Map(); const exceptions = [];
  socket.addEventListener("message", event => { const message = JSON.parse(event.data); if (message.id) { const callback = pending.get(message.id); pending.delete(message.id); if (message.error) callback?.reject(message.error); else callback?.resolve(message.result); } else if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails); });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++serial;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Chrome command timed out: ${method}`)); }, 15_000);
    pending.set(id, { resolve: result => { clearTimeout(timer); resolve(result); }, reject: error => { clearTimeout(timer); reject(error); } });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => { const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails)); return result.result.value; };
  const until = async expression => { for (let i = 0; i < 80; i++) { if (await evaluate(expression)) return; await pause(200); } throw new Error(`Timed out: ${expression}`); };
  const click = text => evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(text)}).click()`);
  const fill = (id, value, kind = "input") => evaluate(`(()=>{const el=document.getElementById(${JSON.stringify(id)});Object.getOwnPropertyDescriptor(${kind === "select" ? "HTMLSelectElement" : "HTMLInputElement"}.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('${kind === "select" ? "change" : "input"}',{bubbles:true}));})()`);
  const screenshot = async name => { await pause(400); const result = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }); await writeFile(join(output, `${name}.png`), Buffer.from(result.data, "base64")); };
  await send("Runtime.enable"); await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}` });
  await until("Boolean(document.getElementById('invoice-customerId'))");
  assert.equal(await evaluate("window.pdfCount"), 0);
  assert.equal(await evaluate("Boolean(document.querySelector('iframe'))"), false);
  await fill("invoice-customerId", "customer-test", "select");
  await until("document.getElementById('invoice-netAmount').value==='5000000'");
  assert.equal(await evaluate("document.getElementById('invoice-vatPercent').value"), "8");
  await click("Lưu nháp"); await until("document.body.textContent.includes('Đã lưu')");
  assert.equal(await evaluate("document.getElementById('invoice-customerId').disabled"), false);
  await fill("invoice-customerId", "other-customer-test", "select");
  await until("document.getElementById('invoice-netAmount').value==='7000000'");
  assert.equal(await evaluate("document.getElementById('invoice-buyerAddress').value"), "Địa chỉ khách hàng thứ hai");
  assert.equal(await evaluate("document.getElementById('invoice-vatPercent').value"), "10");
  await click("Lưu nháp"); await until("window.lastSaved?.customerId==='other-customer-test'");
  assert.equal(await evaluate("window.lastSaved.contractId"), "other-contract");
  await fill("invoice-customerId", "customer-test", "select");
  await until("document.getElementById('invoice-netAmount').value==='5000000'");
  await screenshot("form");
  await fill("invoice-buyerAddress", "");
  await click("Xác nhận công nợ");
  await until("document.activeElement?.id==='invoice-buyerAddress'");
  assert.equal(await evaluate("document.getElementById('invoice-buyerAddress').getAttribute('aria-invalid')"), "true");
  assert.equal(await evaluate("Boolean(document.getElementById('invoice-panel-seller'))"), false);
  await screenshot("field-errors");
  await fill("invoice-buyerAddress", "Địa chỉ kiểm thử");
  await click("Thông tin khác");
  assert.equal(await evaluate("document.getElementById('invoice-panel-other').textContent.includes('Người lập thử')"), true);
  await click("Chi tiết hóa đơn");
  assert.equal(await evaluate("window.pdfCount"), 0);
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(x=>x.textContent.trim()==='Xem trước')"), false);
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  // Test the real form at a mobile layout, with no local VAT/PDF rendering.
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/?mobile=1` });
  await until("Boolean(document.getElementById('invoice-customerId'))");
  await fill("invoice-customerId", "customer-test", "select");
  await until("document.getElementById('invoice-netAmount').value==='5000000'");
  assert.equal(await evaluate("window.pdfCount"), 0);
  await screenshot("mobile");
  const overflow = await evaluate("document.documentElement.scrollWidth>document.documentElement.clientWidth");
  const mobileViewport = await evaluate("({layout:document.documentElement.clientWidth,visual:visualViewport.width,root:document.getElementById('root').getBoundingClientRect().width})");
  assert(mobileViewport.layout <= 390 && mobileViewport.visual <= 390.5, `Mobile must not silently zoom out to fit oversized content: ${JSON.stringify(mobileViewport)}`);
  assert.equal(overflow, false); assert.deepEqual(exceptions, []);
  await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/?posted=1` });
  await until("Boolean([...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Đặt lại thành nháp'&&!x.disabled))");
  assert.equal(await evaluate("document.querySelectorAll('form input,form select,form textarea').length"), 0);
  assert.equal(await evaluate("Boolean(document.querySelector('iframe'))"), false);
  const postedHeight = await evaluate("document.querySelector('form').getBoundingClientRect().height");
  assert(postedHeight < 600, "Posted invoice remains compact");
  await screenshot("posted");
  await click("Đặt lại thành nháp");
  await until("Boolean(document.getElementById('invoice-netAmount'))");
  assert.equal(await evaluate("document.getElementById('invoice-netAmount').value"), "5000000");
  assert.equal(await evaluate("window.resetCalls"), 1);
  assert.equal(await evaluate("document.body.textContent.includes('Lưu nháp')"), true);
  assert.equal(await evaluate("document.getElementById('invoice-customerId').disabled"), false);
  await fill("invoice-customerId", "other-customer-test", "select");
  await until("document.getElementById('invoice-netAmount').value==='7000000'");
  await click("Lưu nháp"); await until("window.lastSaved?.customerId==='other-customer-test'");
  await screenshot("reset-draft");
  // Exercise only mocked MISA actions. No external request or real issuance is made.
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/?posted=1` });
  await until("Boolean([...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Xem trước MISA'&&!x.disabled))");
  await click("Kiểm tra kết nối");
  await until("document.body.textContent.includes('Kết nối thành công')");
  await click("Xem trước MISA");
  await until("Boolean(document.querySelector('a[href*=mock-misa-preview]'))");
  assert.equal(await evaluate("window.misaPreviewCalls"), 1);
  assert.equal(await evaluate("window.pdfCount"), 0);
  assert.equal(await evaluate("Boolean(document.querySelector('iframe'))"), false);
  assert.equal(await evaluate("[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Phát hành MISA test').disabled"), true);
  await evaluate("document.getElementById('misa-invoice').scrollIntoView({block:'start'})");
  await screenshot("misa-preview");
  await evaluate("document.querySelector('#misa-invoice input[type=checkbox]').click()");
  await click("Phát hành MISA test");
  await until("document.body.textContent.includes('Đã phát hành trên MISA test')");
  assert.equal(await evaluate("window.misaPublishCalls"), 1);
  assert.equal(await evaluate("document.querySelector('a[href*=disposition]').getAttribute('href').includes('/misa/download?format=Pdf&disposition=inline')"), true);
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(x=>x.textContent.trim()==='Phát hành MISA test')"), false);
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(x=>x.textContent.trim()==='Đặt lại thành nháp')"), false);
  assert.equal(await evaluate("window.pdfCount"), 0);
  await screenshot("misa-issued");
  assert.deepEqual(exceptions, []);
  process.stdout.write(JSON.stringify({ output, localPdfCount: 0, misaPreviewAndPublishMocked: true, priceAutoFilled: true, errorFocusedBuyerField: true, mobileOverflow: overflow, mobileViewport, postedHeight, resetToDraft: true, exceptions }) + "\n");
} finally { socket?.close(); chrome.kill(); server.close(); }
