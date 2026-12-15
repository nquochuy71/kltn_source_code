"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Copy, Eye, Plus, RotateCcw, Save, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { PermissionMatrix } from "./PermissionMatrix";
import { changedPermissions, normalizeSearch } from "./matrix-model";
import { erpButtonClass } from "@/components/ui/erp-button";
import type { PermissionDefinition } from "@/lib/permissions-registry";
import {
  saveRolePermissionsAction,
  createCustomRoleAction,
  updateCustomRoleAction,
  deleteCustomRoleAction,
  setRoleMembersAction,
  type CustomRoleDef,
  type RoleAssignableUser,
} from "@/modules/settings/roles-actions";

export type RoleMatrixProps = {
  initialRoles: CustomRoleDef[];
  initialPermissions: Record<string, string[]>;
  registry: PermissionDefinition[];
  modules: { code: string; label: string }[];
  initialUsers: RoleAssignableUser[];
  onPermissionsSaved?: (map: Record<string, string[]>) => void;
  onMembersSaved?: (users: RoleAssignableUser[]) => void;
};
const inputClass =
  "h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15";

export function RoleMatrixEditor({
  initialRoles,
  initialPermissions,
  registry,
  modules,
  initialUsers,
  onPermissionsSaved,
  onMembersSaved,
}: RoleMatrixProps) {
  const [roles, setRoles] = useState(initialRoles);
  const [users, setUsers] = useState(initialUsers);
  const [saved, setSaved] = useState(initialPermissions);
  const [draft, setDraft] = useState(initialPermissions);
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<CustomRoleDef | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmation, setConfirmation] = useState<"discard" | "delete" | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const confirmOpener = useRef<HTMLElement>(null);
  const [memberSearch, setMemberSearch] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [form, setForm] = useState({ code: "", name: "", description: "" });
  const [copyFrom, setCopyFrom] = useState("");
  const [copyTo, setCopyTo] = useState("");
  const dirtyRoles = roles.filter(
    (r) =>
      r.code !== "CEO" &&
      changedPermissions(saved[r.code] ?? [], draft[r.code] ?? []),
  );
  const count = dirtyRoles.reduce(
    (n, r) => n + changedPermissions(saved[r.code] ?? [], draft[r.code] ?? []),
    0,
  );
  const memberChanges = selected
    ? changedPermissions(
        users
          .filter(
            (u) =>
              u.primaryRole === selected.code ||
              u.supplementaryRoleCodes.includes(selected.code),
          )
          .map((u) => u.id),
        members,
      )
    : 0;
  const infoChanges = creating
    ? !!(form.code || form.name || form.description)
    : !!selected &&
      (form.name !== selected.name ||
        form.description !== (selected.description ?? ""));
  useEffect(() => {
    if (!count && !memberChanges && !infoChanges) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [count, memberChanges, infoChanges]);
  const memberIds = (code: string) =>
    users
      .filter(
        (u) =>
          u.primaryRole === code || u.supplementaryRoleCodes.includes(code),
      )
      .map((u) => u.id);
  const granted = (code: string, key: string) =>
    code === "CEO" || (draft[code] ?? []).includes(key);
  function stage(code: string, keys: string[], grant: boolean) {
    if (code === "CEO") {
      toast.info("Nhóm CEO luôn sở hữu 100% quyền hạn toàn hệ thống.");
      return;
    }
    setDraft((prev) => {
      const next = new Set(prev[code] ?? []);
      keys.forEach((key) => (grant ? next.add(key) : next.delete(key)));
      return { ...prev, [code]: [...next] };
    });
  }
  function run(action: () => Promise<void>) {
    startTransition(async () => {
      try {
        await action();
      } catch {
        toast.error(
          "Không thể hoàn tất thao tác. Các thay đổi chưa lưu vẫn được giữ lại.",
        );
      }
    });
  }
  function save() {
    run(async () => {
      const nextSaved = { ...saved };
      for (const role of dirtyRoles) {
        const result = await saveRolePermissionsAction(
          role.code,
          draft[role.code] ?? [],
        );
        if (!result.success) {
          toast.error(result.error);
          return;
        }
        nextSaved[role.code] = [...(draft[role.code] ?? [])];
        setSaved({ ...nextSaved });
        onPermissionsSaved?.({ ...nextSaved });
      }
      toast.success(`Đã lưu quyền cho ${dirtyRoles.length} nhóm.`);
    });
  }
  function closeDetails() {
    setSelected(null);
    setCreating(false);
  }
  function askConfirmation(action: "discard" | "delete") {
    confirmOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirmation(action);
  }
  function requestClose() {
    if (pending || confirmation) return;
    if (memberChanges || infoChanges) {
      askConfirmation("discard");
    } else {
      closeDetails();
    }
  }
  function openRole(role: CustomRoleDef) {
    setSelected(role);
    setMembers(memberIds(role.code));
    setMemberSearch("");
    setForm({
      code: role.code,
      name: role.name,
      description: role.description ?? "",
    });
  }
  function saveInfo() {
    run(async () => {
      const result = creating
        ? await createCustomRoleAction(form)
        : await updateCustomRoleAction(form.code, form);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      if (creating) {
        const code = form.code
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9_]/g, "_");
        setRoles((prev) => [
          ...prev,
          {
            code,
            name: form.name.trim(),
            description: form.description.trim(),
            isSystem: false,
          },
        ]);
        setSaved((prev) => ({ ...prev, [code]: [] }));
        setDraft((prev) => ({ ...prev, [code]: [] }));
        setCreating(false);
      } else {
        const role = {
          ...selected!,
          name: form.name.trim(),
          description: form.description.trim(),
        };
        setRoles((prev) => prev.map((r) => (r.code === form.code ? role : r)));
        setSelected(role);
      }
      toast.success(result.message);
    });
  }
  function saveMembers() {
    if (!selected) return;
    run(async () => {
      const result = await setRoleMembersAction(selected.code, members);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      const next = users.map((u) => ({
        ...u,
        supplementaryRoleCodes:
          members.includes(u.id) &&
          u.primaryRole !== selected.code &&
          u.primaryRole !== "CEO"
            ? [...new Set([...u.supplementaryRoleCodes, selected.code])]
            : u.supplementaryRoleCodes.filter((code) => code !== selected.code),
      }));
      setUsers(next);
      onMembersSaved?.(next);
      toast.success(result.message);
    });
  }
  function remove() {
    if (!selected || selected.isSystem) return;
    const role = selected;
    run(async () => {
      const result = await deleteCustomRoleAction(role.code);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setRoles((prev) => prev.filter((r) => r.code !== role.code));
      if (copyFrom === role.code) setCopyFrom("");
      if (copyTo === role.code) setCopyTo("");
      setSelected(null);
      toast.success(result.message);
    });
  }
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Ma trận nhóm quyền</h2>
          <p className="mt-1 text-xs text-zinc-500">
            Bấm Xem chi tiết để chỉnh sửa thông tin vai trò và quản lý thành viên.
          </p>
        </div>
        <button
          ref={createButton}
          disabled={pending}
          type="button"
          aria-haspopup="dialog"
          className={erpButtonClass("secondary", "sm")}
          onClick={(event) => {
            opener.current = event.currentTarget;
            setForm({ code: "", name: "", description: "" });
            setCreating(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Thêm vai trò
        </button>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-white p-3 shadow-sm">
        <span role="status" className="text-xs text-zinc-600">
          {count
            ? `${count} ô thay đổi trong ${dirtyRoles.length} nhóm chưa lưu`
            : "Không có thay đổi chưa lưu"}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={pending || !count}
            onClick={() => setDraft(saved)}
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
            {pending ? "Đang lưu…" : `Lưu quyền hạn (${count})`}
          </button>
        </div>
      </div>
      <PermissionMatrix
        registry={registry}
        modules={modules}
        busy={pending}
        columns={roles.map((role) => ({
          id: role.code,
          label: `${role.name} (${role.code})`,
          header: (
            <div className="space-y-2">
              <span className="flex min-h-[40px] items-center justify-center text-xs font-semibold leading-snug">
                {role.name}
              </span>
              <span className="block whitespace-nowrap font-mono text-[0.6rem] tracking-tight text-brand-700">
                {role.code}
              </span>
              {role.code === "CEO" ? (
                <span className="flex h-[32px] flex-col items-center justify-center gap-1 text-[0.6rem] text-amber-800">
                  <ShieldCheck className="h-4 w-4" />
                  Toàn quyền
                </span>
              ) : (
                <span className="flex h-[32px] items-center justify-center text-xs text-zinc-500">
                  {
                    (draft[role.code] ?? []).filter((k) =>
                      registry.some((p) => p.key === k),
                    ).length
                  }
                  /{registry.length} quyền
                </span>
              )}
              <button
                type="button"
                disabled={pending}
                aria-haspopup="dialog"
                aria-label={`Xem chi tiết vai trò ${role.name}`}
                onClick={(event) => {
                  opener.current = event.currentTarget;
                  openRole(role);
                }}
                className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-brand-200 bg-white px-1 py-2 text-xs text-brand-700 hover:bg-brand-100 focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
                Xem chi tiết
              </button>
            </div>
          ),
        }))}
        cell={(code, key) => ({
          granted: granted(code, key),
          locked: code === "CEO",
          description:
            code === "CEO"
              ? "Toàn quyền bất biến"
              : granted(code, key)
                ? "Đã cấp — bấm để gỡ"
                : "Chưa cấp — bấm để cấp",
          changed:
            code !== "CEO" &&
            (saved[code] ?? []).includes(key) !== granted(code, key),
        })}
        onToggle={(code, key) => stage(code, [key], !granted(code, key))}
        onBulk={stage}
      >
        <div className="flex flex-wrap items-center gap-2 self-end text-xs">
          <select
            aria-label="Nhóm nguồn sao chép"
            value={copyFrom}
            onChange={(e) => setCopyFrom(e.target.value)}
            className="h-10 max-w-36 rounded-lg border border-zinc-200 bg-white px-2"
          >
            <option value="">Sao chép từ…</option>
            {roles.map((r) => (
              <option key={r.code} value={r.code}>
                {r.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Nhóm đích sao chép"
            value={copyTo}
            onChange={(e) => setCopyTo(e.target.value)}
            className="h-10 max-w-36 rounded-lg border border-zinc-200 bg-white px-2"
          >
            <option value="">Sang nhóm…</option>
            {roles
              .filter((r) => r.code !== "CEO")
              .map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
          </select>
          <button
            type="button"
            disabled={pending || !copyFrom || !copyTo || copyFrom === copyTo}
            className={erpButtonClass("secondary", "sm")}
            onClick={() =>
              setDraft((prev) => ({
                ...prev,
                [copyTo]:
                  copyFrom === "CEO"
                    ? registry.map((p) => p.key)
                    : [...(prev[copyFrom] ?? [])],
              }))
            }
          >
            <Copy className="h-4 w-4" />
            Sao chép
          </button>
        </div>
      </PermissionMatrix>
      <Dialog.Root
        open={!!selected || creating}
        onOpenChange={(open) => {
          if (!open) requestClose();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content
            aria-describedby={undefined}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              (opener.current?.isConnected ? opener.current : createButton.current)?.focus();
            }}
            className="fixed inset-0 z-50 m-auto flex h-fit max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-2xl flex-col rounded-xl border border-brand-200 bg-white shadow-xl"
        >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-brand-100 px-5 py-4">
              <Dialog.Title className="min-w-0 break-words text-lg font-semibold text-zinc-900">
                {creating ? "Thêm vai trò mới" : `Chi tiết vai trò ${selected?.name}`}
              </Dialog.Title>
              <Dialog.Close
                disabled={pending}
                aria-label="Đóng"
                className="shrink-0 rounded-md p-1.5 text-zinc-500 hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </Dialog.Close>
            </div>
            <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-5 py-4">
              <fieldset disabled={pending} className="space-y-3">
                <legend className="mb-2 text-xs font-semibold text-brand-700">
                  Thông tin nhóm
                </legend>
                {creating && (
                  <label className="block space-y-1 text-xs">
                    Mã vai trò
                    <input
                      value={form.code}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, code: e.target.value }))
                      }
                      className={inputClass}
                      placeholder="SENIOR_ACCOUNTANT"
                    />
                  </label>
                )}
                <label className="block space-y-1 text-xs">
                  Tên vai trò
                  <input
                    value={form.name}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                    className={inputClass}
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  Mô tả
                  <input
                    value={form.description}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        description: e.target.value,
                      }))
                    }
                    className={inputClass}
                  />
                </label>
                <button
                  type="button"
                  onClick={saveInfo}
                  className={erpButtonClass("primary", "sm")}
                >
                  {creating ? "Tạo nhóm chưa có quyền" : "Lưu thông tin nhóm"}
                </button>
              </fieldset>
              {!creating && selected && (
                <>
                  <h3 className="text-sm font-semibold text-zinc-900">
                    Thành viên ({memberIds(selected.code).length})
                  </h3>
                  <p className="text-xs leading-relaxed text-zinc-500">
                    Nhóm chính được giữ cố định. Thay đổi tại đây chỉ thêm hoặc gỡ
                    nhóm bổ sung; tài khoản CEO được bảo vệ.
                  </p>
                  <label className="block space-y-1 text-xs">
                    Tìm thành viên
                    <input
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      className={inputClass}
                      placeholder="Tên, email, phòng ban…"
                    />
                  </label>
                  <div className="divide-y divide-zinc-100">
                    {users
                      .filter((u) =>
                        normalizeSearch(
                          `${u.name} ${u.email} ${u.departmentName ?? ""}`,
                        ).includes(normalizeSearch(memberSearch)),
                      )
                      .map((u) => (
                        <label
                          key={u.id}
                          className="flex items-center gap-3 py-3 text-sm"
                        >
                          <input
                            type="checkbox"
                            checked={members.includes(u.id)}
                            disabled={
                              pending ||
                              u.primaryRole === selected.code ||
                              u.primaryRole === "CEO" ||
                              selected.code === "CEO"
                            }
                            className="h-4 w-4 accent-brand-500"
                            onChange={(e) =>
                              setMembers((prev) =>
                                e.target.checked
                                  ? [...prev, u.id]
                                  : prev.filter((id) => id !== u.id),
                              )
                            }
                          />
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 font-semibold text-brand-700">
                            {u.name.charAt(0)}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-medium">
                              {u.name}
                            </span>
                            <span className="block truncate text-xs text-zinc-500">
                              {u.email}
                            </span>
                            <span className="block text-xs text-zinc-500">
                              {u.departmentName}
                              {u.jobTitleName ? ` · ${u.jobTitleName}` : ""}
                              {u.primaryRole === selected.code
                                ? " · Nhóm chính"
                                : ""}
                            </span>
                          </span>
                        </label>
                      ))}
                  </div>
                </>
              )}
            </div>
            {!creating && selected && (
              <div className="flex shrink-0 flex-wrap justify-between gap-2 border-t border-brand-100 px-5 py-4">
                <button
                  type="button"
                  disabled={pending || selected.isSystem}
                  className={erpButtonClass("danger", "sm")}
                  onClick={() => askConfirmation("delete")}
                >
                  Xóa nhóm
                </button>
                <button
                  type="button"
                  disabled={
                    pending ||
                    selected.code === "CEO" ||
                    !changedPermissions(memberIds(selected.code), members)
                  }
                  className={erpButtonClass("primary", "sm")}
                  onClick={saveMembers}
                >
                  Lưu thành viên ({members.length})
                </button>
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root open={confirmation !== null} onOpenChange={(open) => !open && setConfirmation(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-60 bg-black/30" />
          <Dialog.Content
            role="alertdialog"
            onPointerDownOutside={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              confirmOpener.current?.focus();
            }}
            className="fixed inset-0 z-60 m-auto h-fit w-[calc(100%_-_2rem)] max-w-sm space-y-4 rounded-xl border border-brand-200 bg-white p-5 shadow-xl"
          >
            <Dialog.Title className="break-words text-base font-semibold text-zinc-900">
              {confirmation === "delete" ? `Xóa nhóm ${selected?.name}?` : "Bỏ thay đổi chưa lưu?"}
            </Dialog.Title>
            <Dialog.Description className="text-sm text-zinc-600">
              {confirmation === "delete"
                ? "Chỉ xóa được nhóm tùy biến đã gỡ hết thành viên."
                : "Thông tin và thành viên sẽ trở về lần lưu gần nhất."}
            </Dialog.Description>
            <div className="flex flex-wrap justify-end gap-2">
              <Dialog.Close className={erpButtonClass("secondary", "sm")}>Hủy</Dialog.Close>
              <button
                type="button"
                className={erpButtonClass(confirmation === "delete" ? "danger" : "primary", "sm")}
                onClick={() => {
                  setConfirmation(null);
                  if (confirmation === "delete") remove();
                  else closeDetails();
                }}
              >
                {confirmation === "delete" ? "Xóa nhóm" : "Bỏ thay đổi"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
