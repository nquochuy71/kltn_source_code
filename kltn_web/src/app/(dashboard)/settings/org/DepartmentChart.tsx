"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Building2, ChevronDown, ChevronUp, Network, Users } from "lucide-react";
import { Tree, TreeNode } from "react-organizational-chart";
import type { OrganizationPerson } from "@/modules/settings/org-actions";
import { OrganizationPersonPopover } from "./OrganizationPersonPopover";

type ChartDepartment = {
  id: string;
  name: string;
  code: string;
  manager: OrganizationPerson | null;
  positions: { id: string; name: string; code: string }[];
};

type Props = {
  departments: ChartDepartment[];
  employees: OrganizationPerson[];
  viewerUserId: string;
  onSelectDepartment: (id: string) => void;
};

const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500";

export function DepartmentChart({ departments, employees, viewerUserId, onSelectDepartment }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = viewport.current;
    if (element) element.scrollLeft = Math.max(0, (element.scrollWidth - element.clientWidth) / 2);
  }, [departments.length]);
  const members = useMemo(() => {
    const byDepartment = new Map<string, OrganizationPerson[]>();
    for (const employee of employees) {
      if (!employee.departmentId) continue;
      const list = byDepartment.get(employee.departmentId) ?? [];
      list.push(employee);
      byDepartment.set(employee.departmentId, list);
    }
    return byDepartment;
  }, [employees]);

  if (!departments.length) {
    return <div className="rounded-lg border border-zinc-200 bg-white px-6 py-16 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">Chưa có phòng ban. Bấm Tạo mới để thêm phòng ban đầu tiên.</div>;
  }

  const toggle = (id: string) => setExpanded(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <div ref={viewport} aria-label="Sơ đồ phòng ban và vị trí" tabIndex={0} className={`overflow-auto rounded-lg border border-zinc-200 bg-zinc-50/50 text-zinc-300 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-700 ${focus}`}>
      <div className="flex min-w-max justify-center px-6 py-10">
        <Tree lineColor="currentColor" lineWidth="1px" lineHeight="32px" lineBorderRadius="6px" nodePadding="12px" label={
          <div className="mx-auto w-60 overflow-hidden rounded-lg border border-brand-500/30 bg-white text-zinc-900 dark:border-brand-500/40 dark:bg-zinc-900 dark:text-zinc-100">
            <div className="flex items-center justify-center gap-2 bg-brand-500 px-4 py-3 font-semibold text-white"><Building2 className="h-4 w-4" />Công ty</div>
            <div className="px-4 py-3 text-sm text-zinc-500">{departments.length} phòng ban</div>
          </div>
        }>
          {departments.map(department => {
            const departmentMembers = members.get(department.id) ?? [];
            const isExpanded = expanded.has(department.id);
            return (
              <TreeNode key={department.id} label={
                <div className="mx-auto w-60 overflow-hidden rounded-lg border border-zinc-200 bg-white text-left text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
                  <button type="button" onClick={() => onSelectDepartment(department.id)} className={`block w-full bg-brand-50 px-4 py-2.5 text-left font-semibold text-brand-700 hover:bg-brand-500/10 dark:bg-brand-950 dark:text-brand-400 dark:hover:bg-brand-500/20 ${focus}`}>{department.name}</button>
                  <div className="space-y-3 px-4 py-3">
                    <div>
                      <div className="text-xs text-zinc-500">Trưởng phòng</div>
                      {department.manager ? <OrganizationPersonPopover person={department.manager} viewerUserId={viewerUserId} /> : <div className="py-2 text-zinc-400">Chưa bổ nhiệm</div>}
                    </div>
                    <button type="button" onClick={() => onSelectDepartment(department.id)} className={`flex items-center gap-2 rounded text-brand-600 hover:underline dark:text-brand-400 ${focus}`}><Users className="h-4 w-4" />{departmentMembers.length} nhân viên</button>
                  </div>
                  {department.positions.length > 0 && (
                    <button type="button" aria-expanded={isExpanded} aria-label={`${isExpanded ? "Thu gọn" : "Mở rộng"} vị trí của ${department.name}`} onClick={() => toggle(department.id)} className={`flex w-full items-center justify-center gap-2 border-t border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 ${focus}`}>
                      {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      {isExpanded ? "Thu gọn" : `Mở rộng · ${department.positions.length} vị trí`}
                    </button>
                  )}
                </div>
              }>
                {isExpanded ? department.positions.map(position => {
                  const positionMembers = departmentMembers.filter(employee => employee.positionId === position.id);
                  return (
                    <TreeNode key={position.id} label={
                      <div className="mx-auto w-56 overflow-hidden rounded-lg border border-zinc-200 bg-white text-left text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
                        <button type="button" onClick={() => onSelectDepartment(department.id)} className={`flex w-full items-start gap-2 bg-zinc-100 px-3 py-2.5 text-left font-semibold hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 ${focus}`}><Network className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />{position.name}</button>
                        <div className="border-b border-zinc-100 px-3 py-2 text-xs text-zinc-500 dark:border-zinc-800">{positionMembers.length} nhân viên</div>
                        <div className="max-h-40 overflow-y-auto px-3 py-2">
                          {positionMembers.length ? <ul className="space-y-1">{positionMembers.map(employee => <li key={employee.id}><OrganizationPersonPopover person={employee} viewerUserId={viewerUserId} /></li>)}</ul> : <span className="text-xs text-zinc-400">Chưa có nhân viên</span>}
                        </div>
                      </div>
                    } />
                  );
                }) : null}
              </TreeNode>
            );
          })}
        </Tree>
      </div>
    </div>
  );
}
