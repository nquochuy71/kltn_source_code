export type ThemeMode = "light" | "dark" | "system";

export type ThemePreset = {
  id: string;
  name: string;
  type: "standard" | "pastel" | "dark" | "custom";
  mode?: ThemeMode;
  primary: string;       // Equivalent to brand-500
  primaryHover: string;  // Equivalent to brand-600
  primaryLight: string;  // Equivalent to brand-50
  accent: string;        // Equivalent to brand-400
  badgeText: string;     // Equivalent to brand-700
  darkBg: string;        // Equivalent to brand-950 (dark tint for sidebar/header gradients)
};

export const COFFEE_THEME: ThemePreset = {
  id: "coffee", name: "Nâu Cà Phê (Thương hiệu DHP)", type: "standard", mode: "light",
  primary: "#6F4E37", primaryHover: "#5C402D", primaryLight: "#F8F5F2",
  accent: "#8D6548", badgeText: "#4A3324", darkBg: "#231710",
};
export const THEME_PRESETS: ThemePreset[] = [COFFEE_THEME];
export const DEFAULT_THEME = COFFEE_THEME;

// Legacy arguments are accepted but cannot override the fixed brand.
export function applyThemeVariables(_colors?: Partial<ThemePreset>) {
  void _colors;
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const colors = DEFAULT_THEME;
  root.style.setProperty("--color-brand-500", colors.primary);
  root.style.setProperty("--color-brand-600", colors.primaryHover);
  root.style.setProperty("--color-brand-50", colors.primaryLight);
  root.style.setProperty("--color-brand-200", "#E5D8CD");
  root.style.setProperty("--color-brand-400", colors.accent);
  root.style.setProperty("--color-brand-700", colors.badgeText);
  root.style.setProperty("--color-brand-950", colors.darkBg);
}
export function getEffectiveThemeMode(_mode: ThemeMode = "light", _presetType?: string): "light" {
  void _mode;
  void _presetType;
  return "light";
}
export function applyThemeModeClass(_mode: ThemeMode = "light", _presetType?: string) {
  void _mode;
  void _presetType;
  if (typeof document !== "undefined") document.documentElement.classList.remove("dark");
}
