"use client";

import { useState, useTransition } from "react";
import { 
  Globe, 
  Users, 
  User, 
  Eye, 
  EyeOff, 
  RotateCcw, 
  Save, 
  Layers,
  Sparkles
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { SystemMenuConfig, MenuItemDefinition } from "@/lib/menu-config";
import type { CustomRoleDef } from "@/modules/settings/roles-actions";
import { saveMenuConfigAction, resetMenuConfigAction } from "@/modules/settings/menu-actions";

type Props = {
  initialConfig: SystemMenuConfig;
  baseMenuItems: MenuItemDefinition[];
  users: { id: string; name: string; email: string; role: string }[];
  roles: CustomRoleDef[];
};

type ConfigScope = "global" | "role" | "user";

export function MenuConfigurator({
  initialConfig,
  baseMenuItems,
  users,
  roles,
}: Props) {
  const [config, setConfig] = useState<SystemMenuConfig>(initialConfig);
  const [scope, setScope] = useState<ConfigScope>("global");
  const [selectedRole, setSelectedRole] = useState<string>("SALES");
  const [selectedUserId, setSelectedUserId] = useState<string>(users[0]?.id || "");
  const [isPending, startTransition] = useTransition();

  const activeUser = users.find((u) => u.id === selectedUserId);

  // Toggle Global Hide
  const handleToggleGlobalHide = (menuId: string) => {
    const isHidden = config.globalHiddenIds.includes(menuId);
    const updatedGlobal = isHidden
      ? config.globalHiddenIds.filter((id) => id !== menuId)
      : [...config.globalHiddenIds, menuId];

    const newConfig: SystemMenuConfig = {
      ...config,
      globalHiddenIds: updatedGlobal,
    };

    setConfig(newConfig);
    startTransition(async () => {
      const res = await saveMenuConfigAction(newConfig);
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.error);
      }
    });
  };

  // Toggle Role Menu Override
  const handleToggleRoleOverride = (roleCode: string, menuId: string, state: boolean | undefined) => {
    const currentRoleMap = { ...(config.roleMenuConfigs[roleCode] || {}) };
    if (state === undefined) {
      delete currentRoleMap[menuId]; // Back to default
    } else {
      currentRoleMap[menuId] = state;
    }

    const newConfig: SystemMenuConfig = {
      ...config,
      roleMenuConfigs: {
        ...config.roleMenuConfigs,
        [roleCode]: currentRoleMap,
      },
    };

    setConfig(newConfig);
    startTransition(async () => {
      const res = await saveMenuConfigAction(newConfig);
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.error);
      }
    });
  };

  // Toggle User Menu Override
  const handleToggleUserOverride = (userId: string, menuId: string, state: boolean | undefined) => {
    const currentUserMap = { ...(config.userMenuConfigs[userId] || {}) };
    if (state === undefined) {
      delete currentUserMap[menuId]; // Back to default
    } else {
      currentUserMap[menuId] = state;
    }

    const newConfig: SystemMenuConfig = {
      ...config,
      userMenuConfigs: {
        ...config.userMenuConfigs,
        [userId]: currentUserMap,
      },
    };

    setConfig(newConfig);
    startTransition(async () => {
      const res = await saveMenuConfigAction(newConfig);
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.error);
      }
    });
  };

  const handleSaveConfig = () => {
    startTransition(async () => {
      const res = await saveMenuConfigAction(config);
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.error);
      }
    });
  };

  const handleResetConfig = () => {
    if (!confirm("Bạn có chắc chắn muốn đặt lại toàn bộ cấu hình Menu về mặc định ban đầu?")) {
      return;
    }
    startTransition(async () => {
      const res = await resetMenuConfigAction();
      if (res.success) {
        toast.success(res.message);
        setConfig({ globalHiddenIds: [], roleMenuConfigs: {}, userMenuConfigs: {} });
      } else {
        toast.error(res.error);
      }
    });
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800 md:flex-row md:items-center">
        <div>
          <p className="mt-1">
            Quy tắc 3 cấp độ: Tùy biến Người dùng &gt; Tùy biến Vai trò &gt; Ẩn Toàn hệ thống &gt; Quyền hạn Mặc định.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={isPending}
            onClick={handleResetConfig}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-all  disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" />
            Đặt lại mặc định
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={handleSaveConfig}
            className="flex items-center gap-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold text-xs px-4 py-2 transition-all   disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {isPending ? "Đang lưu..." : "Lưu cấu hình Menu"}
          </button>
        </div>
      </header>

      {/* Scope Selector Tabs */}
      <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4  space-y-4">
        <span className="text-xs font-semibold text-zinc-500 block uppercase tracking-wider">Chọn cấp độ tùy biến:</span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setScope("global")}
            className={cn(
              "flex items-center gap-3 p-3.5 rounded-lg border text-left transition-all",
              scope === "global"
                ? "bg-brand-50/50 dark:bg-brand-950/30 border-brand-500 text-brand-700 dark:text-brand-400 font-semibold "
                : "bg-zinc-50/40 dark:bg-zinc-900/40 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100/60"
            )}
          >
            <Globe className="h-5 w-5 text-brand-500 shrink-0" />
            <div>
              <span className="text-xs font-bold block">1. Ẩn Toàn Hệ Thống</span>
              <span className="text-[10px] text-zinc-400 block">Tắt module trên toàn công ty</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setScope("role")}
            className={cn(
              "flex items-center gap-3 p-3.5 rounded-lg border text-left transition-all",
              scope === "role"
                ? "bg-brand-50/50 dark:bg-brand-950/30 border-brand-500 text-brand-700 dark:text-brand-400 font-semibold "
                : "bg-zinc-50/40 dark:bg-zinc-900/40 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100/60"
            )}
          >
            <Users className="h-5 w-5 text-brand-500 shrink-0" />
            <div>
              <span className="text-xs font-bold block">2. Tùy biến Theo Vai Trò</span>
              <span className="text-[10px] text-zinc-400 block">Chỉnh menu theo nhóm vai trò</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setScope("user")}
            className={cn(
              "flex items-center gap-3 p-3.5 rounded-lg border text-left transition-all",
              scope === "user"
                ? "bg-brand-50/50 dark:bg-brand-950/30 border-brand-500 text-brand-700 dark:text-brand-400 font-semibold "
                : "bg-zinc-50/40 dark:bg-zinc-900/40 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100/60"
            )}
          >
            <User className="h-5 w-5 text-brand-500 shrink-0" />
            <div>
              <span className="text-xs font-bold block">3. Theo Người Dùng Cụ Thể</span>
              <span className="text-[10px] text-zinc-400 block">Cấp riêng / Ẩn riêng từng cá nhân</span>
            </div>
          </button>
        </div>

        {/* Target Sub-Selectors */}
        {scope === "role" && (
          <div className="pt-3 border-t border-zinc-100 dark:border-zinc-900 flex items-center gap-3">
            <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">Chọn Vai trò cần chỉnh:</span>
            <select
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value)}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
            >
              {roles.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name} ({r.code})
                </option>
              ))}
            </select>
          </div>
        )}

        {scope === "user" && (
          <div className="pt-3 border-t border-zinc-100 dark:border-zinc-900 flex items-center gap-3">
            <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">Chọn Nhân sự cần chỉnh:</span>
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none max-w-xs"
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} — {u.email} ({u.role})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Interactive Menu List */}
      <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6  space-y-4">
        <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-900 pb-3">
          <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
            <Layers className="h-4 w-4 text-brand-500" />
            <span>Danh sách các Mục Menu Điều Hướng</span>
          </h2>
          <span className="text-xs text-zinc-400">
            {scope === "global" && "Đang chỉnh mức: TOÀN HỆ THỐNG"}
            {scope === "role" && `Đang chỉnh mức: VAI TRÒ (${selectedRole})`}
            {scope === "user" && `Đang chỉnh mức: NHÂN SỰ (${activeUser?.name})`}
          </span>
        </div>

        <div className="divide-y divide-zinc-100 dark:divide-zinc-900">
          {baseMenuItems.map((item) => {
            const isGlobalHidden = config.globalHiddenIds.includes(item.id);
            const roleOverride = config.roleMenuConfigs[selectedRole]?.[item.id];
            const userOverride = config.userMenuConfigs[selectedUserId]?.[item.id];

            return (
              <div key={item.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 group">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 font-mono text-xs">
                    {item.href}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-zinc-900 dark:text-zinc-100 block">{item.label}</span>
                      {item.id === "settings" && isGlobalHidden && (
                        <span className="text-[10px] bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200/50 px-2 py-0.5 rounded-md font-medium">
                          CEO/Admin luôn giữ lại
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-zinc-400 block font-mono">
                      Quyền bắt buộc: {item.requiredAnyPermissions?.join(" hoặc ") || item.requiredPermission || "Không yêu cầu (Tự do)"}
                    </span>
                  </div>
                </div>

                {/* Scope Action Buttons */}
                <div className="flex items-center gap-2">
                  {/* SCOPE 1: GLOBAL */}
                  {scope === "global" && (
                    <button
                      type="button"
                      onClick={() => handleToggleGlobalHide(item.id)}
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all border",
                        isGlobalHidden
                          ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400 border-red-200/60"
                          : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border-emerald-200/60"
                      )}
                    >
                      {isGlobalHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      <span>{isGlobalHidden ? "Đã Ẩn Toàn Hệ Thống" : "Đang Hoạt Động (Hiển Thị)"}</span>
                    </button>
                  )}

                  {/* SCOPE 2: ROLE */}
                  {scope === "role" && (
                    <div className="flex items-center gap-1 bg-zinc-100 dark:bg-zinc-900 p-1 rounded-lg">
                      <button
                        type="button"
                        onClick={() => handleToggleRoleOverride(selectedRole, item.id, undefined)}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-xs font-medium transition-all",
                          roleOverride === undefined
                            ? "bg-white dark:bg-zinc-800 text-brand-600 dark:text-brand-400 font-bold "
                            : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                        )}
                      >
                        Mặc định (Theo Quyền)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleRoleOverride(selectedRole, item.id, true)}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-xs font-medium transition-all",
                          roleOverride === true
                            ? "bg-emerald-500 text-white font-bold "
                            : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                        )}
                      >
                        Ép Hiển Thị
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleRoleOverride(selectedRole, item.id, false)}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-xs font-medium transition-all",
                          roleOverride === false
                            ? "bg-red-500 text-white font-bold "
                            : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                        )}
                      >
                        Ẩn
                      </button>
                    </div>
                  )}

                  {/* SCOPE 3: USER */}
                  {scope === "user" && (
                    <div className="flex items-center gap-1 bg-zinc-100 dark:bg-zinc-900 p-1 rounded-lg">
                      <button
                        type="button"
                        onClick={() => handleToggleUserOverride(selectedUserId, item.id, undefined)}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-xs font-medium transition-all",
                          userOverride === undefined
                            ? "bg-white dark:bg-zinc-800 text-brand-600 dark:text-brand-400 font-bold "
                            : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                        )}
                      >
                        Theo Vai trò/Quyền
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleUserOverride(selectedUserId, item.id, true)}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-xs font-medium transition-all",
                          userOverride === true
                            ? "bg-emerald-500 text-white font-bold "
                            : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                        )}
                      >
                        Cấp Quyền Riêng (Hiện)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleUserOverride(selectedUserId, item.id, false)}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-xs font-medium transition-all",
                          userOverride === false
                            ? "bg-red-500 text-white font-bold "
                            : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                        )}
                      >
                        Ẩn Riêng
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Multi-tier Resolution Explanation */}
      <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5  space-y-2">
        <h4 className="font-bold text-xs text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-brand-500" />
          <span>Sơ đồ Đánh giá Quyền Hạn & Hiển Thị Menu (Resolution Order):</span>
        </h4>
        <div className="text-xs text-zinc-600 dark:text-zinc-400 space-y-1 pl-6 list-disc">
          <p>1. <strong>Cấu hình Nhân sự (User Override):</strong> Nếu nhân sự được &quot;Cấp Quyền Riêng&quot; ➔ Menu sẽ luôn HIỆN (kể cả khi vai trò bị ẩn).</p>
          <p>2. <strong>Cấu hình Vai trò (Role Override):</strong> Nếu vai trò được cấu hình ➔ Sử dụng trạng thái cấu hình của Vai trò.</p>
          <p>3. <strong>Ẩn Toàn Hệ Thống (Global Hide):</strong> Nếu một module bị đánh dấu Ẩn toàn công ty ➔ Mọi vai trò và nhân sự đều không thấy menu đó.</p>
          <p>4. <strong>Mặc định theo Phân quyền (Permission Default):</strong> Nếu không có tùy biến ➔ Hệ thống tự tra cứu ma trận quyền trong phân hệ Vai trò & Phân quyền để quyết định ẩn/hiện.</p>
        </div>
      </div>
    </div>
  );
}
