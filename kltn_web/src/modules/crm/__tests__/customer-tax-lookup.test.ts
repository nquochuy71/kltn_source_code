import { beforeEach, describe, expect, it, vi } from "vitest";
import { lookupCustomerTaxPayerAction } from "../customerActions";
import { getActor } from "@/lib/actor";
import { requirePermission } from "@/lib/rbac";
import { fetchTaxPayer } from "@/lib/tax-payer-lookup";
import { ForbiddenError } from "@/lib/errors";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("@/lib/actor", () => ({ getActor: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ requirePermission: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/tax-payer-lookup", () => ({ fetchTaxPayer: vi.fn() }));
vi.mock("../service", () => ({}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getActor).mockResolvedValue({ userId: "crm-user", role: "ACCOUNTANT", roles: ["ACCOUNTANT"] });
  vi.mocked(requirePermission).mockResolvedValue(undefined);
  vi.mocked(fetchTaxPayer).mockResolvedValue({ success: true, data: {
    taxID: "0312345678", name: "Khách hàng kiểm thử", address: "Địa chỉ", taxDepartment: "Cơ quan thuế", status: "Đang hoạt động",
  } });
});

describe("customer creation tax lookup", () => {
  it("uses CRM creation permission without requiring access to Sales", async () => {
    expect(await lookupCustomerTaxPayerAction("0312345678")).toMatchObject({ ok: true, data: { details: { name: "Khách hàng kiểm thử" } } });
    expect(requirePermission).toHaveBeenCalledExactlyOnceWith("crm-user", "ACCOUNTANT", "crm.create");
    expect(fetchTaxPayer).toHaveBeenCalledWith("0312345678");
  });

  it("does not contact the provider when the user's permission has been revoked", async () => {
    vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError("Không có quyền tạo khách hàng"));
    expect(await lookupCustomerTaxPayerAction("0312345678")).toMatchObject({ ok: false });
    expect(fetchTaxPayer).not.toHaveBeenCalled();
  });

  it("requires a valid authenticated actor", async () => {
    vi.mocked(getActor).mockResolvedValue(null);
    expect(await lookupCustomerTaxPayerAction("0312345678")).toMatchObject({ ok: false });
    expect(requirePermission).not.toHaveBeenCalled();
    expect(fetchTaxPayer).not.toHaveBeenCalled();
  });

  it("returns a provider failure without any autofill data", async () => {
    vi.mocked(fetchTaxPayer).mockResolvedValue({ success: false, error: "Không tìm thấy người nộp thuế", notFound: true });
    expect(await lookupCustomerTaxPayerAction("0312345678")).toEqual({ ok: false, error: "Không tìm thấy người nộp thuế", fieldErrors: undefined });
  });
});
