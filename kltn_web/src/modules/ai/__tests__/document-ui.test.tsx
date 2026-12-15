import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiDocumentBadge, AiDocumentPicker } from "../components/AiDocumentPicker";
import { AttachmentAiSummary } from "@/modules/chat/components/AttachmentAiSummary";

afterEach(() => vi.unstubAllGlobals());
describe("document UI", () => {
  it("shows accepted formats, selected filename, removal and cloud transmission notice", () => {
    vi.stubGlobal("React", React);
    const markup = renderToStaticMarkup(<AiDocumentPicker file={new File(["contract"], "hop-dong.txt")} onChange={() => undefined} disabled={false} />);
    expect(markup).toContain("Đính kèm tệp"); expect(markup).toContain(".pdf,.docx,.xlsx,.xls,.csv,.txt,.md");
    expect(markup).toContain("hop-dong.txt"); expect(markup).toContain("Bỏ tệp đính kèm");
    expect(markup).toContain("phần chữ được gửi tới model đã chọn");
    expect(markup).toContain("OCR cục bộ");
    expect(markup).toContain("xóa khi bạn xóa hội thoại");
  });
  it("renders accessible metadata and escapes filenames rather than interpreting HTML", () => {
    vi.stubGlobal("React", React);
    const markup = renderToStaticMarkup(<AiDocumentBadge document={{ name: "<script>.pdf", format: "pdf", size: 1000, pages: 2, warnings: [] }} />);
    expect(markup).toContain("&lt;script&gt;.pdf"); expect(markup).toContain("2 trang"); expect(markup).not.toContain("<script>");
  });
  it("does not fetch or invoke AI merely because an attachment card is displayed", () => {
    vi.stubGlobal("React", React); const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    const attachment = { id: "file", originalName: "contract.pdf", size: 100, contentType: "application/pdf", url: "/file", downloadUrl: "/file?download=1" };
    expect(renderToStaticMarkup(<AttachmentAiSummary attachment={attachment} />)).toContain("Tóm tắt bằng AI");
    expect(renderToStaticMarkup(<AttachmentAiSummary attachment={{ ...attachment, originalName: "scan.png" }} />)).toContain("Tóm tắt bằng AI");
    expect(renderToStaticMarkup(<AttachmentAiSummary attachment={{ ...attachment, originalName: "slides.pptx" }} />)).toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("preserves the file card without AI rights and never renders a modal on display", () => {
    vi.stubGlobal("React", React);
    const attachment = { id: "file", originalName: "contract.pdf", size: 100, contentType: "application/pdf", url: "/file", downloadUrl: "/file?download=1" };
    const markup = renderToStaticMarkup(<AttachmentAiSummary attachment={attachment} enabled={false}><a href="/file">contract.pdf</a></AttachmentAiSummary>);
    expect(markup).toContain("contract.pdf");
    expect(markup).not.toContain("Tóm tắt bằng AI");
    expect(markup).not.toContain("dialog");
  });
});
