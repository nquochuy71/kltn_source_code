import Link from "next/link";
import {
  ArrowDown, ArrowUpRight, BriefcaseBusiness, CalendarClock, ChartNoAxesColumn,
  CircleCheck, FileDown, Radar as RadarIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import type { ManagerDashboard } from "../service";
import { dashboardSearch } from "../filters";
import { ADHOC_LABELS, SOURCE_LABELS, STATUS_LABELS } from "../kpi-calculator";
import { FilterBar } from "./FilterBar";
import { Radar } from "./Radar";
import { StaffMatrix } from "./StaffMatrix";
import { Disclosure, Facts, hours, number, rate, ReportTable, Section, time } from "./report-ui";

function Metric({ title, value, icon, children }: { title: string; value: ReactNode; icon: ReactNode; children: ReactNode }) {
  return <div className="min-w-0 rounded-xl border border-zinc-200 bg-white p-4">
    <div className="flex items-center gap-2 text-sm font-medium leading-tight text-zinc-600">
      <span className="text-brand-700 [&_svg]:size-4" aria-hidden>{icon}</span>{title}
    </div>
    <p className="mb-1 mt-2 text-2xl font-semibold leading-tight tracking-tight text-zinc-950 sm:text-3xl">{value}</p>
    <div className="text-xs leading-relaxed text-zinc-600">{children}</div>
  </div>;
}

const delta = (value: number) => (value > 0 ? "+" : "") + number(value);
const tones = {
  todo: "bg-zinc-400", doing: "bg-blue-500", waiting: "bg-amber-500", awaitingSubmission: "bg-orange-500",
  review: "bg-violet-500", stuck: "bg-red-500", done: "bg-emerald-600",
};

function Overview({ data }: { data: ManagerDashboard }) {
  const { kpis: k, jobs, deltas } = data;
  const alerts = data.radar.filter(item => item.group !== "batch");
  const priority = alerts.filter(item => item.urgent).length;
  const visibleStatuses = (Object.keys(tones) as (keyof typeof tones)[]).filter(id => k.buckets[id] > 0);
  return <>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Metric title="Tổng đầu việc" value={number(k.total)} icon={<BriefcaseBusiness />}>
        {jobs.total > 0 ? `Trong ${number(jobs.total)} công việc chính` : "Chưa có công việc"}
      </Metric>
      <Metric title="Hoàn thành" value={k.completion === null ? "—" : rate(k.completion)} icon={<CircleCheck />}>
        {k.buckets.done > 0 ? `${number(k.buckets.done)} đầu việc đã xong` : k.total > 0 ? "Chưa có việc hoàn thành" : "Chưa có dữ liệu"}
      </Metric>
      <Metric title="Đang quá hạn" value={<span className={k.deadlines.overdue ? "text-red-700" : undefined}>{number(k.deadlines.overdue)}</span>} icon={<CalendarClock />}>
        {k.deadlines.overdue > 0 ? `Trễ cộng dồn ${hours(k.activeOverdue)}` : k.total > 0 ? "Không có việc quá hạn" : "Chưa có công việc"}
      </Metric>
      <Metric title="Cảnh báo" value={number(alerts.length)} icon={<RadarIcon />}>
        {alerts.length > 0 ? <a href="#risk-radar" className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline">
          {priority > 0 && priority < alerts.length ? `${priority} mục ưu tiên` : "Xem việc cần xử lý"} <ArrowDown aria-hidden className="size-3" />
        </a> : "Không có cảnh báo"}
      </Metric>
    </div>
    {visibleStatuses.length > 0 && <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3">
      <h2 className="mb-2 text-sm font-semibold text-zinc-900">Tình trạng đầu việc</h2>
      <div className="mb-2 flex h-2 overflow-hidden rounded-full bg-zinc-100" aria-hidden>
        {visibleStatuses.map(id => <span key={id} className={tones[id]} style={{ width: (k.buckets[id] / k.total * 100) + "%" }} />)}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-zinc-600">
        {visibleStatuses.map(id => <li key={id} className="inline-flex items-center gap-1.5">
          <span aria-hidden className={`size-2 rounded-full ${tones[id]}`} />{STATUS_LABELS[id]} <strong className="text-zinc-900">{k.buckets[id]}</strong>
        </li>)}
      </ul>
    </div>}
    <Disclosure title="Chi tiết chỉ số">
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Facts title="Tiến độ và nguồn việc" entries={[
          { label: "Công việc chính theo quy trình", value: jobs.sop || null },
          { label: "Công việc chính giao tay", value: jobs.adhoc || null },
          ...data.sourceRows.map(row => ({ label: "Đầu việc · " + SOURCE_LABELS[row.source], value: row.total })),
          { label: "Hoàn thành theo giờ định mức", value: k.weighted === null ? "Chưa có định mức" : rate(k.weighted) },
        ]} />
        <Facts title="Đúng hạn và chứng từ" entries={[
          { label: "Tỷ lệ đúng hạn", value: k.otd === null ? "Chưa đủ dữ liệu" : rate(k.otd) },
          { label: "Xong sớm", value: k.deadlines.early || null },
          { label: "Xong đúng hạn", value: k.deadlines.onTime || null },
          { label: "Xong trễ", value: k.deadlines.late || null },
          { label: "Giờ trễ của việc đã xong", value: k.completedLate > 0 ? hours(k.completedLate) : null },
          { label: "Chờ chứng từ", value: k.waitHours > 0 ? hours(k.waitHours) : null },
          { label: "Chờ chứng từ trong lúc quá hạn", value: k.waitDuringLate > 0 ? hours(k.waitDuringLate) : null },
        ]} />
        <Facts title="Giờ và hiệu suất" entries={[
          { label: "Giờ định mức đã hoàn thành", value: k.benchmark > 0 ? hours(k.earned) : "Chưa có định mức" },
          { label: "Giờ chấm công", value: data.canViewAttendance ? data.attendance ? hours(data.attendance) : "Chưa ghi nhận giờ" : null },
          { label: "Hiệu suất quỹ giờ", value: data.canViewAttendance && data.utilization !== null ? rate(data.utilization) : null },
          { label: "Giờ ghi trên công việc", value: k.recorded > 0 ? hours(k.recorded) : null },
          { label: "Giờ đang tính tạm", value: k.running > 0 ? hours(k.running) : null },
          { label: "Việc có ghi thời gian", value: k.timer || null },
          { label: "Việc bị giới hạn giờ", value: k.capped || null },
          { label: "Việc thiếu dữ liệu tính giờ", value: k.missingTimer || null },
          { label: "Chênh lệch so với định mức", value: k.variance === null ? null : hours(k.variance) },
        ]} />
        <Facts title="Kiểm duyệt và vướng mắc" entries={[
          { label: "Đạt ngay lần duyệt đầu", value: k.fpy === null ? "Chưa có quyết định" : rate(k.fpy) },
          { label: "Việc đã có quyết định", value: k.qcDecided || null },
          { label: "Lượt trả lại", value: k.rework || null },
          { label: "Chờ nộp kiểm duyệt", value: k.buckets.awaitingSubmission || null },
          { label: "Chờ duyệt", value: k.buckets.review || null },
          { label: "Vướng mắc", value: k.buckets.stuck || null },
          { label: "Vướng mắc từ 4 giờ", value: k.stuckOverFourHours || null },
        ]} />
        {deltas && <Facts title={`So với kỳ ${data.previous}`} entries={[
          { label: "Công việc chính", value: deltas.jobs ? delta(deltas.jobs) : null },
          { label: "Đầu việc", value: deltas.units ? delta(deltas.units) : null },
          { label: "Giờ định mức hoàn thành trong tháng", value: deltas.earnedInMonth ? delta(deltas.earnedInMonth) + " giờ" : null },
        ]} />}
      </div>
    </Disclosure>
  </>;
}

function Workflow({ data }: { data: ManagerDashboard }) {
  const { funnel } = data;
  const milestones = [
    { label: "Đã sinh / giao", value: funnel.generated }, { label: "Đã bắt đầu", value: funnel.started },
    { label: "Xong việc", value: funnel.complete }, { label: "Đã duyệt QC", value: funnel.approved },
    { label: "Đã bàn giao", value: funnel.delivered }, { label: "Đã khóa kỳ", value: funnel.locked },
  ];
  return <>
    {data.sourceRows.length > 0 &&
    <ReportTable headers={["Nguồn việc", "Đầu việc", "Hoàn thành", "OTD", "Giờ trễ", "Lượt trả lại", "Chu kỳ xử lý TB"]}>
      {data.sourceRows.map(row => {
        return <tr key={row.source}>
          <td className="font-semibold">{SOURCE_LABELS[row.source]}</td><td>{row.total}</td><td>{rate(row.completion)}</td><td>{rate(row.otd)}</td>
          <td>{hours(row.activeOverdue + row.completedLate)}</td><td>{row.rework}</td><td>{hours(row.cycleHours)}</td>
        </tr>;
      })}
      {data.adhocRows.map(row => <tr key={row.source} className="bg-zinc-50 text-zinc-600">
        <td>↳ {ADHOC_LABELS[row.source]}</td><td>{row.total}</td><td>{rate(row.completion)}</td><td>{rate(row.otd)}</td>
        <td>{hours(row.activeOverdue + row.completedLate)}</td><td>{row.rework}</td><td>{hours(row.cycleHours)}</td>
      </tr>)}
    </ReportTable>}
    <div className="mt-5 grid gap-4 lg:grid-cols-2">
      <div>
        <h3 className="mb-2 text-sm font-semibold text-zinc-900">Danh mục</h3>
        <ReportTable headers={["Danh mục", "Đã xong / Tổng", "Theo định mức"]}>
          {data.categoryRows.map(row => <tr key={row.id}><td>{row.name}</td><td>{row.buckets.done}/{row.total}</td><td>{rate(row.weighted)}</td></tr>)}
          {!data.categoryRows.length && <tr><td colSpan={3} className="text-zinc-600">Chưa có đầu việc.</td></tr>}
        </ReportTable>
      </div>
      <div>
        <h3 className="mb-2 text-sm font-semibold text-zinc-900">Giai đoạn SOP</h3>
        <ReportTable headers={["Giai đoạn", "Còn tồn", "Quá hạn", "Vướng"]}>
          {data.stages.map(row => <tr key={row.phase}><td title={row.labels.join(" · ")}>Giai đoạn {row.phase}</td><td>{row.total - row.buckets.done}</td><td>{row.deadlines.overdue}</td><td>{row.buckets.stuck}</td></tr>)}
          {!data.stages.length && <tr><td colSpan={4} className="text-zinc-600">Chưa có giai đoạn trong bộ lọc.</td></tr>}
        </ReportTable>
      </div>
      <div>
        <h3 className="mb-2 text-sm font-semibold text-zinc-900">Thời gian ở trạng thái hiện tại</h3>
        <ReportTable headers={["Trạng thái", "Việc có dữ liệu", "Thời gian TB"]}>
          {data.aging.map(row => <tr key={row.bucket}><td>{STATUS_LABELS[row.bucket]}</td><td>{row.count}</td><td>{hours(row.hours)}</td></tr>)}
        </ReportTable>
      </div>
      <div>
        <h3 className="mb-2 text-sm font-semibold text-zinc-900">Đóng kỳ và bàn giao</h3>
        <ul className="space-y-2.5 rounded-lg border border-zinc-200 px-3 py-2.5">
          {milestones.map(row => <li key={row.label} className="grid grid-cols-[7rem_1fr_2rem] items-center gap-2 text-sm">
            <span>{row.label}</span><div className="h-1.5 overflow-hidden rounded-full bg-zinc-100" aria-hidden>
              <div className="h-full bg-brand-500" style={{ width: (funnel.generated ? row.value / funnel.generated * 100 : 0) + "%" }} />
            </div><strong className="text-right">{row.value}</strong>
          </li>)}
        </ul>
      </div>
    </div>
  </>;
}

export function Dashboard({ data }: { data: ManagerDashboard }) {
  const search = dashboardSearch(data.filters).toString();
  return <div className="min-w-0 space-y-4 tabular-nums">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-zinc-950 sm:text-3xl">
          <ChartNoAxesColumn aria-hidden className="size-7 shrink-0 text-brand-600" /> Giám sát công việc
        </h1>
        <p className="mt-1 text-sm text-zinc-600">Dữ liệu lúc {time(data.now)}</p>
      </div>
      <Link href={`/work/manager/export?${search}`} prefetch={false} download
        className="inline-flex items-center gap-2 rounded-lg border border-brand-200 bg-white px-3.5 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">
        <FileDown aria-hidden className="size-4" /> Xuất Excel
      </Link>
    </header>
    <FilterBar key={search} filters={data.filters} options={data.options} />
    <Overview data={data} />
    <Section id="risk-radar" title="Việc cần theo dõi"><Radar key={search} items={data.radar} filters={data.filters} /></Section>
    <Section id="staff" title={data.filters.perspective === "worker" ? "Tiến độ nhân sự" : "Theo người phụ trách"}>
      <StaffMatrix rows={data.staffRows} attendance={data.canViewAttendance} supervisor={data.filters.perspective === "supervisor"} />
    </Section>
    <Disclosure title="Phân tích tiến độ quy trình"><Workflow data={data} /></Disclosure>
    <Disclosure title="Khách hàng cần theo dõi">
      {data.customerRisk.length ? <ReportTable headers={["Khách hàng", "Đang quá hạn", "Hoàn thành trễ", "Ngày chờ chứng từ", "Lượt trả lại", "Giờ task / Định mức"]}>
        {data.customerRisk.slice(0, 10).map(row => <tr key={row.id}>
          <td><Link className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline" href={`/customers/${row.id}`}>{row.name}<ArrowUpRight aria-hidden className="size-3.5" /></Link></td>
          <td>{row.deadlines.overdue}</td><td>{row.deadlines.late}</td><td>{number(row.waitHours / 24)}</td><td>{row.rework}</td><td>{rate(row.actualToStandard)}</td>
        </tr>)}
      </ReportTable> : <p className="text-sm text-zinc-600">Chưa có rủi ro khách hàng trong bộ lọc.</p>}
    </Disclosure>
    <Disclosure title="Thời gian phản hồi của người duyệt">
      {data.reviewers.length ? <ReportTable headers={["Người duyệt / quản lý", "Chờ duyệt", "Chờ gỡ vướng", "Hồ sơ chờ lâu nhất", "Duyệt / trả lại TB", "Gỡ vướng TB"]}>
        {data.reviewers.map(row => <tr key={row.id}><td className="font-semibold">{row.name}</td><td>{row.pending}</td><td>{row.pendingStuck}</td>
          <td>{row.pending || row.pendingStuck ? hours(row.oldestHours) : "—"}</td>
          <td>{hours(row.qcHours)} · {row.qcCount} lượt</td><td>{hours(row.resolutionHours)} · {row.resolved} lượt</td></tr>)}
      </ReportTable> : <p className="text-sm text-zinc-600">Chưa có dữ liệu duyệt hoặc gỡ vướng.</p>}
    </Disclosure>
  </div>;
}
