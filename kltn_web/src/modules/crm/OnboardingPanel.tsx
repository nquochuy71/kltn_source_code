"use client";

import { useState, useEffect } from "react";
import { OnboardingStatus, DocumentStatus, CustomerOnboardingDocument, OnboardingHistory } from "@prisma/client";
import { Plus, Trash2, Save, FileText, History } from "lucide-react";
import { toast } from "sonner";
import {
  changeOnboardingStatus,
  addOnboardingDocument,
  updateOnboardingDocumentStatus,
  deleteOnboardingDocument
} from "./customerActions";
import { formatDate } from "@/lib/format";

const ONBOARDING_STATUS_LABEL: Record<OnboardingStatus, string> = {
  PENDING: "Chờ onboarding",
  COLLECTING: "Đang thu hồ sơ",
  CHECKING: "Đang kiểm tra",
  READY: "Đã kiểm tra / Sẵn sàng",
  ACTIVE: "Đã hoàn thành / Hoạt động",
  PAUSED: "Tạm ngưng onboarding",
};

const ONBOARDING_STATUS_COLOR: Record<OnboardingStatus, string> = {
  PENDING: "bg-zinc-150 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  COLLECTING: "bg-amber-100 text-amber-800 dark:bg-amber-950/35 dark:text-amber-300",
  CHECKING: "bg-blue-100 text-blue-800 dark:bg-blue-950/35 dark:text-blue-300",
  READY: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-300",
  ACTIVE: "bg-brand-100 text-brand-800 dark:bg-brand-950/35 dark:text-brand-300",
  PAUSED: "bg-red-100 text-red-800 dark:bg-red-950/35 dark:text-red-300",
};

const DOC_STATUS_LABEL: Record<DocumentStatus, string> = {
  MISSING: "Chưa nộp",
  SUBMITTED: "Đã nộp",
  VERIFIED: "Đã duyệt",
};

const DOC_STATUS_COLOR: Record<DocumentStatus, string> = {
  MISSING: "bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-400",
  SUBMITTED: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  VERIFIED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400",
};

