"use client";

import { useState } from "react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { THEME_PRESETS, ThemePreset, ThemeMode } from "@/lib/theme-presets";
import { saveThemeSettingAction } from "./actions";
import { Check, Sparkles, RefreshCw, Save, SlidersHorizontal, Eye, Sun, Moon, Monitor, Lock } from "lucide-react";
import { toast } from "sonner";

const THEME_MODE_OPTIONS = [
  { mode: "light", label: "Sáng", Icon: Sun },
  { mode: "system", label: "Theo hệ thống", Icon: Monitor },
  { mode: "dark", label: "Tối", Icon: Moon },
] as const;

export function ThemeConfigClient({ userRole }: { userRole?: string }) {
  const { currentTheme, setTheme, setThemeMode, setCustomTheme } = useTheme();

  const [customPrimary, setCustomPrimary] = useState(currentTheme.primary || "#6F4E37");
  const [customPrimaryHover, setCustomPrimaryHover] = useState(currentTheme.primaryHover || "#5C402D");
  const [customPrimaryLight, setCustomPrimaryLight] = useState(currentTheme.primaryLight || "#f0fdf4");
  const [customAccent, setCustomAccent] = useState(currentTheme.accent || "#8D6548");
  const [customBadgeText, setCustomBadgeText] = useState(currentTheme.badgeText || "#4A3324");

  const [isSaving, setIsSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<"presets" | "custom">("presets");

  const activeMode: ThemeMode = currentTheme.mode || "system";
  const canSave = !userRole || ["CEO", "MANAGER"].includes(userRole);

  const handleSelectMode = async (mode: ThemeMode) => {
    setThemeMode(mode);
    const updatedTheme = { ...currentTheme, mode };
    if (canSave) {
      try {
        const res = await saveThemeSettingAction(JSON.stringify(updatedTheme));
        if (res.success) {
          toast.success(
            `Đã lưu chế độ giao diện: ${
              mode === "light" ? "Sáng" : mode === "dark" ? "Tối" : "Theo hệ thống"
            }`
          );
        } else {
          toast.error(res.error || "Lỗi khi lưu chế độ giao diện.");
        }
      } catch {
        toast.error("Không thể kết nối đến máy chủ.");
      }
    } else {
      toast.info(
        `Xem trước chế độ: ${
          mode === "light" ? "Sáng" : mode === "dark" ? "Tối" : "Theo hệ thống"
        } (Tài khoản không có quyền lưu)`
      );
    }
  };

  const handleSelectPreset = (preset: ThemePreset) => {
    setTheme(preset);
    setCustomPrimary(preset.primary);
    setCustomPrimaryHover(preset.primaryHover);
    setCustomPrimaryLight(preset.primaryLight);
    setCustomAccent(preset.accent);
    setCustomBadgeText(preset.badgeText);
    toast.success(`Đã áp dụng chủ đề: ${preset.name}`);
  };

  const handleApplyCustomColors = () => {
    const customColors = {
      primary: customPrimary,
      primaryHover: customPrimaryHover,
      primaryLight: customPrimaryLight,
      accent: customAccent,
      badgeText: customBadgeText,
    };
    setCustomTheme(customColors);
    toast.success("Đã áp dụng màu sắc tùy chỉnh!");
  };

  const handleSaveToDatabase = async () => {
    if (!canSave) {
      toast.error("Bạn không có quyền lưu cấu hình hệ thống (Chỉ dành cho CEO/Manager)");
      return;
    }
    setIsSaving(true);
    try {
      const res = await saveThemeSettingAction(JSON.stringify(currentTheme));
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.error || "Có lỗi xảy ra khi lưu vào cơ sở dữ liệu.");
      }
    } catch {
      toast.error("Không thể kết nối đến máy chủ.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-8 max-w-5xl">
      <header className="border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              Chủ đề & Màu sắc Thương hiệu
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={handleSaveToDatabase}
              disabled={isSaving || !canSave}
              title={!canSave ? "Bạn chỉ có quyền xem cấu hình" : undefined}
              className="flex items-center justify-center gap-2 rounded-lg bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white font-semibold text-sm px-5 py-2.5   transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSaving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>Lưu</span>
            </button>
          </div>
        </div>
      </header>

      {/* Display Mode Selector Section */}
      <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-zinc-50">
            <Monitor className="h-4 w-4 text-brand-500" />
            Chế độ giao diện
          </h2>
          {!canSave && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200/50 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/30 dark:text-amber-400">
              <Lock className="h-3 w-3" />
              Chỉ xem
            </span>
          )}
        </div>

        <div
          className="inline-flex w-fit items-center gap-1 rounded-[7px] border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-700 dark:bg-zinc-900"
          role="group"
          aria-label="Chọn chế độ giao diện"
        >
          {THEME_MODE_OPTIONS.map(({ mode, label, Icon }) => {
            const isActive = activeMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => handleSelectMode(mode)}
                aria-label={label}
                aria-pressed={isActive}
                title={label}
                className={`flex h-9 w-10 items-center justify-center rounded-[5px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                  isActive
                    ? "border-brand-600 bg-brand-600 text-white"
                    : "border-transparent bg-transparent text-zinc-500 hover:bg-white hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Tabs Switcher */}
      <div className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2">
        <button
          onClick={() => setActiveTab("presets")}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg transition-all ${
            activeTab === "presets"
              ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 "
              : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
          }`}
        >
          <span>Bảng màu sẵn có</span>
        </button>
        <button
          onClick={() => setActiveTab("custom")}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg transition-all ${
            activeTab === "custom"
              ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 "
              : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span>Tùy chỉnh mã Hex thủ công</span>
        </button>
      </div>

      {/* TAB 1: PRESETS */}
      {activeTab === "presets" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
            {THEME_PRESETS.map((preset) => {
              const isSelected = currentTheme.id === preset.id;
              return (
                <div
                  key={preset.id}
                  onClick={() => handleSelectPreset(preset)}
                  className={`cursor-pointer rounded-lg border p-3 transition-colors ${
                    isSelected
                      ? "border-brand-500 ring-2 ring-brand-500/20 bg-brand-50/30 dark:bg-brand-950/20 "
                      : "border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 bg-white dark:bg-zinc-950"
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100" title={preset.name}>
                      {preset.name}
                    </span>
                    {isSelected && (
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-brand-500 text-white">
                        <Check className="h-2.5 w-2.5" />
                      </span>
                    )}
                  </div>

                  {/* Color Swatch Bar */}
                  <div className="flex h-7 w-full overflow-hidden rounded-[5px] border border-black/10">
                    <div className="flex-1" style={{ backgroundColor: preset.primary }} title="Primary" />
                    <div className="flex-1" style={{ backgroundColor: preset.primaryHover }} title="Hover" />
                    <div className="flex-1" style={{ backgroundColor: preset.accent }} title="Accent" />
                    <div className="flex-1" style={{ backgroundColor: preset.primaryLight }} title="Background" />
                  </div>

                  <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
                    <span className="font-mono uppercase">{preset.primary}</span>
                    <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium capitalize dark:bg-zinc-800">
                      {preset.type}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: CUSTOM HEX */}
      {activeTab === "custom" && (
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6  space-y-6">
          <div className="grid gap-6 sm:grid-cols-2 md:grid-cols-3">
            {/* Primary Color */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Màu chính (Primary - brand-500)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={customPrimary}
                  onChange={(e) => setCustomPrimary(e.target.value)}
                  className="h-10 w-12 rounded-lg cursor-pointer border border-zinc-300 dark:border-zinc-700 bg-transparent p-1"
                />
                <input
                  type="text"
                  value={customPrimary}
                  onChange={(e) => setCustomPrimary(e.target.value)}
                  className="flex-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm font-mono text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            {/* Primary Hover */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Màu Hover (brand-600)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={customPrimaryHover}
                  onChange={(e) => setCustomPrimaryHover(e.target.value)}
                  className="h-10 w-12 rounded-lg cursor-pointer border border-zinc-300 dark:border-zinc-700 bg-transparent p-1"
                />
                <input
                  type="text"
                  value={customPrimaryHover}
                  onChange={(e) => setCustomPrimaryHover(e.target.value)}
                  className="flex-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm font-mono text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            {/* Accent Color */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Màu điểm nhấn (Accent - brand-400)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={customAccent}
                  onChange={(e) => setCustomAccent(e.target.value)}
                  className="h-10 w-12 rounded-lg cursor-pointer border border-zinc-300 dark:border-zinc-700 bg-transparent p-1"
                />
                <input
                  type="text"
                  value={customAccent}
                  onChange={(e) => setCustomAccent(e.target.value)}
                  className="flex-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm font-mono text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            {/* Background Light */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Nền thông báo nhạt (brand-50)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={customPrimaryLight}
                  onChange={(e) => setCustomPrimaryLight(e.target.value)}
                  className="h-10 w-12 rounded-lg cursor-pointer border border-zinc-300 dark:border-zinc-700 bg-transparent p-1"
                />
                <input
                  type="text"
                  value={customPrimaryLight}
                  onChange={(e) => setCustomPrimaryLight(e.target.value)}
                  className="flex-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm font-mono text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            {/* Badge Text */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Màu chữ Badge đậm (brand-700)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={customBadgeText}
                  onChange={(e) => setCustomBadgeText(e.target.value)}
                  className="h-10 w-12 rounded-lg cursor-pointer border border-zinc-300 dark:border-zinc-700 bg-transparent p-1"
                />
                <input
                  type="text"
                  value={customBadgeText}
                  onChange={(e) => setCustomBadgeText(e.target.value)}
                  className="flex-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm font-mono text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-4 border-t border-zinc-100 dark:border-zinc-800">
            <button
              onClick={handleApplyCustomColors}
              className="flex items-center gap-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-semibold text-sm px-5 py-2.5  transition-all"
            >
              <span>Áp dụng</span>
            </button>
          </div>
        </div>
      )}

      {/* LIVE PREVIEW SECTION */}
      <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6  space-y-6">
        <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-4">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-brand-500" />
            <h2 className="font-bold text-base text-zinc-900 dark:text-zinc-50">
              Xem trước trực tiếp
            </h2>
          </div>
          <span className="text-xs font-medium text-zinc-400">
            Chủ đề đang áp dụng: <strong className="text-brand-500 font-semibold">{currentTheme.name}</strong>
          </span>
        </div>

        {/* Live UI Elements Grid */}
        <div className="grid gap-6 md:grid-cols-2">
          {/* Sample Buttons & Badges */}
          <div className="space-y-4 p-4 rounded-lg border border-zinc-100 dark:border-zinc-900 bg-zinc-50/50 dark:bg-zinc-900/40">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Nút bấm & Nhãn Badge
            </h3>
            <div className="flex flex-wrap items-center gap-3">
              <button className="rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold text-sm px-4 py-2  transition-colors">
                Primary Button
              </button>
              <button className="rounded-lg border border-brand-500 text-brand-500 hover:bg-brand-50 text-sm font-semibold px-4 py-2 transition-colors">
                Outline Button
              </button>
              <span className="inline-flex items-center gap-1 rounded-md bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700 border border-brand-200">
                <Sparkles className="h-3 w-3 text-brand-500" />
                Active Badge
              </span>
            </div>
          </div>

          {/* Sample Card */}
          <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-2 ">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-zinc-400">Thống kê dịch vụ</span>
              <span className="h-2 w-2 rounded-full bg-brand-500 animate-pulse" />
            </div>
            <div className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
              1,250,000,000 <span className="text-xs font-medium text-brand-500">VNĐ</span>
            </div>
            <p className="text-xs text-zinc-500">
              Doanh thu thực thu định kỳ theo màu sắc mới.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
