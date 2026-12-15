"use client";

import { broadcastNotificationChange, clearAppBadge } from "@/lib/pwa-badge";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import { 
  LayoutDashboard, 
  Users, 
  FileText, 
  CheckSquare, 
  DollarSign, 
  UserCheck, 
  Bot, 
  BookOpen,
  Wrench, 
  LogOut, 
  Menu, 
  X,
  ChevronRight,
  ChevronDown,
  TrendingUp,
  Settings,
  Clock,
  ShieldCheck,
  Kanban,
  LayoutGrid,
  AlertTriangle,
  BarChart3,
  Calendar,
  CalendarDays,
  CalendarCheck2,
  CalendarPlus,
  CalendarClock,
  Palette,
  Building2,
  SlidersHorizontal,
  Package,
  Activity,
  History,
  KeyRound,
  MessageCircle,
  Mail,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ROLE_LABEL } from "@/lib/format";
import type { Role } from "@prisma/client";
import {
  DEFAULT_MENU_CONFIG,
  findActiveMenuItem,
  isMenuItemActive,
  resolveVisibleMenuModules,
  type MenuItemDefinition,
  type ResolvedMenuModule,
  type SystemMenuConfig,
} from "@/lib/menu-config";
import { TimekeepingModal } from "@/components/timekeeping/TimekeepingModal";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { InstallPwaButton } from "@/components/pwa/InstallPwaButton";
import { ChatQuickPopover } from "@/components/chat/ChatQuickPopover";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { resolveShellPermissions } from "./resolve-shell-permissions";
import { AiFloatingAssistant } from "@/modules/ai/components/AiFloatingAssistant";
import { FloatingChatWidget } from "@/modules/chat/components/FloatingChatWidget";

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  TrendingUp,
  Users,
  FileText,
  CheckSquare,
  DollarSign,
  UserCheck,
  Bot,
  BookOpen,
  Wrench,
  Settings,
  Menu,
  ShieldCheck,
  Kanban,
  LayoutGrid,
  AlertTriangle,
  BarChart3,
  Calendar,
  CalendarDays,
  CalendarCheck2,
  CalendarPlus,
  CalendarClock,
  Palette,
  Building2,
  SlidersHorizontal,
  Package,
  Clock,
  Activity,
  History,
  KeyRound,
  MessageCircle,
  Mail,
};

type ShellProps = {
  user: {
    id: string;
    name: string;
    email: string;
    role: Role;
    roles?: string[];
    effectivePermissions?: string[];
    avatarUrl?: string | null;
  };
  companyProfile?: {
    name: string;
    slogan?: string | null;
    logoUrl?: string | null;
  };
  menuConfig?: SystemMenuConfig;
  rolePermissionsMap?: Record<string, string[]>;
  signOutAction: (data: FormData) => Promise<void>;
  children: React.ReactNode;
};

type ContextualNavigationProps = {
  module: ResolvedMenuModule;
  activeItem?: MenuItemDefinition;
};

type ContextualNavigationEntry =
  | { type: "item"; item: MenuItemDefinition }
  | { type: "group"; groupId: string };

