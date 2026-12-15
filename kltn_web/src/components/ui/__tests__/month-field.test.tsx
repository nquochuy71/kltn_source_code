import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DateField, MonthField, MonthYearPicker, formatMonthPeriod } from "../date-field";

// Capture rendered event handlers without installing a DOM or contacting a backend.
const captured = vi.hoisted(() => ({ elements: [] as Array<Record<string, unknown>> }));
vi.mock("react/jsx-runtime", async (importOriginal) => {
  const runtime = await importOriginal<{
    jsx: (...args: unknown[]) => ReactElement;
    jsxs: (...args: unknown[]) => ReactElement;
  }>();
  const capture = (render: (...args: unknown[]) => ReactElement) => (...args: unknown[]) => {
    captured.elements.push(args[1] as Record<string, unknown>);
    return render(...args);
  };
  return { ...runtime, jsx: capture(runtime.jsx), jsxs: capture(runtime.jsxs) };
});
vi.mock("react/jsx-dev-runtime", async (importOriginal) => {
  const runtime = await importOriginal<{ jsxDEV: (...args: unknown[]) => ReactElement }>();
  return {
    ...runtime,
    jsxDEV: (...args: unknown[]) => {
      captured.elements.push(args[1] as Record<string, unknown>);
      return runtime.jsxDEV(...args);
    },
  };
});

function picker(selection = { year: 2026, month: 10 }) {
  const onChange = vi.fn();
  const onSelect = vi.fn();
  const onClear = vi.fn();
  const html = renderToStaticMarkup(createElement(MonthYearPicker, { selection, onChange, onSelect, onClear }));
  return { html, onChange, onSelect, onClear };
}

function click(props: Record<string, unknown> | undefined) {
  expect(props).toBeDefined();
  (props!.onClick as () => void)();
}

function wheels() {
  return captured.elements.filter((props) => Array.isArray(props.options) && typeof props.onValueChange === "function") as Array<{
    options: Array<{ value: number; label: string }>;
    value: number;
    infinite: boolean;
    onValueChange: (value: number) => void;
  }>;
}

beforeEach(() => { captured.elements.length = 0; });

