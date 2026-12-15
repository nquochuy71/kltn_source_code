import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (original) => ({ ...await original<typeof import("react")>(), useTransition: () => [false, vi.fn()] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("../actions", () => ({ saveContractAction: vi.fn(), generateDocAction: vi.fn(), updateContractNoteAction: vi.fn(), getAddendumBaseAction: vi.fn(), uploadContractFilesAction: vi.fn() }));
import { ContractBillingScheduleCard } from "../ContractBillingScheduleCard";
import { ContractForm } from "../ContractForm";

describe("explicit recurring billing configuration", () => {
  it("renders the recurring schedule separately without pre-filling a fee", () => {
    const html = renderToStaticMarkup(createElement(ContractBillingScheduleCard, {
      id: "draft", billingCycle: null, netFee: null, items: [], canEdit: true,
    }));
    expect(html).toContain("Phí mỗi kỳ trước VAT");
    expect(html).toMatch(/input[^>]*value=""/);
    expect(html).toContain("Hàng quý");
  });
  it("displays the saved cycle fee when financial settings are locked", () => {
    const html = renderToStaticMarkup(createElement(ContractBillingScheduleCard, {
      id: "signed", billingCycle: "QUY", netFee: "3000000", items: [], canEdit: false,
    }));
    expect(html).toContain('fieldset disabled=""');
    expect(html).toContain('value="3.000.000"');
    expect(html).toContain('<option value="QUY" selected="">');
  });
  it("does not offer recurring configuration for one-off contracts", () => {
    const html = renderToStaticMarkup(createElement(ContractForm, { customers: [], initial: { contractType: "VU_VIEC" } }));
    expect(html).not.toContain('id="contract-recurring-fee"');
  });
  it("explains replacement versus supplemental purpose and exposes effective dates", () => {
    const html = renderToStaticMarkup(createElement(ContractForm, { customers: [], initial: { docType: "PHU_LUC" } }));
    expect(html.match(/name="addendum-purpose"/g)).toHaveLength(2);
    expect(html).toContain("Điều chỉnh đơn giá");
    expect(html).toContain("Ký thêm dịch vụ");
    expect(html).toContain("Ngày hiệu lực");
    expect(html).not.toContain("Cộng dồn vào tổng giá trị hợp đồng của khách hàng");
  });

  it("allows notes directly on an active contract while keeping financial fields disabled", () => {
    const html = renderToStaticMarkup(createElement(ContractForm, {
      customers: [], locked: false, noteOnly: true,
      initial: { id: "active", docType: "PHU_LUC", status: "ACTIVE", note: "Ghi chú hiện tại" },
    }));
    expect(html).toMatch(/<textarea[^>]*aria-label="Ghi chú điều khoản hợp đồng"[^>]*>Ghi chú hiện tại<\/textarea>/);
    expect(html.match(/<textarea[^>]*aria-label="Ghi chú điều khoản hợp đồng"[^>]*>/)?.[0]).not.toContain("disabled");
    expect(html).toMatch(/<select[^>]*aria-label="Thuế suất VAT"[^>]*disabled/);
    expect(html).toMatch(/<textarea[^>]*disabled[^>]*placeholder="Mô tả cụ thể nội dung điều chỉnh điều khoản hợp đồng/);
    expect(html).toContain("thông tin tài chính đã khóa");
    expect(html).not.toContain("Mở khóa ghi chú");
    expect(html).not.toContain("Lưu ghi chú");
    expect(html).not.toContain("Lưu thay đổi");
  });

  it("keeps notes read-only without edit permission", () => {
    const html = renderToStaticMarkup(createElement(ContractForm, {
      customers: [], locked: true, noteOnly: true, initial: { id: "readonly", status: "ACTIVE" },
    }));
    expect(html).toMatch(/<textarea[^>]*aria-label="Ghi chú điều khoản hợp đồng"[^>]*disabled/);
    expect(html).not.toContain("Lưu ghi chú");
  });
});
