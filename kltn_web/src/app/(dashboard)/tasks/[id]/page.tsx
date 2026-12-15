import { TaskActivityHistory } from "@/modules/ops/components/TaskActivityHistory";
import { QcReviewButton } from "@/modules/ops/components/QcReviewButton";
import { RevertTaskButton } from "@/modules/ops/components/RevertTaskButton";
import { readTaskActivity } from "@/modules/ops/task-activity";
import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Paperclip, Send } from "lucide-react";
import { requireUser } from "@/lib/session";
import { canManageTask, getSubordinateUserIds, hasEffectivePermission } from "@/lib/rbac";
import { getAccessibleTaskDetailIds } from "@/modules/tasks/task-detail-access";
import { executorCandidates } from "@/lib/org";
import { isParentJob, ADHOC_JOB, ADHOC_GROUP, ADHOC_STEP, usesAutomaticTaskStatus } from "@/modules/tasks/kind";
import { prisma } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { TaskStatusBadge } from "@/components/common/StatusBadge";
import { TaskStatusSelect } from "@/modules/tasks/TaskStatusSelect";
import { ChecklistItem, ChecklistBulkActions } from "@/modules/tasks/ChecklistItem";
import { addChecklistItem, addTaskComment } from "@/modules/tasks/actions";
import { TaskDeliverablesSection } from "@/modules/tasks/components/TaskDeliverablesSection";
import { getTaskHandoverAction } from "@/modules/tasks/handover-actions";
import { TASK_INSTRUCTION_FOLDER } from "@/modules/tasks/instruction-files";
import { UserProfilePopover } from "@/components/ui/UserProfilePopover";
import { WorkBoard, type WorkTask } from "@/modules/ops/components/WorkBoard";
import { canApproveQc, isPeriodLocked } from "@/modules/ops/service";
import { computeGateDone, phaseGateLocked, findAdHocBlockingStep, isStepComplete } from "@/modules/ops/parent-status";
import type { ReactNode } from "react";
import {
  getGateConfig,
  getGateTemplateIds,
  getStageEnforceGateMap,
  isGateEnabledForCategory,
} from "@/modules/ops/gate-config";

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();

  const task = await prisma.task.findFirst({
    where: { id, deletedAt: null },
    include: {
      customer: true,
      manager: true,
      assignee: true,
      executor: true,
      parentTask: { select: { assigneeId: true, managerId: true } },
      _count: { select: { children: { where: { deletedAt: null } } } },
      checklist: { orderBy: { order: "asc" } },
      attachments: {
        where: { kind: "DOCUMENT", deletedAt: null, storageKey: { startsWith: `${TASK_INSTRUCTION_FOLDER}/` } },
        select: { id: true, originalName: true, contentType: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
      comments: { orderBy: { createdAt: "asc" }, include: { user: true } },
    },
  });

  if (!task) notFound();

  const isJob = isParentJob(task.type);
  const statusIsAutomatic = usesAutomaticTaskStatus(task.type, task.parentTaskId, task._count.children > 0);
  const blockedByGate = task.type === ADHOC_STEP && task.parentTaskId
    ? findAdHocBlockingStep(task.phase ?? 1, await prisma.task.findMany({
        where: { parentTaskId: task.parentTaskId, deletedAt: null, isGate: true, phase: { lt: task.phase ?? 1 } },
        select: { title: true, phase: true, status: true, isGate: true, requiresReview: true },
      }))?.title
    : undefined;
  const subordinates = user.role === "CEO" ? [] : await getSubordinateUserIds(user.id);
  const scopedUserIds = [user.id, ...subordinates];

  const accessible = await getAccessibleTaskDetailIds({ userId: user.id, role: user.role }, [task], subordinates);
  if (!accessible.has(id)) redirect("/tasks");

  const dossier = await getTaskHandoverAction(task.id);
  const batchWhere = task.adHocAssignmentBatchId && {
    adHocAssignmentBatchId: task.adHocAssignmentBatchId,
    deletedAt: null,
    parentTaskId: null,
    type: ADHOC_JOB,
  };
  const assignmentCopies = batchWhere
    ? await prisma.task.findMany({
      where: {
        ...batchWhere,
        ...(user.role !== "CEO" && {
          OR: [{ managerId: { in: scopedUserIds } }, { assigneeId: { in: scopedUserIds } }],
        }),
      },
      select: {
        id: true,
        status: true,
        requiresReview: true,
        checklist: { select: { done: true } },
        assignee: { select: { id: true, name: true } },
        executor: { select: { id: true, name: true } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    })
    : [];
  const showAssignmentGroup = assignmentCopies.length > 1;
  const showGroupProgress = Boolean(batchWhere && showAssignmentGroup && (user.role === "CEO" ||
    assignmentCopies.length === await prisma.task.count({ where: batchWhere })));

  async function addItem(fd: FormData) {
    "use server";
    const title = fd.get("title")?.toString().trim();
    if (title) {
      await addChecklistItem(id, title);
    }
  }

  async function addComment(fd: FormData) {
    "use server";
    await addTaskComment(id, fd);
  }

  const doneCount = task.checklist.filter((c) => c.done).length;
  const isGroup = task.type === ADHOC_GROUP;
  const showStatusControl = statusIsAutomatic || (
    (task.executorId ?? task.assigneeId) === user.id && await hasEffectivePermission(user.id, "tasks.edit")
  );
  const isAwaitingQc = task.status === "REVIEW" && task.requiresReview;
  const isEligibleForRedo = task.status === "DONE" || task.status === "SUBMITTED";
  const canActOnResult = (isAwaitingQc || isEligibleForRedo) &&
    (!isJob || task.type === ADHOC_JOB) && !isGroup && task._count.children === 0 && !blockedByGate &&
    canApproveQc({ userId: user.id, role: user.role }, task) &&
    !(await isPeriodLocked(task.customerId, task.categoryId, task.period));
  const addChecklistForm = (
    <form action={addItem} className="mt-4 flex gap-2">
      <input
        name="title"
        aria-label="Tên mục checklist"
        required
        placeholder="Thêm mục checklist…"
        className="min-w-0 flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
      />
      <button
        type="submit"
        className="rounded-lg bg-brand-50 dark:bg-brand-950/40 border border-brand-200 dark:border-brand-800 px-3 py-2 text-sm font-medium text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:hover:bg-brand-900/50 transition-colors"
      >
        Thêm
      </button>
    </form>
  );
  const canAssignExecutor =
    canManageTask(user.role) ||
    user.id === task.managerId ||
    user.id === task.assigneeId;

  let teamStaff: { id: string; name: string }[] = [];
  let steps: WorkTask[] = [];
  const codeById = new Map<string, string>();

  if (isJob) {
    const anchor = task.assigneeId ?? task.managerId ?? null;
    if (anchor) {
      const allUsers = await prisma.user.findMany({
        where: { deletedAt: null, active: true },
        select: { id: true, name: true, supervisorId: true },
      });
      teamStaff = executorCandidates(anchor, allUsers).map((u) => ({
        id: u.id,
        name: u.name,
      }));
    }

    const kids = await prisma.task.findMany({
      where: { parentTaskId: id, deletedAt: null },
      include: {
        customer: { select: { id: true, name: true } },
        executor: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true } },
        template: { select: { isGate: true } },
        category: { select: { name: true, code: true } },
      },
    });

    const tmpls = await prisma.taskTemplate.findMany({
      select: { code: true, sortOrder: true },
    });
    const order = new Map(tmpls.map((t) => [t.code, t.sortOrder]));
    kids.sort(
      (a, b) =>
        (a.phase ?? 0) - (b.phase ?? 0) ||
        (order.get(a.templateCode ?? "") ?? 9999) -
          (order.get(b.templateCode ?? "") ?? 9999)
    );
    kids.forEach((k) => codeById.set(k.id, k.templateCode ?? ""));

    const [gateCfg, gateTemplateIds, stageEnforceGateMap] = await Promise.all([
      getGateConfig(),
      getGateTemplateIds(),
      getStageEnforceGateMap(task.categoryId),
    ]);
    const gateEnabled = isGateEnabledForCategory(gateCfg, task.categoryId);
    const gateDone = computeGateDone(
      kids.map((c) => ({
        phase: c.phase,
        templateId: c.templateId,
        isGate: Boolean(c.isGate || c.template?.isGate),
        requiresReview: c.requiresReview,
        status: c.status,
      })),
      gateTemplateIds
    );

    const lockKey = `lock:${task.customerId}:${task.categoryId}:${task.period}`;
    const isPeriodLocked = !!(await prisma.systemSetting.findUnique({
      where: { key: lockKey },
    }));

    steps = kids.map((k) => {
      const blockedByGate = task.type === ADHOC_JOB ? findAdHocBlockingStep(k.phase ?? 1, kids)?.title : undefined;
      const isGateLocked = task.type === ADHOC_JOB
        ? Boolean(blockedByGate)
        : gateEnabled && phaseGateLocked(k.phase ?? 1, gateDone, stageEnforceGateMap);
      const isLocked = isPeriodLocked || isGateLocked;

      return {
        id: k.id,
        blockedByGate,
        code: k.templateCode ?? "—",
        name: k.title.replace(/^[A-Z]+-\d+\s/, ""),
        phase: k.phase ?? 1,
        status: k.status,
        requiresReview: k.requiresReview,
        canApproveQc: k.status === "REVIEW" && k.requiresReview && canApproveQc({ userId: user.id, role: user.role }, { ...k, parentTask: task }),
        isGate: k.isGate,
        benchmarkHours: k.benchmarkHours,
        actualHours: k.actualHours,
        startedAt: k.startedAt ? k.startedAt.toISOString() : null,
        completedAt: k.completedAt ? k.completedAt.toISOString() : null,
        dueAt: k.dueAt ? k.dueAt.toISOString() : null,
        isLocked,
        stuckNote: k.stuckNote,
        resolutionNote: k.resolutionNote,
        waitNote: k.waitNote,
        pausedAt: k.pausedAt ? k.pausedAt.toISOString() : null,
        pausedSeconds: k.pausedSeconds,
        hoursCapped: k.hoursCapped,
        customerId: task.customerId ?? "",
        customerName: task.customer?.name ?? "—",
        categoryId: task.categoryId ?? undefined,
        categoryName: k.category?.name ?? "Dịch vụ",
        categoryCode: k.category?.code ?? undefined,
        period: k.period ?? task.period ?? "",
        canRevert:
          canManageTask(user.role) ||

          k.managerId === user.id ||
          task.managerId === user.id ||

          ((k.assigneeId === user.id || task.assigneeId === user.id) && (k.executorId ?? k.assigneeId) !== user.id),
        revertReason: k.revertReason,
        executorId: k.executorId ?? k.assigneeId ?? null,
        executorName: k.executor?.name ?? k.assignee?.name ?? null,
        canAssignExecutor,
        isExtra: task.type === ADHOC_JOB || !k.templateCode,
        sortOrder: task.type === ADHOC_JOB ? k.phase ?? 1 : order.get(k.templateCode ?? "") ?? 9999,
        createdAt: k.createdAt.toISOString(),
      };
    });
  }

  const isAdHoc = task.taskKind === "AD_HOC" || task.type === ADHOC_JOB;
  const isAdHocWork = isAdHoc || task.type === ADHOC_STEP;
  const showManager = !isAdHocWork || (task.manager &&
    task.manager.id !== task.assignee?.id && task.manager.id !== task.executor?.id);
  const showAssignee = !isAdHocWork || (task.assignee && task.assignee.id !== task.executor?.id);

  let dueBadge = null;
  if (task.dueAt && task.status !== "DONE" && task.status !== "SUBMITTED") {
    const now = new Date();
    const due = new Date(task.dueAt);
    const diffMs = due.getTime() - now.getTime();
    const daysDiff = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    if (daysDiff < 0) {
      dueBadge = (
        <span className="inline-flex items-center gap-1 rounded-md bg-red-100 dark:bg-red-950/60 px-2 py-0.5 text-xs font-semibold text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
          Quá hạn {Math.abs(daysDiff)} ngày
        </span>
      );
    } else if (daysDiff === 0) {
      dueBadge = (
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 animate-pulse">
          Hôm nay đến hạn
        </span>
      );
    } else if (daysDiff === 1) {
      dueBadge = (
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
          Còn 1 ngày
        </span>
      );
    }
  }

  // Nhật ký Hoàn tác của chính task + các bước con
  const revertTaskIds = [id, ...codeById.keys()];
  const reverts = await prisma.taskRevert.findMany({
    where: { taskId: { in: revertTaskIds } },
    orderBy: { revertedAt: "desc" },
    take: 50,
  });

  const revertedUserIds = [
    ...new Set(reverts.map((r) => r.revertedById).filter(Boolean)),
  ] as string[];
  const usersMap = new Map<string, string>();
  if (revertedUserIds.length > 0) {
    const foundUsers = await prisma.user.findMany({
      where: { id: { in: revertedUserIds } },
      select: { id: true, name: true },
    });
    foundUsers.forEach((u) => usersMap.set(u.id, u.name));
  }

  const progressChecklist = showGroupProgress ? assignmentCopies.flatMap(copy => copy.checklist) : task.checklist;
  const progressChecklistDone = showGroupProgress ? progressChecklist.filter(item => item.done).length : doneCount;
  const progressPercent = progressChecklist.length ? progressChecklistDone / progressChecklist.length * 100 : 0;
  const roundedPercent = progressPercent < 100 ? Math.min(99, Math.round(progressPercent)) : 100;
  const completedCopies = assignmentCopies.filter(isStepComplete).length;
  const groupStatus = completedCopies === assignmentCopies.length ? "Hoàn thành" :
    assignmentCopies.every(copy => copy.status === "TODO") && progressChecklistDone === 0 ? "Chưa bắt đầu" : "Đang thực hiện";
  const assigneeLabel = showAssignmentGroup ? `Người được giao (${assignmentCopies.length})` : "Người thực hiện";
  const employeeNameClass = "min-w-0 max-w-full rounded-sm text-brand-700 hover:underline focus-visible:underline dark:text-brand-300";
  const assigneeDetails = showAssignmentGroup ? (
    <ul aria-labelledby="assignment-recipients" className="space-y-1">
      {assignmentCopies.map(copy => {
        const employee = copy.assignee ?? copy.executor;
        const name = employee?.name ?? "Chưa phân công";
        const isCurrent = copy.id === task.id;
        const taskLabel = `Xem bản việc của ${name}`;
        return (
          <li
            key={copy.id}
            aria-current={isCurrent ? "page" : undefined}
            className={`relative isolate flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg px-3 py-2 ${
              isCurrent ? "bg-brand-50 dark:bg-brand-950/40" : "hover:bg-brand-50 dark:hover:bg-brand-950/40"
            }`}
          >
            {employee ? (
              <UserProfilePopover
                assignee={employee}
                viewerUserId={user.id}
                className={`relative z-10 ${employeeNameClass}`}
                trigger={<span className={`min-w-0 break-words ${isCurrent ? "font-semibold" : ""}`}>{name}</span>}
              />
            ) : <span>{name}</span>}
            <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
              {copy.checklist.length > 0 && (
                <span className="text-xs text-zinc-500">{copy.checklist.filter(item => item.done).length}/{copy.checklist.length} checklist</span>
              )}
              <TaskStatusBadge value={copy.status} requiresReview={copy.requiresReview} className="text-xs" />
            </div>
            {!isCurrent && (
              <Link
                href={`/tasks/${encodeURIComponent(copy.id)}`}
                prefetch={false}
                aria-label={taskLabel}
                title={taskLabel}
                className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:outline-brand-500"
              />
            )}
          </li>
        );
      })}
    </ul>
  ) : task.executor ? (
    <UserProfilePopover
      assignee={{ id: task.executor.id, name: task.executor.name }}
      viewerUserId={user.id}
      className={employeeNameClass}
      trigger={<span className="min-w-0 break-words">{task.executor.name}</span>}
    />
  ) : "—";
  const detailRows: { label: string; value: ReactNode; stacked?: boolean }[] = [
    ...(task.customer ? [{ label: "Khách hàng", value: task.customer.name }] : []),
    ...(task.customer && task.period ? [{ label: isAdHocWork ? "Kỳ làm việc" : "Kỳ kê khai", value: task.period }] : []),
    ...(showManager ? [{
      label: "Người quản lý",
      value: task.manager ? (
        <UserProfilePopover
          assignee={{ id: task.manager.id, name: task.manager.name }}
          viewerUserId={user.id}
          className={employeeNameClass}
          trigger={<span className="min-w-0 break-words">{task.manager.name}</span>}
        />
      ) : "—",
    }] : []),
    ...(showAssignee ? [{ label: "Người phụ trách", value: task.assignee?.name ?? "—" }] : []),
    { label: assigneeLabel, value: assigneeDetails, stacked: showAssignmentGroup },
    { label: "Hạn chót", value: formatDate(task.dueAt) },
    { label: batchWhere ? "Hoàn thành bản việc" : "Hoàn thành", value: formatDate(task.completedAt) },
    ...(!isAdHocWork && task.note ? [{ label: "Ghi chú", value: task.note }] : []),
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/tasks"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Quay lại danh sách
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-2.5">
          <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100">
            {task.title}
          </h1>
          {isAdHoc && (
            <span className="rounded bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 px-2 py-0.5 text-xs font-semibold border border-violet-200 dark:border-violet-800">
              Sự vụ
            </span>
          )}
          <div className="inline-flex flex-wrap items-center gap-1.5">
            {batchWhere && (task.executor ?? task.assignee) && (
              <span className="text-xs text-zinc-500">Bản việc của {(task.executor ?? task.assignee)?.name}</span>
            )}
            <TaskStatusBadge value={task.status} requiresReview={task.requiresReview} className="px-2.5 py-0.5 text-xs font-semibold" />
          </div>
          {dueBadge}
          {(canActOnResult || showStatusControl) && (
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              {canActOnResult && (isAwaitingQc
                ? <QcReviewButton taskId={task.id} />
                : <RevertTaskButton taskId={task.id} label="Yêu cầu làm lại" />)}
              {showStatusControl && (
                <TaskStatusSelect
                  taskId={task.id}
                  value={task.status}
                  taskType={task.type}
                  statusIsAutomatic={statusIsAutomatic}
                  requiresReview={task.requiresReview}
                  disabled={Boolean(blockedByGate)}
                />
              )}
            </div>
          )}
        </div>
        {blockedByGate && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">Chờ hoàn thành bước khóa {blockedByGate}.</p>}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {isAdHocWork && (
            <section aria-labelledby="task-work-description" className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <h2 id="task-work-description" className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Nội dung công việc
              </h2>
              {task.note?.trim() ? (
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">
                  {task.note}
                </p>
              ) : task.attachments.length === 0 && (
                <p className="mt-2 text-sm text-zinc-500">Chưa có nội dung công việc.</p>
              )}
              {task.attachments.length > 0 && (
                <ul aria-label="Tài liệu hướng dẫn" className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {task.attachments.map(file => {
                    const href = `/api/files/${encodeURIComponent(file.id)}`;
                    const isImage = /^image\/(jpeg|png|gif|webp)$/.test(file.contentType ?? "");
                    return (
                      <li key={file.id} className="min-w-0">
                        <a href={href} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-zinc-200 text-sm text-brand-700 hover:border-brand-400 hover:underline dark:border-zinc-700 dark:text-brand-300">
                          {isImage && <Image src={href} alt="" width={320} height={160} unoptimized className="h-28 w-full object-cover" />}
                          <span className="flex items-center gap-2 px-3 py-2">
                            <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="break-all">{file.originalName}</span>
                          </span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
          {steps.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {isAdHoc ? "Các đầu việc con tác nghiệp" : "Các bước theo giai đoạn (SOP)"}
                </h2>
                <span className="text-xs text-zinc-500">
                  {steps.filter((s) => s.status === "DONE").length}/{steps.length} bước hoàn thành
                </span>
              </div>
              <WorkBoard
                tasks={steps}
                compact
                teamStaff={teamStaff}
                meId={user.id}
                parentTaskId={task.id}
                canQuickAssign={canAssignExecutor}
                quickAssignStaff={teamStaff}
                extraLabel={isAdHoc ? "Đầu việc con tác nghiệp" : undefined}
              />
            </div>
          )}

          <TaskDeliverablesSection taskId={task.id} dossier={dossier} />

          {(task.checklist.length > 0 || (isGroup && steps.length === 0)) && (
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 ">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {isGroup ? "Khách hàng" : "Checklist kiểm tra"} ({doneCount}/{task.checklist.length})
                </h2>
                {isGroup && <ChecklistBulkActions taskId={task.id} />}
              </div>
              <div className="space-y-2">
                {task.checklist.map((c) => (
                  <ChecklistItem
                    key={c.id}
                    id={c.id}
                    title={c.title}
                    done={c.done}
                    dueAt={c.dueAt ? c.dueAt.toISOString().slice(0, 10) : ""}
                    customerId={c.customerId}
                  />
                ))}
              </div>
              {!isGroup && addChecklistForm}
            </div>
          )}
          {!isGroup && task.checklist.length === 0 && steps.length === 0 && (
            <details className="rounded-lg border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
              <summary className="cursor-pointer text-sm font-medium text-brand-700 dark:text-brand-300">Thêm mục checklist</summary>
              {addChecklistForm}
            </details>
          )}

          {/* Nhật ký hoàn tác */}
          <TaskActivityHistory events={await readTaskActivity([task.id, ...steps.map((step) => step.id)])} />
          {reverts.length > 0 && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900/40 bg-amber-50/40 dark:bg-amber-950/20 p-6">
              <h2 className="mb-4 font-semibold text-amber-900 dark:text-amber-200">
                ↩ Lịch sử hoàn tác ({reverts.length})
              </h2>
              <ul className="space-y-3">
                {reverts.map((rv) => (
                  <li key={rv.id} className="text-sm">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">
                      {rv.revertedById ? usersMap.get(rv.revertedById) ?? "Thành viên" : "Hệ thống"}
                    </span>
                    {codeById.get(rv.taskId) && (
                      <span className="ml-2 rounded bg-white dark:bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700">
                        {codeById.get(rv.taskId)}
                      </span>
                    )}
                    <span className="ml-2 text-xs text-zinc-400">{formatDate(rv.revertedAt)}</span>
                    <div className="mt-0.5 text-zinc-700 dark:text-zinc-300">
                      Lý do: {rv.revertReason || "Không ghi lý do"}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Trao đổi nội bộ */}
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 ">
            <h2 className="mb-4 font-semibold text-zinc-900 dark:text-zinc-100">Trao đổi nội bộ</h2>
            <ul className="mb-4 space-y-3">
              {task.comments.map((cm) => (
                <li
                  key={cm.id}
                  className="rounded-lg border border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/40 p-3 text-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">
                      {cm.user?.name ?? "Thành viên"}
                    </span>
                    <span className="text-xs text-zinc-400">{formatDate(cm.createdAt)}</span>
                  </div>
                  <div className="mt-1 text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap">{cm.body}</div>
                </li>
              ))}
              {task.comments.length === 0 && (
                <li className="text-sm text-zinc-400 italic">Chưa có trao đổi nội bộ.</li>
              )}
            </ul>
            <form action={addComment} className="flex gap-2">
              <input
                name="body"
                required
                placeholder="Viết trao đổi nội bộ…"
                className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 transition-colors "
              >
                <Send className="h-3.5 w-3.5" /> Gửi
              </button>
            </form>
          </div>
        </div>

        {/* Cột thông tin công việc */}
        <div className="space-y-6 lg:col-span-1">
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 ">
            <h2 className="mb-4 font-semibold text-zinc-900 dark:text-zinc-100">Thông tin chi tiết</h2>
            {isAdHocWork && (showGroupProgress || progressChecklist.length > 0) && (
              <section aria-label={showGroupProgress ? "Tiến độ nhóm" : "Tiến độ checklist"} className="mb-4 space-y-2 rounded-lg border border-brand-200 bg-brand-50/40 p-3 text-xs dark:border-brand-900 dark:bg-brand-950/30">
                {showGroupProgress && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">Tiến độ nhóm</h3>
                    <span className={`rounded px-1.5 py-0.5 font-medium ${groupStatus === "Hoàn thành" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" : "bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300"}`}>
                      {groupStatus}
                    </span>
                  </div>
                )}
                {progressChecklist.length > 0 && (
                  <>
                    <div className="flex flex-wrap justify-between gap-1 text-zinc-600 dark:text-zinc-300">
                      <span>Tiến độ checklist</span>
                      <span className="font-semibold tabular-nums">{progressChecklistDone}/{progressChecklist.length} mục · {roundedPercent}%</span>
                    </div>
                    <div role="progressbar" aria-label="Tiến độ checklist" aria-valuemin={0} aria-valuemax={progressChecklist.length} aria-valuenow={progressChecklistDone} className="h-2 overflow-hidden rounded-full bg-brand-100 dark:bg-brand-900">
                      <div className="h-full rounded-full bg-brand-600" style={{ width: `${progressPercent}%` }} />
                    </div>
                  </>
                )}
                {showGroupProgress && (
                  <p className="font-medium text-zinc-700 dark:text-zinc-200">{completedCopies}/{assignmentCopies.length} bản việc hoàn thành</p>
                )}
              </section>
            )}
            <dl className="space-y-3 text-sm">
              {detailRows.map(({ label, value, stacked }) => (
                <div key={label} className={`border-b border-zinc-100 pb-2 last:border-b-0 last:pb-0 dark:border-zinc-800 ${stacked ? "space-y-2" : "flex justify-between gap-2"}`}>
                  <dt id={stacked ? "assignment-recipients" : undefined} className="text-zinc-500 dark:text-zinc-400">{label}</dt>
                  <dd className={`font-medium text-zinc-900 dark:text-zinc-100 ${stacked ? "" : "text-right"}`}>{value}</dd>
                </div>
              ))}
            </dl>

            {!isAdHocWork && task.note?.trim() && (
              <div className="mt-4 border-t border-zinc-200 dark:border-zinc-800 pt-4">
                <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Ghi chú
                </div>
                <p className="whitespace-pre-wrap text-sm text-zinc-800 dark:text-zinc-200 bg-zinc-50 dark:bg-zinc-800/50 p-3 rounded-lg border border-zinc-100 dark:border-zinc-800">
                  {task.note}
                </p>
              </div>
            )}

            {task.customer && (
              <div className="mt-5 border-t border-zinc-200 dark:border-zinc-800 pt-4">
                <Link
                  href={`/customers/${task.customer.id}`}
                  className="inline-flex items-center text-sm font-semibold text-brand-600 dark:text-brand-400 hover:underline"
                >
                  → Xem hồ sơ khách hàng
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
