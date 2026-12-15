import { parseAiDocument, parseKnowledgePdf, DocumentParserError } from "./ai-document-parser.mjs";

// One input job per child. No temporary source files, cached traineddata or application credentials.
const send = (message) => { if (process.connected) process.send(message); };
const memory = setInterval(() => send({ type: "memory", rss: process.memoryUsage().rss }), 500);
process.once("disconnect", () => process.exit(0));
process.once("message", async (message) => {
  try {
    if (!message || message.type !== "extract") throw new DocumentParserError("Yêu cầu đọc tệp không hợp lệ.");
    const report = (status) => send({ type: "status", message: status });
    const document = message.task?.kind === "knowledge-pdf"
      ? await parseKnowledgePdf(message.buffer, message.metadata, message.task.pageNumber, report)
      : await parseAiDocument(message.buffer, message.metadata, report);
    clearInterval(memory);
    process.send({ type: "result", document }, () => process.exit(0));
  } catch (error) {
    clearInterval(memory);
    const message = error instanceof DocumentParserError ? error.message : "Không đọc được tệp. Vui lòng xuất lại và gửi lại.";
    const code = error instanceof DocumentParserError ? error.code : "VALIDATION";
    process.send({ type: "error", code, message }, () => process.exit(1));
  }
});
