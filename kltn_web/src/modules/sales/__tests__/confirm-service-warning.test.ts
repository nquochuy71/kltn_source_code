import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmServiceWarning } from "../lib/confirm-service-warning";

afterEach(() => { vi.unstubAllGlobals(); });

type Result = { success: boolean; error?: string; serviceWarning?: string };

describe("service conflict confirmation", () => {
  it.each(["Dịch vụ đang chờ xử lý.", "VALIDATION: Dịch vụ đang chờ xử lý."])(
    "resubmits the exact business warning after confirmation: %s", async (message) => {
      const save = vi.fn<(confirmation?: string) => Promise<Result>>()
        .mockResolvedValueOnce({ success: false, error: message, serviceWarning: message })
        .mockResolvedValueOnce({ success: true });
      const confirm = vi.fn().mockResolvedValue(true);
      expect(await confirmServiceWarning(save, confirm)).toEqual({ success: true });
      expect(confirm).toHaveBeenCalledWith("Dịch vụ đang chờ xử lý.");
      expect(save.mock.calls).toEqual([[], ["Dịch vụ đang chờ xử lý."]]);
    },
  );

  it("does not retry when the user returns to review the data", async () => {
    const warning = { success: false, serviceWarning: "Cần kiểm tra dịch vụ." };
    const save = vi.fn().mockResolvedValue(warning);
    expect(await confirmServiceWarning(save, async () => false)).toEqual({ ...warning, cancelled: true });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("does not turn a blocking validation error into an overridable warning", async () => {
    const blocked = { success: false, error: "Dịch vụ đã có hợp đồng cho cùng niên độ." };
    const save = vi.fn().mockResolvedValue(blocked);
    const confirm = vi.fn();
    expect(await confirmServiceWarning(save, confirm)).toEqual(blocked);
    expect(confirm).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("retains browser confirmation for callers that do not supply an application dialog", async () => {
    const confirm = vi.fn().mockReturnValue(true);
    vi.stubGlobal("window", { confirm });
    const save = vi.fn<(confirmation?: string) => Promise<Result>>()
      .mockResolvedValueOnce({ success: false, serviceWarning: "VALIDATION: QA warning" })
      .mockResolvedValueOnce({ success: true });
    expect(await confirmServiceWarning(save)).toEqual({ success: true });
    expect(confirm).toHaveBeenCalledWith("QA warning\n\nBạn có muốn tiếp tục?");
    expect(save).toHaveBeenLastCalledWith("QA warning");
  });

  it("does not silently accept a different warning returned by the next request", async () => {
    const changed = { success: false, serviceWarning: "Hồ sơ khác cần kiểm tra." };
    const save = vi.fn<(confirmation?: string) => Promise<Result>>()
      .mockResolvedValueOnce({ success: false, serviceWarning: "VALIDATION: Hồ sơ đang chờ." })
      .mockResolvedValueOnce(changed);
    expect(await confirmServiceWarning(save, async () => true)).toEqual(changed);
    expect(save).toHaveBeenCalledTimes(2);
  });
});
