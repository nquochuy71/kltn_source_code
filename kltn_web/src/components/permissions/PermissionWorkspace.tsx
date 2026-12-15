"use client";

import { useState } from "react";
import { RoleMatrixEditor, type RoleMatrixProps } from "./RoleMatrixEditor";
import { UserMatrixEditor } from "./UserMatrixEditor";
import type { AdminPermissionsMatrixData } from "@/modules/admin/permissions-actions";
import type { RoleAssignableUser } from "@/modules/settings/roles-actions";
import { cn } from "@/lib/utils";

export function PermissionWorkspace({
  roles,
  overrides,
  initialView,
  currentUserId,
}: {
  roles?: RoleMatrixProps;
  overrides?: AdminPermissionsMatrixData;
  initialView: "roles" | "permissions";
  currentUserId: string;
}) {
  const [view, setView] = useState(initialView);
  const [savedRoleMap, setSavedRoleMap] = useState(
    roles?.initialPermissions ?? overrides?.rolePermissions ?? {},
  );
  const [members, setMembers] = useState<RoleAssignableUser[] | undefined>(
    roles?.initialUsers,
  );
  const currentOverrides = overrides && {
    ...overrides,
    users: overrides.users.map((u) => {
      const membership = members?.find((member) => member.id === u.id);
      const secondaryRoles =
        membership?.supplementaryRoleCodes ?? u.secondaryRoles;
      return {
        ...u,
        secondaryRoles,
        rolePermissions: [
          ...new Set(
            [u.role, ...secondaryRoles].flatMap(
              (code) => savedRoleMap[code] ?? [],
            ),
          ),
        ],
      };
    }),
  };
  return (
    <div className="space-y-5">
      <div
        role="group"
        aria-label="Góc nhìn ma trận"
        className="inline-flex rounded-xl border border-brand-200 bg-brand-50 p-1"
      >
        {(
          [
            ["roles", "Theo vai trò", !!roles],
            ["permissions", "Theo nhân sự & ngoại lệ", !!overrides],
          ] as const
        ).map(([id, label, allowed]) => (
          <button
            type="button"
            key={id}
            disabled={!allowed}
            aria-pressed={view === id}
            onClick={() => setView(id)}
            title={allowed ? label : "Bạn chưa có quyền truy cập góc nhìn này"}
            className={cn(
              "rounded-lg px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-brand-500",
              view === id
                ? "bg-white text-brand-700 shadow-sm"
                : "text-zinc-500 hover:text-brand-700",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {roles && (
        <div hidden={view !== "roles"}>
          <RoleMatrixEditor
            {...roles}
            onPermissionsSaved={setSavedRoleMap}
            onMembersSaved={setMembers}
          />
        </div>
      )}
      {currentOverrides && (
        <div hidden={view !== "permissions"}>
          <UserMatrixEditor
            data={currentOverrides}
            currentUserId={currentUserId}
          />
        </div>
      )}
    </div>
  );
}
