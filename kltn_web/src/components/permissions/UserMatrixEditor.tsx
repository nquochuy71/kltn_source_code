"use client";

import { useEffect, useState, useTransition } from "react";
import { RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { PermissionMatrix } from "./PermissionMatrix";
import {
  nextOverride,
  normalizeSearch,
  overrideGranted,
  type OverrideState,
} from "./matrix-model";
import { erpButtonClass } from "@/components/ui/erp-button";
import {
  batchSaveUserPermissionOverridesAction,
  type AdminPermissionsMatrixData,
} from "@/modules/admin/permissions-actions";

export function UserMatrixEditor({
  data,
  currentUserId,
}: {
  data: AdminPermissionsMatrixData;
  currentUserId: string;
}) {
  const confirm = useConfirm();
  const [saved, setSaved] = useState<
    Record<string, Record<string, "ALLOW" | "DENY">>
  >(() => Object.fromEntries(data.users.map((u) => [u.id, u.overrides])));
  const [draft, setDraft] = useState<
    Record<string, Record<string, OverrideState>>
  >({});
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("all");
  const [onlyExceptions, setOnlyExceptions] = useState(false);
  const [page, setPage] = useState(0);
  const [pending, startTransition] = useTransition();
  const count = Object.values(draft).reduce(
    (n, map) => n + Object.keys(map).length,
    0,
  );
  useEffect(() => {
    if (!count) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [count]);
  const filtered = data.users.filter(
    (u) =>
      normalizeSearch(
        `${u.name} ${u.email} ${u.departmentName ?? ""}`,
      ).includes(normalizeSearch(search)) &&
      (department === "all" ||
        (u.departmentName ?? "Chưa phân phòng ban") === department) &&
      (!onlyExceptions ||
        Object.keys(saved[u.id] ?? {}).length ||
        Object.keys(draft[u.id] ?? {}).length),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 12));
  const currentPage = Math.min(page, pages - 1);
  const users = filtered.slice(currentPage * 12, currentPage * 12 + 12);
  const state = (id: string, key: string): OverrideState =>
    draft[id]?.[key] ?? saved[id]?.[key] ?? "INHERIT";
  function stage(id: string, key: string) {
    const user = data.users.find((u) => u.id === id);
    if (!user || user.role === "CEO" || user.secondaryRoles.includes("CEO")) {
      toast.info(
        "Tài khoản CEO có toàn quyền và không nhận ngoại lệ trực tiếp.",
      );
      return;
    }
    if (
      id === currentUserId &&
      ["admin.permissions", "settings.roles"].includes(key)
    ) {
      toast.info(
        "Không thể tự thay đổi quyền quản trị phân quyền của chính mình.",
      );
      return;
    }
    const next = nextOverride(state(id, key));
    setDraft((prev) => {
      const map = { ...(prev[id] ?? {}) };
      if (next === (saved[id]?.[key] ?? "INHERIT")) delete map[key];
      else map[key] = next;
      const result = { ...prev, [id]: map };
      if (!Object.keys(map).length) delete result[id];
      return result;
    });
  }
  async function resetUser(id: string) {
    const user = data.users.find((u) => u.id === id);
    if (!user || user.role === "CEO" || user.secondaryRoles.includes("CEO"))
      return;
    if (
      !(await confirm({
        title: `Đưa ${user.name} về quyền kế thừa?`,
        description:
          "Tất cả ngoại lệ có thể chỉnh sửa của tài khoản, kể cả ngoài bộ lọc hiện tại, sẽ được đánh dấu gỡ. Cần bấm Lưu để áp dụng.",
        confirmLabel: "Đưa về kế thừa",
        variant: "warning",
      }))
    )
      return;
    setDraft((prev) => {
      const changes = { ...(prev[id] ?? {}) };
      for (const permission of data.permissions) {
        const key = permission.key;
        if (
          id === currentUserId &&
          ["admin.permissions", "settings.roles"].includes(key)
        )
          continue;
        if (saved[id]?.[key]) changes[key] = "INHERIT";
        else delete changes[key];
      }
      const next = { ...prev, [id]: changes };
      if (!Object.keys(changes).length) delete next[id];
      return next;
    });
  }
  function save() {
    startTransition(async () => {
      try {
        for (const [id, changes] of Object.entries(draft)) {
          const result = await batchSaveUserPermissionOverridesAction(
            id,
            changes,
          );
          if (!result.success) {
            toast.error(result.error);
            return;
          }
          setSaved((prev) => {
            const map = { ...(prev[id] ?? {}) };
            Object.entries(changes).forEach(([key, value]) => {
              if (value === "INHERIT") delete map[key];
              else map[key] = value;
            });
            return { ...prev, [id]: map };
          });
          setDraft((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
          });
        }
        toast.success("Đã lưu các ngoại lệ quyền.");
      } catch {
        toast.error(
          "Chưa lưu được đầy đủ. Các thay đổi còn lại được giữ để thử lại.",
        );
      }
    });
  }
  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-lg font-semibold">Ma trận nhân sự & ngoại lệ</h2>
        <p className="mt-1 text-xs leading-relaxed text-zinc-500">
          Bấm ô để chuyển: Kế thừa → ALLOW → DENY → Kế thừa. Ngoại lệ chỉ áp
          dụng cho cá nhân, không sửa quyền của nhóm.
        </p>
      </header>
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-brand-200/70 bg-white p-3">
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs">
          Tìm nhân viên
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Tên hoặc email…"
            className="h-10 rounded-lg border border-zinc-200 px-3 text-sm focus-visible:outline-brand-500"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Phòng ban
          <select
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value);
              setPage(0);
            }}
            className="h-10 max-w-56 rounded-lg border border-zinc-200 bg-white px-3"
          >
            <option value="all">Tất cả phòng ban</option>
            {[
              ...new Set(
                data.users.map(
                  (u) => u.departmentName ?? "Chưa phân phòng ban",
                ),
              ),
            ]
              .sort()
              .map((d) => (
                <option key={d}>{d}</option>
              ))}
          </select>
        </label>
        <label className="flex items-center gap-2 py-3 text-xs">
          <input
            type="checkbox"
            checked={onlyExceptions}
            onChange={(e) => {
              setOnlyExceptions(e.target.checked);
              setPage(0);
            }}
            className="accent-brand-500"
          />
          Chỉ người có ngoại lệ
        </label>
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            disabled={!currentPage}
            onClick={() => setPage(currentPage - 1)}
            className={erpButtonClass("secondary", "sm")}
          >
            Trước
          </button>
          <span>
            {currentPage + 1}/{pages}
          </span>
          <button
            type="button"
            disabled={currentPage + 1 >= pages}
            onClick={() => setPage(currentPage + 1)}
            className={erpButtonClass("secondary", "sm")}
          >
            Sau
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-white p-3 shadow-sm">
        <span role="status" className="text-xs text-zinc-600">
          {count} ô ngoại lệ chưa lưu · {filtered.length} nhân viên phù hợp
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={pending || !count}
            onClick={() => setDraft({})}
            className={erpButtonClass("secondary", "sm")}
          >
            <RotateCcw className="h-4 w-4" />
            Hoàn tác
          </button>
          <button
            type="button"
            disabled={pending || !count}
            onClick={save}
            className={erpButtonClass("primary", "sm")}
          >
            <Save className="h-4 w-4" />
            {pending ? "Đang lưu…" : `Lưu ngoại lệ (${count})`}
          </button>
        </div>
      </div>
      <PermissionMatrix
        registry={data.permissions}
        modules={data.modules}
        busy={pending}
        columns={users.map((u) => ({
          id: u.id,
          label: `${u.name} (${u.email})`,
          header: (
            <div
              className="space-y-1"
              title={`${u.name}\n${u.email}\n${u.departmentName ?? ""}`}
            >
              <span className="mx-auto flex h-8 w-8 items-center justify-center rounded-full border border-brand-200 bg-white font-semibold text-brand-700">
                {u.name.charAt(0)}
              </span>
              <span className="block min-h-10 font-semibold leading-snug">
                {u.name}
              </span>
              <span className="block font-mono text-[9px] text-zinc-500">
                {u.role}
              </span>
              <span className="block text-[10px] text-zinc-500">
                {u.departmentName ?? "Chưa phân phòng ban"}
              </span>
              <button
                type="button"
                disabled={
                  pending ||
                  u.role === "CEO" ||
                  u.secondaryRoles.includes("CEO")
                }
                onClick={() => void resetUser(u.id)}
                title={`Gỡ ngoại lệ của ${u.name}, giữ quyền kế thừa nhóm`}
                className="rounded-lg border border-brand-200 bg-white px-1 py-2 text-[0.6rem] text-brand-700 hover:bg-brand-100 disabled:opacity-40"
              >
                Về kế thừa
              </button>
            </div>
          ),
        }))}
        cell={(id, key) => {
          const user = data.users.find((u) => u.id === id)!;
          const effect = state(id, key);
          const ceo =
            user.role === "CEO" || user.secondaryRoles.includes("CEO");
          const selfProtected =
            id === currentUserId &&
            ["admin.permissions", "settings.roles"].includes(key);
          const inherited = user.rolePermissions.includes(key);
          return {
            granted: ceo || overrideGranted(inherited, effect),
            locked: ceo || selfProtected,
            source: effect,
            changed: key in (draft[id] ?? {}),
            description: ceo
              ? "CEO — toàn quyền cố định"
              : selfProtected
                ? "Không thể tự thay đổi quyền quản trị này"
                : effect === "INHERIT"
                  ? `Kế thừa nhóm: ${inherited ? "đã cấp" : "chưa cấp"}. Bấm để đặt ALLOW.`
                  : effect === "ALLOW"
                    ? "ALLOW cá biệt — bấm để đặt DENY"
                    : "DENY cá biệt — bấm để trở về kế thừa",
          };
        }}
        onToggle={stage}
      />
    </div>
  );
}