describe("month and year picker", () => {
  it.each([
    ["2026-01", "01/2026"], ["2026-10", "10/2026"], ["2027-12", "12/2027"],
    ["", ""], [undefined, ""], [null, ""], ["2026-00", ""], ["2026-13", ""],
    ["2026-1", ""], ["10/2026", ""], ["0000-10", ""],
  ])("hiển thị %s thành %s", (value, display) => {
    expect(formatMonthPeriod(value)).toBe(display);
  });

  it("hiển thị MM/yyyy nhưng giữ yyyy-MM cho FormData", () => {
    const html = renderToStaticMarkup(createElement(MonthField, { name: "period", value: "2026-11" }));
    expect(html).toContain("11/2026");
    expect(html).toContain('type="hidden"');
    expect(html).toContain('name="period"');
    expect(html).toContain('value="2026-11"');
  });

  it("giữ defaultValue và không tự áp kỳ hiện tại cho bộ lọc tất cả kỳ", () => {
    const initial = renderToStaticMarkup(createElement(MonthField, { name: "period", defaultValue: "2026-10" }));
    const empty = renderToStaticMarkup(createElement(MonthField, { name: "period", value: "", defaultValue: "2026-10" }));
    expect(initial).toContain("10/2026");
    expect(empty).toContain("MM/yyyy");
    expect(empty).toContain('value=""');
  });

  it("dùng hai wheel thật của thư viện, không còn danh sách có thanh cuộn", () => {
    const { html } = picker();
    expect(html.match(/data-rwp="true"/g)).toHaveLength(2);
    expect(html).toContain('data-rwp-wrapper="true"');
    expect(html.match(/role="group"/g)).toHaveLength(2);
    expect(html.match(/tabindex="0"/g)).toHaveLength(2);
    expect(html).not.toContain("overflow-y-auto");
    expect(html).not.toContain("grid-cols-3");
    expect(html).not.toContain("10/2026");
    expect(html).not.toMatch(/bg-[a-z]+-50(?:\s|\")/);
  });

  it("tháng/năm tăng dần, tháng có hai chữ số và không quay vòng qua giới hạn", () => {
    picker();
    const [month, year] = wheels();
    expect(month.options).toEqual(Array.from({ length: 12 }, (_, index) => ({
      value: index + 1, label: String(index + 1).padStart(2, "0"),
    })));
    expect(month.value).toBe(10);
    expect(year.value).toBe(2026);
    expect(year.options.map((option) => option.value)).toEqual(Array.from({ length: 201 }, (_, index) => 1926 + index));
    expect(month.infinite).toBe(false);
    expect(year.infinite).toBe(false);
  });

  it("chọn tháng chỉ đổi bản nháp; xác nhận mới phát yyyy-MM", () => {
    const result = picker();
    wheels()[0].onValueChange(11);
    expect(result.onChange).toHaveBeenCalledWith({ year: 2026, month: 11 });
    expect(result.onSelect).not.toHaveBeenCalled();
    captured.elements.length = 0;
    const updated = picker({ year: 2026, month: 11 });
    click(captured.elements.find((props) => props.children === "Chọn"));
    expect(updated.onSelect).toHaveBeenCalledWith("2026-11");
  });

  it("đổi năm vẫn giữ tháng đã chọn", () => {
    const result = picker({ year: 2026, month: 11 });
    wheels()[1].onValueChange(2025);
    expect(result.onChange).toHaveBeenCalledWith({ year: 2025, month: 11 });
    expect(result.onSelect).not.toHaveBeenCalled();
  });

  it("cho xóa kỳ tùy chọn nhưng không thêm nút tất cả kỳ khi không cho xóa", () => {
    const result = picker();
    click(captured.elements.find((props) => props.children === "Tất cả kỳ"));
    expect(result.onClear).toHaveBeenCalledOnce();
    const required = renderToStaticMarkup(createElement(MonthYearPicker, {
      selection: { year: 2026, month: 10 }, onChange: vi.fn(), onSelect: vi.fn(),
    }));
    expect(required).not.toContain("Tất cả kỳ");
  });

  it.each([1000, 9999])("giữ năm %s và không tạo năm ngoài định dạng 4 chữ số", (year) => {
    picker({ year, month: 1 });
    const years = wheels()[1].options;
    expect(years.length).toBeGreaterThan(0);
    expect(years.every((option) => option.value >= 1000 && option.value <= 9999)).toBe(true);
    expect(wheels()[1].value).toBe(year);
    expect(years).toContainEqual({ value: year, label: String(year) });
  });

  it("không ảnh hưởng định dạng dd/mm/yyyy của bộ chọn ngày", () => {
    const html = renderToStaticMarkup(createElement(DateField, { name: "paidDate", value: "2026-10-08" }));
    expect(html).toContain('value="08/10/2026"');
    expect(html).toContain('value="2026-10-08"');
  });
  it("exposes field errors accessibly for both date and month controls", () => {
    const date = renderToStaticMarkup(createElement(DateField, { value: "", invalid: true, describedBy: "date-error" }));
    const month = renderToStaticMarkup(createElement(MonthField, { value: "", invalid: true, describedBy: "period-error" }));
    expect(date).toContain('aria-invalid="true"');
    expect(date).toContain('aria-describedby="date-error"');
    expect(month).toContain('role="combobox"');
    expect(month).toContain('aria-invalid="true"');
    expect(month).toContain('aria-describedby="period-error"');
  });
  it("strict invoice date entry invalidates the saved ISO value instead of silently reusing it", () => {
    const onChange = vi.fn();
    renderToStaticMarkup(createElement(DateField, { id: "strict-date", value: "2026-10-11", strictInput: true, onChange }));
    const input = captured.elements.find(props => props.id === "strict-date" && props.type === "text")!;
    (input.onChange as (event: unknown) => void)({ target: { value: "31/02/2026" } });
    expect(onChange).toHaveBeenCalledWith("");
  });
});
