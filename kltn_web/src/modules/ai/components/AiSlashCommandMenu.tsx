"use client";

import {
  BarChart3,
  CircleHelp,
  Download,
  LayoutDashboard,
  Search,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState, type RefObject } from "react";
import { AI_SLASH_COMMANDS, type AiSlashCommandName } from "../slash-commands";

type AiSlashCommandMenuProps = {
  value: string;
  onSelect: (value: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  compact?: boolean;
};

const COMMAND_ICONS: Record<AiSlashCommandName, LucideIcon> = {
  ask: Search,
  analytics: BarChart3,
  dashboard: LayoutDashboard,
  export: Download,
  help: CircleHelp,
};

function getMatchingCommands(value: string) {
  const trimmed = value.trimStart();
  if (!trimmed.startsWith("/") || /\s/.test(trimmed)) return [];
  const keyword = trimmed.slice(1).toLowerCase();
  return AI_SLASH_COMMANDS.filter((command) => command.name.startsWith(keyword));
}

function commandInput(name: AiSlashCommandName): string {
  return `/${name} `;
}

export function AiSlashCommandMenu({
  value,
  onSelect,
  inputRef,
  compact = false,
}: AiSlashCommandMenuProps) {
  const commands = useMemo(() => getMatchingCommands(value), [value]);
  const [activeIndex, setActiveIndex] = useState(0);
  const selectedIndex = Math.min(activeIndex, Math.max(commands.length - 1, 0));
  const menuId = compact ? "floating-ai-slash-commands" : "ai-slash-commands";

  useEffect(() => {
    const input = inputRef.current;
    if (!input || commands.length === 0) return;

    const activeOptionId = `${menuId}-${commands[selectedIndex].name}`;
    input.setAttribute("aria-activedescendant", activeOptionId);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        setActiveIndex((current) => (Math.min(current, commands.length - 1) + 1) % commands.length);
        return;
      }

      if (event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        setActiveIndex((current) => {
          const safeIndex = Math.min(current, commands.length - 1);
          return (safeIndex - 1 + commands.length) % commands.length;
        });
        return;
      }

      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        onSelect(commandInput(commands[selectedIndex].name));
      }
    };

    input.addEventListener("keydown", handleKeyDown);
    return () => {
      input.removeEventListener("keydown", handleKeyDown);
      input.removeAttribute("aria-activedescendant");
    };
  }, [commands, inputRef, menuId, onSelect, selectedIndex]);

  if (commands.length === 0) return null;

  return (
    <div
      id={menuId}
      role="listbox"
      aria-label="Lệnh Trợ lý AI"
      className="absolute bottom-full left-0 right-0 z-20 mb-2 overflow-hidden rounded-xl border border-zinc-300 bg-white p-2 shadow-xl dark:border-zinc-700 dark:bg-zinc-950"
    >
      <div className="max-h-72 space-y-1 overflow-y-auto">
        {commands.map((command, index) => {
          const Icon = COMMAND_ICONS[command.name];
          const isActive = index === selectedIndex;

          return (
            <button
              id={`${menuId}-${command.name}`}
              key={command.name}
              type="button"
              role="option"
              aria-selected={isActive}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSelect(commandInput(command.name))}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm outline-none transition-colors ${
                isActive
                  ? "bg-zinc-100 text-zinc-950 dark:bg-zinc-800 dark:text-white"
                  : "text-zinc-800 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
              }`}
            >
              <Icon className="h-4.5 w-4.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              <span className="min-w-0">
                <span className="font-medium">/{command.name}</span>
                <span className="ml-2 text-zinc-500 dark:text-zinc-400">
                  {command.description}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="px-3 pb-1 pt-2 text-[11px] text-zinc-500 dark:text-zinc-400">
        Dùng ↑ ↓ để di chuyển, Enter để chọn
      </p>
    </div>
  );
}