function ContextualNavigation({ module, activeItem }: ContextualNavigationProps) {
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const navigationRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const closeWhenClickingOutside = (event: PointerEvent) => {
      if (!navigationRef.current?.contains(event.target as Node)) {
        setOpenGroupId(null);
      }
    };
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenGroupId(null);
    };

    document.addEventListener("pointerdown", closeWhenClickingOutside);
    document.addEventListener("keydown", closeWithEscape);
    return () => {
      document.removeEventListener("pointerdown", closeWhenClickingOutside);
      document.removeEventListener("keydown", closeWithEscape);
    };
  }, []);

  const groupsById = useMemo(
    () => new Map(module.groups.map((group) => [group.id, group])),
    [module.groups]
  );
  const entries = useMemo(() => {
    const result: ContextualNavigationEntry[] = [];
    const renderedGroups = new Set<string>();

    for (const item of module.items) {
      const groupId = item.navigationGroupId;
      if (groupId && groupsById.has(groupId)) {
        if (!renderedGroups.has(groupId)) {
          renderedGroups.add(groupId);
          result.push({ type: "group", groupId });
        }
      } else {
        result.push({ type: "item", item });
      }
    }

    return result;
  }, [groupsById, module.items]);

  const linkClassName = (active: boolean) =>
    cn(
      "flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-inset",
      active
        ? "border-brand-500 bg-brand-50 text-brand-700"
        : "border-transparent text-zinc-500 hover:border-brand-200 hover:bg-brand-50/60 hover:text-brand-700"
    );

  return (
    <div ref={navigationRef} className="flex items-center gap-1 overflow-x-auto md:overflow-visible scrollbar-none">
      {entries.map((entry) => {
        if (entry.type === "item") {
          const item = entry.item;
          const Icon = ICON_MAP[item.iconName] || LayoutDashboard;
          const active = activeItem?.id === item.id;
          return (
            <Link
              key={item.id}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={linkClassName(active)}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </Link>
          );
        }

        const group = groupsById.get(entry.groupId);
        if (!group) return null;
        const groupItems = module.items.filter(
          (item) => item.navigationGroupId === group.id
        );
        const active = groupItems.some((item) => item.id === activeItem?.id);
        const open = openGroupId === group.id;
        const GroupIcon = ICON_MAP[group.iconName] || Settings;
        const menuId = `context-menu-${module.id}-${group.id}`;

        return (
          <div key={group.id} className="relative shrink-0">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={open}
              aria-controls={menuId}
              onClick={() => setOpenGroupId(open ? null : group.id)}
              className={linkClassName(active)}
            >
              <GroupIcon className="h-4 w-4" />
              <span>{group.label}</span>
              <ChevronDown
                className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")}
              />
            </button>

            {open && (
              <div
                id={menuId}
                role="menu"
                className="fixed left-4 right-4 top-[7.25rem] z-50 overflow-hidden rounded-xl border border-brand-200 bg-white p-1.5 shadow-lg shadow-brand-950/10 md:absolute md:left-0 md:right-auto md:top-full md:mt-1 md:min-w-64"
              >
                {groupItems.map((item) => {
                  const ItemIcon = ICON_MAP[item.iconName] || Settings;
                  const itemActive = activeItem?.id === item.id;
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      role="menuitem"
                      aria-current={itemActive ? "page" : undefined}
                      onClick={() => setOpenGroupId(null)}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                        itemActive
                          ? "bg-brand-50 text-brand-700"
                          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
                      )}
                    >
                      <ItemIcon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function AppShell({
  user,
  companyProfile = { name: "DHP ERP/CRM", slogan: "Hệ thống quản trị hợp nhất", logoUrl: null },
  menuConfig = DEFAULT_MENU_CONFIG,
  rolePermissionsMap,
  signOutAction,
  children,
}: ShellProps) {
  async function signOutWithBadge(data: FormData) {
    clearAppBadge(user.id);
    broadcastNotificationChange("logout", user.id);
    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) data.set("webPushEndpoint", subscription.endpoint);
    } catch { /* Signing out still works if push is unavailable. */ }
    await signOutAction(data);
  }

  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentQuery = searchParams.toString();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [timekeepingOpen, setTimekeepingOpen] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const companyLogoUrl = companyProfile.logoUrl === "/logo.png" ? null : companyProfile.logoUrl;

  // Compute User Permissions dynamically (Hỗ trợ Direct Overrides + Multi-Role)
  const userPermissions = useMemo(() => {
    const roles = user.roles && user.roles.length > 0 ? user.roles : [user.role];
    return resolveShellPermissions({
      effectivePermissions: user.effectivePermissions,
      roles,
      rolePermissionsMap,
    });
  }, [user.role, user.roles, user.effectivePermissions, rolePermissionsMap]);

  // Sidebar modules and their secondary items share the same RBAC resolution.
  const visibleMenuModules = useMemo(() => {
    return resolveVisibleMenuModules(
      { id: user.id, role: user.role, permissions: userPermissions },
      menuConfig
    );
  }, [user.id, user.role, userPermissions, menuConfig]);

  const activeModule = useMemo(
    () =>
      visibleMenuModules.find((module) =>
        module.items.some((item) => isMenuItemActive(item, pathname, currentQuery))
      ),
    [currentQuery, pathname, visibleMenuModules]
  );

  const activeMenuItem = useMemo(
    () => findActiveMenuItem(pathname, activeModule?.items, currentQuery),
    [currentQuery, pathname, activeModule]
  );
  const pageLabel = pathname === "/profile"
    ? "Hồ sơ cá nhân"
    : activeModule?.label ?? activeMenuItem?.label ?? "Trang hiện tại";

  return (
    <div className="app-shell flex h-dvh shrink-0 overflow-hidden bg-brand-50 font-sans">
      {/* Desktop Sidebar */}
      <aside
        className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 text-white border-r border-brand-700/20 shadow-lg shadow-brand-950/10"
        style={{ background: "var(--sidebar-gradient)" }}
      >
        <div className="flex items-center gap-3 px-5 h-16 border-b border-white/15 shrink-0">
          {companyLogoUrl && !logoError ? (
            <Image
              src={companyLogoUrl}
              alt="Logo"
              width={36}
              height={36}
              className="h-9 w-9 object-contain rounded-lg shrink-0"
              onError={() => setLogoError(true)}
              unoptimized
            />
          ) : (
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-brand-700 font-bold  shrink-0 text-xs">
              {companyProfile.name ? companyProfile.name.charAt(0).toUpperCase() : "D"}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <span
              className="font-semibold text-sm leading-snug text-white block truncate"
              title={companyProfile.name}
            >
              {companyProfile.name}
            </span>
          </div>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {visibleMenuModules.map((module) => {
            const Icon = ICON_MAP[module.iconName] || LayoutDashboard;
            const active = module.id === activeModule?.id;
            const href = module.items[0].href;
            return (
              <Link
                key={module.id}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-lg transition-colors duration-150 group relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-brand-600",
                  active
                    ? "bg-brand-50 text-brand-700 shadow-sm font-semibold"
                    : "text-white/85 hover:text-white hover:bg-white/15"
                )}
              >
                <Icon className={cn("h-4 w-4 shrink-0 transition-transform ", active ? "text-brand-500" : "text-white/80 group-hover:text-white")} />
                <span className="min-w-0 flex-1 truncate">{module.label}</span>
                {active && (
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-brand-500">
                    <ChevronRight className="h-4 w-4" />
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Footer actions */}
        <div className="p-4 border-t border-white/20 bg-black/10">
          <button
            type="button"
            onClick={() => setTimekeepingOpen(true)}
            className="mb-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-3 text-xs font-bold text-white shadow-sm transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            title="Mở giao diện chấm công"
          >
            <Clock className="h-3.5 w-3.5" />
            Chấm công
          </button>

          <form action={signOutWithBadge}>
            <button className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 hover:border-white/40 bg-white/10 hover:bg-white/20 px-3 py-2 text-xs font-semibold text-white hover:text-white transition-all cursor-pointer">
              <LogOut className="h-3.5 w-3.5" />
              Đăng xuất
            </button>
          </form>
        </div>
      </aside>

      {/* Mobile Drawer (Overlay) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
          <div
            className="relative flex w-full max-w-xs flex-1 flex-col text-white p-6 shadow-2xl animate-in slide-in-from-left duration-250 border-r border-white/20"
            style={{ background: "var(--sidebar-gradient)" }}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/20">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                {companyLogoUrl && !logoError ? (
                  <Image
                    src={companyLogoUrl}
                    alt="Logo"
                    width={32}
                    height={32}
                    className="h-8 w-8 object-contain rounded-lg shrink-0"
                    onError={() => setLogoError(true)}
                    unoptimized
                  />
                ) : (
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-brand-700 font-bold  shrink-0 text-sm">
                    {companyProfile.name ? companyProfile.name.charAt(0).toUpperCase() : "D"}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <span
                    className="font-semibold text-xs text-white block line-clamp-2 leading-snug"
                    title={companyProfile.name}
                  >
                    {companyProfile.name}
                  </span>
                </div>
              </div>
              <button aria-label="Đóng menu điều hướng" onClick={() => setMobileMenuOpen(false)} className="rounded-lg p-1 hover:bg-white/10 text-white/80 hover:text-white shrink-0 ml-2">
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 py-6 space-y-1.5 overflow-y-auto">
              {visibleMenuModules.map((module) => {
                const Icon = ICON_MAP[module.iconName] || LayoutDashboard;
                const active = module.id === activeModule?.id;
                const href = module.items[0].href;
                return (
                  <Link
                    key={module.id}
                    href={href}
                aria-current={active ? "page" : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      "flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-lg transition-colors duration-150 group relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-brand-600",
                      active
                        ? "bg-brand-50 text-brand-700 shadow-sm font-semibold"
                        : "text-white/85 hover:text-white hover:bg-white/15"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{module.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="pt-6 border-t border-white/20">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setTimekeepingOpen(true);
                }}
                className="mb-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-3 text-xs font-bold text-white shadow-sm transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                title="Mở giao diện chấm công"
              >
                <Clock className="h-3.5 w-3.5" />
                Chấm công
              </button>
              <form action={signOutWithBadge}>
                <button className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 hover:border-white/40 bg-white/10 hover:bg-white/20 px-3 py-2 text-xs font-semibold text-white hover:text-white transition-all cursor-pointer">
                  <LogOut className="h-3.5 w-3.5" />
                  Đăng xuất
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:pl-64">
        {/* Top Header */}
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-4 md:px-6">
          <button aria-label="Mở menu điều hướng" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(true)} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 md:hidden">
            <Menu className="h-6 w-6" />
          </button>
          
          <div className="flex items-center gap-1.5 text-sm text-zinc-500 font-medium min-w-0 flex-1">
            <span className="hidden lg:block truncate max-w-[220px]">{companyProfile.name}</span>
            <ChevronRight className="hidden lg:block h-3.5 w-3.5 text-zinc-400 shrink-0" />
            <span className="text-zinc-800 truncate">
              {pageLabel}
            </span>
            {activeMenuItem && activeMenuItem.label !== activeModule?.label && (
              <>
                <ChevronRight className="hidden sm:block h-3.5 w-3.5 text-zinc-400 shrink-0" />
                <span className="hidden sm:block text-zinc-800 truncate">
                  {activeMenuItem.label}
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-3">
            <ChatQuickPopover />
            <Link
              href="/calendar"
              title="Mở lịch công việc"
              aria-label="Mở lịch công việc"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200/80 text-zinc-500 transition-colors hover:bg-brand-50 hover:text-brand-600"
            >
              <CalendarDays className="h-5 w-5" />
            </Link>
            <NotificationBell key={user.id} account={user.id} />
            <InstallPwaButton />
            <Link
              href="/profile"
              className="flex items-center gap-2 text-right rounded-lg p-1.5 hover:bg-brand-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 cursor-pointer"
              title="Mở hồ sơ cá nhân"
            >
              <div className="hidden sm:flex flex-col text-right">
                <span className="font-semibold text-xs text-zinc-800">{user.name}</span>
                <span className="text-[10px] text-zinc-500">{ROLE_LABEL[user.role] || user.role}</span>
              </div>
              <UserAvatar
                name={user.name}
                avatarUrl={user.avatarUrl}
                className="h-8 w-8 border-brand-200 bg-brand-50 text-xs text-brand-700"
                imageSizes="32px"
              />
            </Link>
          </div>
        </header>

        {/* Contextual secondary navigation for the active module */}
        {activeModule && (activeModule.items.length > 1 || activeModule.groups.length > 0) && (
          <nav
            aria-label={`Menu ${activeModule.label}`}
            className="shrink-0 border-b border-zinc-200 bg-white px-4 md:px-6"
          >
            <ContextualNavigation
              key={activeModule.id}
              module={activeModule}
              activeItem={activeMenuItem}
            />
          </nav>
        )}

        {/* Content Container */}
        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 md:p-6 bg-brand-50/60">
          {children}
        </main>
      </div>

      {/* Employee Timekeeping Modal */}
      <TimekeepingModal
        isOpen={timekeepingOpen}
        onClose={() => setTimekeepingOpen(false)}
        user={{
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        }}
      />

      {(user.role === "CEO" || userPermissions.includes("ai.chat")) && !pathname.startsWith("/assistant") && (
        <AiFloatingAssistant />
      )}

      {!pathname.startsWith("/messages") && <FloatingChatWidget canUseAi={user.role === "CEO" || userPermissions.includes("ai.chat")} />}
    </div>
  );
}
