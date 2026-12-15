import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { contractActivationBlockReason } from "../activation";
import { contractEditorBlockReason, createContractEditorStore } from "../ContractEditorState";

const editor = vi.hoisted(() => ({ ready: true, dirty: false, pending: false }));
vi.mock("react", async (original) => ({ ...await original<typeof import("react")>(), useTransition: () => [false, vi.fn()] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../actions", () => ({ setContractStatusAction: vi.fn() }));
vi.mock("../ContractEditorState", async (original) => ({
  ...await original<typeof import("../ContractEditorState")>(), useContractEditorState: () => editor,
}));
import { ContractStatusButtons } from "../ContractStatusButtons";

const now = new Date("2026-11-24T05:00:00Z");
function document(overrides: Partial<Parameters<typeof contractActivationBlockReason>[0]> = {}) {
  return { docType: "HOP_DONG", contractType: "DINH_KY", effectiveAt: new Date("2026-11-01"),
    serviceStartAt: new Date("2026-11-01"), expireAt: new Date("2027-11-01"), serviceEndAt: new Date("2027-11-01"),
    terminationDate: null, addendumContent: null, ...overrides };
}
function render(activationBlockedReason: string | null = null) {
  return renderToStaticMarkup(createElement(ContractStatusButtons, { id: "draft", status: "DRAFT", canActivate: true, activationBlockedReason }));
}

describe("saved contract activation requirements", () => {
  it.each(["effectiveAt", "expireAt", "serviceStartAt", "serviceEndAt"] as const)("rejects a saved recurring contract missing %s", (field) => {
    expect(contractActivationBlockReason(document({ [field]: null }), now)).toContain("Điền đủ ngày");
  });
  it("accepts complete saved data and enforces term ordering and expiry", () => {
    expect(contractActivationBlockReason(document(), now)).toBeNull();
    expect(contractActivationBlockReason(document({ expireAt: new Date("2028-11-01") }), now)).toBeNull();
    expect(contractActivationBlockReason(document({ serviceEndAt: new Date("2028-11-01") }), now)).toBeNull();
    expect(contractActivationBlockReason(document({ expireAt: new Date("2026-10-31") }), new Date("2026-10-01"))).toContain("01/11/2026");
    expect(contractActivationBlockReason(document({ serviceEndAt: new Date("2026-11-23") }), now)).toContain("hết thời hạn");
    expect(contractActivationBlockReason(document({ contractType: "VU_VIEC", expireAt: new Date("2028-11-01"), serviceStartAt: null }), now)).toBeNull();
  });
  it("preserves the separate requirements for addenda", () => {
    expect(contractActivationBlockReason(document({ docType: "PHU_LUC" }), now)).toContain("nội dung và căn cứ");
    expect(contractActivationBlockReason(document({ docType: "PHU_LUC", addendumContent: "Điều chỉnh phạm vi" }), now)).toBeNull();
  });
});

describe("unsaved contract editor coordination", () => {
  it("waits for initialization, blocks edits and saves, and permits reverting to the saved version", () => {
    const store = createContractEditorStore();
    expect(contractEditorBlockReason(store.getSnapshot())).toContain("Đang tải");
    store.update("contract", { dirty: false, pending: false });
    expect(contractEditorBlockReason(store.getSnapshot())).toBeNull();
    store.update("contract", { dirty: true, pending: false });
    expect(contractEditorBlockReason(store.getSnapshot())).toContain("Lưu thay đổi");
    store.update("contract", { dirty: true, pending: true });
    expect(contractEditorBlockReason(store.getSnapshot())).toContain("Đang lưu");
    // A failed save leaves the edited values unsaved.
    store.update("contract", { dirty: true, pending: false });
    expect(contractEditorBlockReason(store.getSnapshot())).toContain("Lưu thay đổi");
    store.update("contract", { dirty: false, pending: false });
    expect(contractEditorBlockReason(store.getSnapshot())).toBeNull();
  });
  it("does not unlock activation while a second editor or saved-data refresh is pending", () => {
    const store = createContractEditorStore();
    store.update("contract", { dirty: false, pending: false });
    store.update("billing", { dirty: true, pending: false });
    expect(contractEditorBlockReason(store.getSnapshot())).toContain("Lưu thay đổi");
    store.update("contract", { dirty: false, pending: true });
    store.update("billing", { dirty: false, pending: false });
    expect(contractEditorBlockReason(store.getSnapshot())).toContain("Đang lưu");
    store.update("contract", { dirty: false, pending: false });
    expect(contractEditorBlockReason(store.getSnapshot())).toBeNull();
    store.remove("contract");
    expect(contractEditorBlockReason(store.getSnapshot())).toContain("Đang tải");
  });
});

describe("activation button", () => {
  beforeEach(() => Object.assign(editor, { ready: true, dirty: false, pending: false }));
  it("locks activation for saved incomplete data and enables complete saved data", () => {
    expect(render("Điền đủ ngày hiệu lực")).toContain('disabled=""');
    expect(render("Điền đủ ngày hiệu lực")).toContain("Điền đủ ngày hiệu lực");
    expect(render()).not.toContain('disabled=""');
  });
  it.each([{ dirty: true, pending: false }, { dirty: false, pending: true }])("locks an otherwise valid saved contract for editor state %j", (state) => {
    Object.assign(editor, state);
    expect(render()).toContain('disabled=""');
    expect(render()).toContain('aria-describedby=');
  });
});
