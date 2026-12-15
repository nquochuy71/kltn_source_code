"use client";

import { Building2, Calendar, FileText, ListTodo, Loader2, Paperclip, Search, X } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { DateField } from "@/components/ui/date-field";
import { formatBytes, MAX_FILES_PER_BATCH, MAX_FILE_SIZE_MB } from "@/lib/storage/constants";
import { OFFICE_ATTACHMENT_ACCEPT } from "@/lib/storage/office-attachments";
import { validateTaskInstructionFiles } from "./instruction-files";
import type { AdHocTaskStep, CreateAdHocTaskInput } from "./validations";

type Customer = { id: string; name: string; fileCode?: string | null };
type Staff = { id: string; name: string; label?: string };
export type AdHocTaskFormValues = Required<Pick<CreateAdHocTaskInput, "title" | "isSelfAssigned" | "assigneeIds">> & {
  customerId: string | null;
  dueAt: string | null;
  note: string | null;
  steps: AdHocTaskStep[];
};

const field = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const label = "mb-1 flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300";

function normalizeAssigneeSearch(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").trim();
}

export function CreateAdHocTaskForm({
  customers, staff, currentUserId, defaultSelf = true, meetingAssignees, initial,
  titleMaxLength, noteMaxLength, pending = false, disabled = false, className, submitLabel = "Tạo", onCancel, onSubmit,
}: {
  customers: Customer[];
  staff: Staff[];
  currentUserId: string;
  defaultSelf?: boolean;
  meetingAssignees?: { initialIds: string[]; personHint: string | null; dueHint: string | null };
  initial?: { title: string; note: string; dueAt: string | null };
  titleMaxLength?: number;
  noteMaxLength?: number;
  pending?: boolean;
  disabled?: boolean;
  className?: string;
  submitLabel?: string;
  onCancel?: () => void;
  onSubmit: (values: AdHocTaskFormValues, files: File[]) => void;
}) {
  const id = useId();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [dueAt, setDueAt] = useState(initial?.dueAt ?? "");
  const [customerId, setCustomerId] = useState("");
  const [self, setSelf] = useState(defaultSelf);
  const [selectedIds, setSelectedIds] = useState<string[]>(meetingAssignees?.initialIds ?? []);
  const [assigneeSearch, setAssigneeSearch] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [steps, setSteps] = useState<(AdHocTaskStep & { id: number })[]>([]);
  const [nextStepId, setNextStepId] = useState(0);

  const selectedStaff = selectedIds.filter(selected => staff.some(person => person.id === selected));
  const search = normalizeAssigneeSearch(assigneeSearch);
  const visibleStaff = search ? staff.filter(person => normalizeAssigneeSearch(person.label ?? person.name).includes(search)) : staff;
  const assigneeIds = !meetingAssignees && self ? [currentUserId] : selectedStaff;
  const isSelfAssigned = assigneeIds.length === 1 && assigneeIds[0] === currentUserId;
  const canUseQc = assigneeIds.length > 0 && !assigneeIds.includes(currentUserId);
  const locked = pending || disabled;

  function updateStep(stepId: number, patch: Partial<(typeof steps)[number]>) {
    setSteps(current => current.map(step => step.id === stepId ? { ...step, ...patch } : step));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    if (!title.trim() || assigneeIds.length === 0) {
      toast.error(!title.trim() ? "Vui lòng nhập tiêu đề công việc" : "Vui lòng chọn người phụ trách");
      return;
    }
    if (steps.some(step => !step.title.trim())) {
      toast.error("Vui lòng nhập tên cho từng bước thực hiện");
      return;
    }
    onSubmit({
      title: title.trim(), note: note.trim() || null, dueAt: dueAt || null, isSelfAssigned, assigneeIds,
      customerId: customers.some(customer => customer.id === customerId) ? customerId : null,
      steps: steps.map(({ title, isGate, requiresReview }) => ({ title: title.trim(), isGate, requiresReview: canUseQc && requiresReview })),
    }, files);
  }

  return (
    <form onSubmit={submit} className={className}>
      <fieldset disabled={locked} className="min-w-0 space-y-4">
        <div>
          <label htmlFor={`${id}-title`} className={label}>Tiêu đề công việc <span className="text-red-500">*</span></label>
          <input id={`${id}-title`} name="title" className={field} required maxLength={titleMaxLength} value={title} onChange={event => setTitle(event.target.value)} placeholder="Nhập tóm tắt công việc cần thực hiện…" />
        </div>

        <div>
          <label htmlFor={`${id}-note`} className={label}><FileText size={14} className="text-zinc-400" aria-hidden="true" />Nội dung công việc</label>
          <textarea id={`${id}-note`} className={field} rows={3} maxLength={noteMaxLength} value={note} onChange={event => setNote(event.target.value)} placeholder="Mô tả việc cần làm và kết quả mong đợi…" />
          <div className="mt-2 space-y-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-brand-200 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 focus-within:outline-2 focus-within:outline-brand-500 has-disabled:cursor-not-allowed has-disabled:opacity-50 dark:text-brand-300">
              <Paperclip size={14} aria-hidden="true" />Đính kèm ảnh hoặc tệp
              <input type="file" multiple className="sr-only" accept={OFFICE_ATTACHMENT_ACCEPT} disabled={locked} onChange={event => {
                const next = [...files, ...Array.from(event.currentTarget.files ?? [])];
                event.currentTarget.value = "";
                const error = validateTaskInstructionFiles(next);
                if (error) toast.error(error);
                else setFiles(next);
              }} />
            </label>
            <p className="text-xs text-zinc-500">Tối đa {MAX_FILES_PER_BATCH} tệp, {MAX_FILE_SIZE_MB} MB mỗi tệp.</p>
            {files.length > 0 && (
              <ul aria-label="Tài liệu đính kèm" className="space-y-1">
                {files.map((file, index) => (
                  <li key={`${file.name}-${file.lastModified}-${index}`} className="flex items-center gap-2 rounded-lg bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-900">
                    <span className="min-w-0 flex-1 truncate" title={file.name}>{file.name}</span>
                    <span className="shrink-0 text-zinc-500">{formatBytes(file.size)}</span>
                    <button type="button" aria-label={`Bỏ tệp ${file.name}`} className="rounded p-1 hover:bg-zinc-200 disabled:opacity-50 dark:hover:bg-zinc-800" onClick={() => setFiles(current => current.filter((_, position) => position !== index))}>
                      <X size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor={`${id}-customer`} className={label}><Building2 size={14} className="text-zinc-400" aria-hidden="true" />Khách hàng liên quan (Tùy chọn)</label>
            <select id={`${id}-customer`} className={field} value={customerId} onChange={event => setCustomerId(event.target.value)}>
              <option value="">Công việc nội bộ</option>
              {customers.map(customer => <option value={customer.id} key={customer.id}>{customer.name}{customer.fileCode ? ` (${customer.fileCode})` : ""}</option>)}
            </select>
          </div>
          <div className="min-w-0">
            <label htmlFor={`${id}-date`} className={label}><Calendar size={14} className="text-zinc-400" aria-hidden="true" />Hạn hoàn thành</label>
            <DateField id={`${id}-date`} value={dueAt} onChange={setDueAt} disabled={locked} />
            {meetingAssignees?.dueHint && !initial?.dueAt && <p className="mt-1 text-xs text-zinc-500">Biên bản ghi {meetingAssignees.dueHint}</p>}
            <p className="mt-1 text-xs text-zinc-500">Kỳ theo tháng của hạn hoàn thành. Nếu để trống, việc thuộc tháng hiện tại.</p>
          </div>
        </div>

        <div role="group" aria-labelledby={`${id}-assignee-label`} data-task-assignees={meetingAssignees ? true : undefined} tabIndex={meetingAssignees ? -1 : undefined} className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/50 p-3.5 focus-visible:outline-2 focus-visible:outline-brand-500 dark:border-zinc-800 dark:bg-zinc-900/30">
          <p id={`${id}-assignee-label`} className={label}>Người phụ trách <span className="text-red-500">*</span></p>
          {meetingAssignees?.personHint && <p className="text-xs text-zinc-500">Biên bản ghi {meetingAssignees.personHint}</p>}
          {!meetingAssignees && (
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="flex cursor-pointer items-center gap-2"><input type="radio" name={`${id}-mode`} checked={self} onChange={() => setSelf(true)} className="accent-brand-600" />Tôi</label>
              {staff.length > 0 && <label className="flex cursor-pointer items-center gap-2"><input type="radio" name={`${id}-mode`} checked={!self} onChange={() => setSelf(false)} className="accent-brand-600" />Nhân sự khác</label>}
            </div>
          )}
          {(meetingAssignees || !self) && (
            <div className="space-y-2 border-t border-zinc-200 pt-2 dark:border-zinc-800">
              <p className="text-xs text-zinc-600">Đã chọn {selectedStaff.length} người</p>
              {selectedStaff.length > 1 && <p className="text-xs text-zinc-500">Mỗi người nhận một bản việc để theo dõi tiến độ riêng.</p>}
              {meetingAssignees && selectedStaff.length > 0 && (
                <ul aria-label="Người đã chọn" className="flex flex-wrap gap-1.5">
                  {staff.filter(person => selectedStaff.includes(person.id)).map(person => <li key={person.id} className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-medium text-brand-800">{person.label ?? person.name}</li>)}
                </ul>
              )}
              {meetingAssignees && staff.length > 0 && (
                <div className="relative">
                  <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
                  <input
                    type="search" aria-label="Tìm người phụ trách" placeholder="Tìm theo tên nhân viên…"
                    value={assigneeSearch} onChange={(event) => setAssigneeSearch(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
                    className={`${field} pl-8`}
                  />
                </div>
              )}
              <div className="grid max-h-36 grid-cols-2 gap-2 overflow-y-auto rounded-md border border-zinc-200 bg-white p-2 sm:grid-cols-3 dark:border-zinc-800 dark:bg-zinc-900">
                {search && visibleStaff.length === 0 && <p className="col-span-full px-1.5 py-2 text-xs text-zinc-500">Không tìm thấy nhân viên phù hợp.</p>}
                {visibleStaff.map(person => {
                  const checked = selectedIds.includes(person.id);
                  const name = `${person.id === currentUserId ? "Tôi · " : ""}${person.label ?? person.name}`;
                  return <label key={person.id} className={`flex cursor-pointer items-center gap-1.5 rounded p-1.5 text-xs ${checked ? "bg-brand-50 font-semibold text-brand-700 dark:bg-brand-950/50 dark:text-brand-300" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"}`}>
                    <input type="checkbox" className="accent-brand-600" checked={checked} onChange={() => setSelectedIds(current => checked ? current.filter(value => value !== person.id) : [...current, person.id])} />
                    <span className="min-w-0 break-words" title={name}>{name}</span>
                  </label>;
                })}
              </div>
            </div>
          )}
        </div>

        <div>
          <h4 className={label}><ListTodo size={14} className="text-zinc-400" aria-hidden="true" />Các bước thực hiện</h4>
          <p className="text-xs text-zinc-500">Bước khóa phải hoàn thành trước khi làm các bước sau. {canUseQc ? "Bước có QC cần được người giao việc duyệt." : "Duyệt QC cần người nhận độc lập với người giao việc."}</p>
          {steps.map((step, index) => (
            <fieldset key={step.id} className="mt-2 space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-700">
              <legend className="px-1 text-xs font-medium">Bước {index + 1}</legend>
              <input aria-label={`Tên bước ${index + 1}`} required maxLength={300} value={step.title} onChange={event => updateStep(step.id, { title: event.target.value })} className={field} />
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={step.isGate} onChange={event => updateStep(step.id, { isGate: event.target.checked })} />Bước khóa</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" disabled={!canUseQc} checked={canUseQc && step.requiresReview} onChange={event => updateStep(step.id, { requiresReview: event.target.checked })} />Cần duyệt QC</label>
                <button type="button" onClick={() => setSteps(current => current.filter(item => item.id !== step.id))} className="ml-auto text-red-600">Xóa bước</button>
              </div>
            </fieldset>
          ))}
          <button type="button" disabled={steps.length >= 40} onClick={() => {
            setSteps(current => [...current, { id: nextStepId, title: "", isGate: false, requiresReview: false }]);
            setNextStepId(nextStepId + 1);
          }} className="mt-2 rounded-lg border border-brand-200 px-3 py-2 text-xs font-semibold text-brand-700 disabled:opacity-50 dark:text-brand-300">Thêm bước</button>
        </div>
      </fieldset>

      <div className="mt-4 flex items-center justify-end gap-2.5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
        {onCancel && <button type="button" disabled={locked} onClick={onCancel} className="rounded-lg px-4 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-zinc-800">Hủy bỏ</button>}
        <button type="submit" disabled={locked || !title.trim() || !assigneeIds.length} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
          {pending ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" />Đang xử lý…</> : submitLabel}
        </button>
      </div>
    </form>
  );
}
