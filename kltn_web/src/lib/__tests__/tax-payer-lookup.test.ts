import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchTaxPayer } from "../tax-payer-lookup";

vi.mock("server-only", () => ({}));
const request = vi.fn();
beforeEach(() => { request.mockReset(); vi.stubGlobal("fetch", request); });
afterEach(() => vi.unstubAllGlobals());

describe("shared tax payer lookup", () => {
  it("rejects malformed input before sending any request", async () => {
    expect(await fetchTaxPayer("0312345678/not-a-tax-code")).toMatchObject({ success: false });
    expect(await fetchTaxPayer({ taxCode: "0312345678" })).toMatchObject({ success: false });
    expect(request).not.toHaveBeenCalled();
  });

  it("uses the existing provider with a normalized branch code and maps only available public details", async () => {
    request.mockResolvedValue(new Response(JSON.stringify({
      taxID: "0312345678001", name: " Doanh nghiệp kiểm thử ", address: " Địa chỉ kiểm thử ",
      legalRep: " Người đại diện ", taxDepartment: " Cơ quan thuế ", status: "NNT đang hoạt động",
    })));
    expect(await fetchTaxPayer(" 0312345678-001 ")).toMatchObject({ success: true, data: {
      taxID: "0312345678001", name: "Doanh nghiệp kiểm thử", address: "Địa chỉ kiểm thử",
      legalRep: "Người đại diện", taxDepartment: "Cơ quan thuế",
    }, warning: undefined });
    expect(request).toHaveBeenCalledWith("https://api.xinvoice.vn/gdt-api/tax-payer/0312345678001", expect.objectContaining({ method: "GET" }));
  });

  it("does not invent missing representative, address or tax department data", async () => {
    request.mockResolvedValue(new Response(JSON.stringify({ name: "Hộ kinh doanh kiểm thử" })));
    expect(await fetchTaxPayer("079099001234")).toMatchObject({ success: true, data: {
      taxID: "079099001234", name: "Hộ kinh doanh kiểm thử", address: "", taxDepartment: "", legalRep: undefined,
    } });
  });

  it("retains provider warnings without changing any business status", async () => {
    request.mockResolvedValue(new Response(JSON.stringify({ name: "Kiểm thử", status: "Ngừng hoạt động" })));
    const result = await fetchTaxPayer("0312345678");
    expect(result).toMatchObject({ success: true, data: { status: "Ngừng hoạt động" }, warning: expect.stringContaining("Ngừng hoạt động") });
  });

  it("distinguishes a missing taxpayer from a connection error", async () => {
    request.mockResolvedValue(new Response(null, { status: 404 }));
    expect(await fetchTaxPayer("0312345678")).toMatchObject({ success: false, notFound: true });
  });

  it("returns a usable error when the provider times out", async () => {
    request.mockRejectedValue(Object.assign(new Error("timeout"), { name: "TimeoutError" }));
    expect(await fetchTaxPayer("0312345678")).toMatchObject({ success: false, error: expect.stringContaining("nhập tay") });
  });

  it("rejects an unexpected array response instead of filling a blank profile", async () => {
    request.mockResolvedValue(new Response("[]"));
    expect(await fetchTaxPayer("0312345678")).toMatchObject({ success: false, error: expect.stringContaining("không hợp lệ") });
  });
});
