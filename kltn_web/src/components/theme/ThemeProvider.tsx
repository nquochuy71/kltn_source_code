"use client";

import { createContext, useContext, useEffect } from "react";
import { ThemePreset, ThemeMode, applyThemeVariables, applyThemeModeClass, DEFAULT_THEME } from "@/lib/theme-presets";

type ThemeContextType = {
  currentTheme: ThemePreset;
  setTheme: (preset: ThemePreset) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setCustomTheme: (colors: { primary: string; primaryHover: string; primaryLight: string; accent: string; badgeText: string; darkBg?: string }) => void;
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({
  children,
  initialThemeJson,
}: {
  children: React.ReactNode;
  initialThemeJson?: string | null;
}) {
  // Ignore persisted preferences: fixed branding applies on every route.
  void initialThemeJson;
  const currentTheme = DEFAULT_THEME;
  const resetTheme = () => {
    applyThemeVariables();
    applyThemeModeClass();
  };
  useEffect(resetTheme, []);
  const setTheme = resetTheme;
  const setThemeMode = resetTheme;
  const setCustomTheme = resetTheme;

  return (
    <ThemeContext.Provider value={{ currentTheme, setTheme, setThemeMode, setCustomTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
