"use client";

import { Layers, Users, Clock, TrendingUp, CheckCircle2, AlertCircle } from "lucide-react";

interface CategoryStat {
  categoryId: string;
  categoryName: string;
  categoryCode: string;
  totalParents: number;
  totalSubs: number;
  doneSubs: number;
  doingSubs: number;
  waitingSubs: number;
  stuckSubs: number;
  reviewSubs: number;
  progressPercent: number;
}

interface UserStat {
  userId: string;
  userName: string;
  userRole: string;
  totalTasks: number;
  doneTasks: number;
  doingTasks: number;
  waitingTasks: number;
  stuckTasks: number;
  reviewTasks: number;
}

interface ManagerDashboardData {
  period: string;
  totalParents: number;
  categoryStats: CategoryStat[];
  userStats: UserStat[];
}

export function ManagerDashboardPanel({ data }: { data: ManagerDashboardData }) {
  const totalSubtasks = data.categoryStats.reduce((sum, c) => sum + c.totalSubs, 0);
  const doneSubtasks = data.categoryStats.reduce((sum, c) => sum + c.doneSubs, 0);
  const doingSubtasks = data.categoryStats.reduce((sum, c) => sum + c.doingSubs, 0);
  const waitingSubtasks = data.categoryStats.reduce((sum, c) => sum + c.waitingSubs, 0);
  const stuckSubtasks = data.categoryStats.reduce((sum, c) => sum + c.stuckSubs, 0);
  const reviewSubtasks = data.categoryStats.reduce((sum, c) => sum + c.reviewSubs, 0);
  const overallProgress = totalSubtasks > 0 ? Math.round((doneSubtasks / totalSubtasks) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Overview Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900  space-y-1">
          <div className="flex items-center justify-between text-zinc-500">
            <span className="text-xs font-medium">Hợp đồng / Dự án</span>
            <Layers className="h-4 w-4 text-brand-500" />
          </div>
          <div className="text-2xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100">{data.totalParents}</div>
        </div>

        <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900  space-y-1">
          <div className="flex items-center justify-between text-zinc-500">
            <span className="text-xs font-medium">Tổng tiến độ</span>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{overallProgress}%</div>
        </div>

        <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900  space-y-1">
          <div className="flex items-center justify-between text-zinc-500">
            <span className="text-xs font-medium">Đang xử lý</span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {doingSubtasks + waitingSubtasks + reviewSubtasks}
          </div>
        </div>

        <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900  space-y-1">
          <div className="flex items-center justify-between text-zinc-500">
            <span className="text-xs font-medium">Vướng mắc</span>
            <AlertCircle className="h-4 w-4 text-red-500" />
          </div>
          <div className="text-2xl font-bold tabular-nums text-red-600 dark:text-red-400">{stuckSubtasks}</div>
        </div>
      </div>

      {/* Progress by Service Category */}
      <div className="p-5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900  space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.categoryStats.map((cat) => (
            <div key={cat.categoryId} className="p-4 rounded-lg border border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950/40 space-y-2">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">{cat.categoryName}</span>
                <span className="shrink-0 font-semibold tabular-nums text-brand-600 dark:text-brand-400">{cat.progressPercent}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-brand-500 transition-all duration-300"
                  style={{ width: `${cat.progressPercent}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums text-zinc-500">
                <span>{cat.doneSubs}/{cat.totalSubs} hoàn thành</span>
                <span>{cat.doingSubs} đang làm · {cat.waitingSubs} chờ tài liệu</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Workload by Staff */}
      <div className="p-5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900  space-y-4">
        <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-900 dark:text-zinc-100">
          <Users className="h-4 w-4 text-brand-500" />
          <span>Phân bổ Khối lượng & Tiến độ Nhân sự</span>
        </h2>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm tabular-nums">
            <thead className="text-xs text-zinc-600 dark:text-zinc-400">
              <tr className="border-b border-zinc-200 font-semibold dark:border-zinc-800">
                <th className="pb-3 font-semibold">Nhân sự</th>
                <th className="pb-3 text-center font-semibold">Vai trò</th>
                <th className="pb-3 text-center font-semibold">Tổng công việc</th>
                <th className="pb-3 text-center font-semibold">Đang làm</th>
                <th className="pb-3 text-center font-semibold">Chờ tài liệu</th>
                <th className="pb-3 text-center font-semibold">Chờ duyệt</th>
                <th className="pb-3 text-center font-semibold">Vướng mắc</th>
                <th className="pb-3 text-right font-semibold">Đã hoàn thành</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {data.userStats.map((u) => (
                <tr key={u.userId} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                  <td className="py-3 font-semibold text-zinc-800 dark:text-zinc-200">{u.userName}</td>
                  <td className="py-3 text-center text-zinc-500">{u.userRole}</td>
                  <td className="py-3 text-center font-semibold text-zinc-700 dark:text-zinc-300">{u.totalTasks}</td>
                  <td className="py-3 text-center font-medium text-blue-600 dark:text-blue-400">{u.doingTasks}</td>
                  <td className="py-3 text-center font-medium text-amber-600 dark:text-amber-400">{u.waitingTasks}</td>
                  <td className="py-3 text-center font-medium text-purple-600 dark:text-purple-400">{u.reviewTasks}</td>
                  <td className="py-3 text-center font-medium text-red-600 dark:text-red-400">{u.stuckTasks}</td>
                  <td className="flex items-center justify-end gap-1 py-3 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3 w-3 text-emerald-500 inline" />
                    <span>{u.doneTasks}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