export function OnboardingPanel({
  customerId,
  currentStatus,
  documents,
  histories,
  canEdit,
}: {
  customerId: string;
  currentStatus: OnboardingStatus;
  documents: (CustomerOnboardingDocument & { verifiedBy?: { name: string } | null })[];
  histories: (OnboardingHistory & { changedBy: { name: string } })[];
  canEdit: boolean;
}) {
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [targetStatus, setTargetStatus] = useState<OnboardingStatus>(currentStatus);
  const [statusReason, setStatusReason] = useState("");

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const handle = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(handle);
  }, []);

  const formatSafeDate = (d: Date | string | null | undefined) => {
    if (!mounted) return "—";
    return formatDate(d);
  };

  const [newDocName, setNewDocName] = useState("");
  const [newDocRequired, setNewDocRequired] = useState(true);
  const [isAddingDoc, setIsAddingDoc] = useState(false);

  const [docNotes, setDocNotes] = useState<Record<string, string>>(() => {
    const notes: Record<string, string> = {};
    documents.forEach((d) => {
      notes[d.id] = d.note || "";
    });
    return notes;
  });

  const handleStatusChange = async () => {
    if (targetStatus === currentStatus) {
      toast.info("Vui lòng chọn trạng thái khác trạng thái hiện tại");
      return;
    }
    setIsUpdatingStatus(true);
    try {
      const res = await changeOnboardingStatus(customerId, targetStatus, statusReason);
      if (res.ok) {
        toast.success(`Đã cập nhật trạng thái onboarding thành: ${ONBOARDING_STATUS_LABEL[targetStatus]}`);
        setStatusReason("");
      } else {
        toast.error(res.error || "Không thể cập nhật trạng thái onboarding");
      }
    } catch {
      toast.error("Lỗi kết nối đến máy chủ");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocName.trim()) return;
    setIsAddingDoc(true);
    try {
      const res = await addOnboardingDocument(customerId, newDocName.trim(), newDocRequired);
      if (res.ok) {
        toast.success("Đã thêm tài liệu yêu cầu mới");
        setNewDocName("");
      } else {
        toast.error(res.error || "Không thể thêm tài liệu");
      }
    } catch {
      toast.error("Lỗi kết nối đến máy chủ");
    } finally {
      setIsAddingDoc(false);
    }
  };

  const handleUpdateDocStatus = async (docId: string, status: DocumentStatus) => {
    try {
      const note = docNotes[docId] || "";
      const res = await updateOnboardingDocumentStatus(customerId, docId, status, note);
      if (res.ok) {
        toast.success(`Đã cập nhật tài liệu thành: ${DOC_STATUS_LABEL[status]}`);
      } else {
        toast.error(res.error || "Không thể cập nhật trạng thái tài liệu");
      }
    } catch {
      toast.error("Lỗi kết nối đến máy chủ");
    }
  };

  const handleSaveDocNote = async (docId: string, currentDocStatus: DocumentStatus) => {
    try {
      const note = docNotes[docId] || "";
      const res = await updateOnboardingDocumentStatus(customerId, docId, currentDocStatus, note);
      if (res.ok) {
        toast.success("Đã lưu ghi chú tài liệu");
      } else {
        toast.error(res.error || "Không thể lưu ghi chú");
      }
    } catch {
      toast.error("Lỗi kết nối đến máy chủ");
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    if (!confirm("Bạn có chắc chắn muốn xóa yêu cầu tài liệu này không?")) return;
    try {
      const res = await deleteOnboardingDocument(customerId, docId);
      if (res.ok) {
        toast.success("Đã xóa yêu cầu tài liệu");
      } else {
        toast.error(res.error || "Không thể xóa tài liệu");
      }
    } catch {
      toast.error("Lỗi kết nối đến máy chủ");
    }
  };

  return (
    <div className="space-y-6">
      {/* Onboarding Overview Card */}
      <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 ">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-100 dark:border-zinc-800 pb-4 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="text-zinc-500 dark:text-zinc-400">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">Hồ sơ Onboarding Khách hàng</h3>
              <p className="text-xs text-zinc-500">Quản lý và kiểm soát hồ sơ chứng từ thuế trước khi bắt đầu dịch vụ</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400 font-semibold">Trạng thái:</span>
            <span className={`px-3 py-1 rounded-md text-xs font-bold ${ONBOARDING_STATUS_COLOR[currentStatus]}`}>
              {ONBOARDING_STATUS_LABEL[currentStatus]}
            </span>
          </div>
        </div>

        {/* Status Transition Controls */}
        {canEdit && (
          <div className="bg-zinc-50/50 dark:bg-zinc-900/20 border border-zinc-150 dark:border-zinc-800/80 rounded-lg p-4 space-y-4">
            <div className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Cập nhật Trạng thái Onboarding</div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="text-[11px] font-semibold text-zinc-500 block mb-1">Trạng thái đích</label>
                <select
                  value={targetStatus}
                  onChange={(e) => setTargetStatus(e.target.value as OnboardingStatus)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
                >
                  {Object.entries(ONBOARDING_STATUS_LABEL).map(([val, label]) => (
                    <option key={val} value={val}>{label}</option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="text-[11px] font-semibold text-zinc-500 block mb-1">Lý do thay đổi</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={statusReason}
                    onChange={(e) => setStatusReason(e.target.value)}
                    placeholder="Nhập lý do chuyển đổi trạng thái..."
                    className="flex-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
                  />
                  <button
                    onClick={handleStatusChange}
                    disabled={isUpdatingStatus || targetStatus === currentStatus}
                    className="rounded-lg bg-brand-500 hover:bg-brand-600 disabled:opacity-40 text-white text-xs font-semibold px-4 py-2  transition-all"
                  >
                    Cập nhật
                  </button>
                </div>
              </div>
            </div>
            {targetStatus === "ACTIVE" && (
              <p className="text-[10px] text-amber-600 dark:text-amber-500">
                * Kích hoạt &apos;Hoạt động&apos; yêu cầu phải hoàn thiện tất cả hồ sơ bắt buộc và điền đầy đủ các thông tin thuế tại trang sửa hồ sơ.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Document Checklist & Add Component */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Checklist */}
        <div className="lg:col-span-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6  space-y-4">
          <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
            <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-50 uppercase tracking-wider">Danh mục hồ sơ yêu cầu</h4>
            <span className="text-xs text-zinc-500 font-semibold">
              Đã duyệt: {documents.filter(d => d.status === "VERIFIED").length} / {documents.length}
            </span>
          </div>

          <div className="space-y-4 divide-y divide-zinc-100 dark:divide-zinc-900">
            {documents.map((doc, idx) => (
              <div key={doc.id} className={`pt-4 first:pt-0 flex flex-col md:flex-row md:items-start justify-between gap-4`}>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">
                      {idx + 1}. {doc.name}
                    </span>
                    {doc.required ? (
                      <span className="rounded-md bg-red-50 text-red-700 dark:bg-red-950/20 dark:text-red-400 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider border border-red-100 dark:border-red-900/30">
                        Bắt buộc
                      </span>
                    ) : (
                      <span className="rounded-md bg-zinc-100 text-zinc-500 dark:bg-zinc-900 dark:text-zinc-500 px-2 py-0.5 text-[9px] font-semibold border border-zinc-200 dark:border-zinc-800">
                        Tự chọn
                      </span>
                    )}
                  </div>

                  {/* Note & Verifier metadata */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                    {canEdit ? (
                      <div className="flex items-center gap-1.5 w-full sm:max-w-md">
                        <input
                          type="text"
                          value={docNotes[doc.id] || ""}
                          onChange={(e) => setDocNotes({ ...docNotes, [doc.id]: e.target.value })}
                          placeholder="Thêm ghi chú, link tài liệu hoặc thông tin tài khoản..."
                          className="w-full rounded-lg border border-zinc-250 dark:border-zinc-800 bg-transparent px-2.5 py-1 text-xs text-zinc-700 dark:text-zinc-300 focus:outline-none focus:border-brand-500"
                        />
                        <button
                          onClick={() => handleSaveDocNote(doc.id, doc.status)}
                          className="p-1 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-500 dark:text-zinc-400"
                          title="Lưu ghi chú"
                        >
                          <Save className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      doc.note && <span className="text-xs text-zinc-500 italic">Ghi chú: {doc.note}</span>
                    )}

                    {doc.status === "VERIFIED" && doc.verifiedAt && (
                      <span className="text-[10px] text-zinc-400">
                        Duyệt bởi: {doc.verifiedBy?.name || "Hệ thống"} ({formatSafeDate(doc.verifiedAt)})
                      </span>
                    )}
                  </div>
                </div>

                {/* Status Toggle & Deletions */}
                <div className="flex items-center gap-2 shrink-0 self-end md:self-start">
                  {canEdit ? (
                    <div className="flex rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden text-xs">
                      {(["MISSING", "SUBMITTED", "VERIFIED"] as DocumentStatus[]).map((st) => (
                        <button
                          key={st}
                          onClick={() => handleUpdateDocStatus(doc.id, st)}
                          className={`px-2.5 py-1.5 font-semibold transition-all ${
                            doc.status === st
                              ? st === "VERIFIED"
                                ? "bg-emerald-500 text-white font-bold"
                                : st === "SUBMITTED"
                                ? "bg-amber-500 text-white font-bold"
                                : "bg-zinc-500 text-white font-bold"
                              : "bg-transparent text-zinc-650 hover:bg-zinc-50 dark:text-zinc-400 dark:hover:bg-zinc-900"
                          }`}
                        >
                          {DOC_STATUS_LABEL[st]}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className={`px-2.5 py-1 rounded-md text-xs font-bold ${DOC_STATUS_COLOR[doc.status]}`}>
                      {DOC_STATUS_LABEL[doc.status]}
                    </span>
                  )}

                  {canEdit && (
                    <button
                      onClick={() => handleDeleteDoc(doc.id)}
                      className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20"
                      title="Xóa yêu cầu hồ sơ này"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}

            {documents.length === 0 && (
              <div className="text-center text-sm text-zinc-400 py-6">
                Chưa cấu hình hồ sơ yêu cầu nào cho khách hàng này.
              </div>
            )}
          </div>
        </div>

        {/* Right column: Add doc form & History */}
        <div className="space-y-6">
          {/* Add custom document form */}
          {canEdit && (
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5  space-y-4">
              <h4 className="text-xs font-bold text-zinc-900 dark:text-zinc-50 uppercase tracking-wider flex items-center gap-1.5">
                <Plus className="h-4 w-4 text-brand-500" />
                Thêm yêu cầu hồ sơ mới
              </h4>

              <form onSubmit={handleAddDocument} className="space-y-3">
                <div>
                  <label className="text-[11px] font-semibold text-zinc-500 block mb-1">Tên tài liệu / hồ sơ</label>
                  <input
                    type="text"
                    value={newDocName}
                    onChange={(e) => setNewDocName(e.target.value)}
                    placeholder="Ví dụ: Báo cáo thuế Q4/2025..."
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="newDocRequired"
                    checked={newDocRequired}
                    onChange={(e) => setNewDocRequired(e.target.checked)}
                    className="rounded text-brand-500 focus:ring-brand-500/30 h-4 w-4 border-zinc-300"
                  />
                  <label htmlFor="newDocRequired" className="text-xs text-zinc-700 dark:text-zinc-300 select-none">
                    Tài liệu bắt buộc (Must verify)
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={isAddingDoc || !newDocName.trim()}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 disabled:opacity-40 text-white text-xs font-semibold py-2.5 transition-all"
                >
                  <Plus className="h-4.5 w-4.5" />
                  <span>Thêm tài liệu</span>
                </button>
              </form>
            </div>
          )}

          {/* History */}
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5  space-y-4">
            <h4 className="text-xs font-bold text-zinc-900 dark:text-zinc-50 uppercase tracking-wider flex items-center gap-1.5 border-b border-zinc-100 dark:border-zinc-800 pb-2">
              <History className="h-4 w-4 text-brand-500" />
              Lịch sử Onboarding
            </h4>

            <div className="max-h-[30vh] overflow-y-auto space-y-3.5 pr-1 scrollbar-thin">
              {histories.map((hist) => (
                <div key={hist.id} className="text-xs space-y-1 relative pl-4 border-l border-zinc-200 dark:border-zinc-800">
                  {/* Dot icon indicator */}
                  <div className="absolute -left-1 top-1 h-2 w-2 rounded-full bg-brand-500" />
                  
                  <div className="flex items-center justify-between text-[10px] text-zinc-400">
                    <span>{formatSafeDate(hist.changedAt)}</span>
                    <span className="font-semibold">{hist.changedBy.name}</span>
                  </div>

                  <div className="text-zinc-750 dark:text-zinc-300">
                    Chuyển từ <span className="font-bold text-zinc-500">{ONBOARDING_STATUS_LABEL[hist.fromStatus]}</span> sang{" "}
                    <span className="font-bold text-brand-650 dark:text-brand-400">{ONBOARDING_STATUS_LABEL[hist.toStatus]}</span>
                  </div>

                  {hist.reason && (
                    <div className="text-[11px] text-zinc-500 bg-zinc-50 dark:bg-zinc-900 p-1.5 rounded italic">
                      Lý do: {hist.reason}
                    </div>
                  )}
                </div>
              ))}

              {histories.length === 0 && (
                <div className="text-center text-xs text-zinc-400 py-4">
                  Chưa có nhật ký hoạt động onboarding.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
