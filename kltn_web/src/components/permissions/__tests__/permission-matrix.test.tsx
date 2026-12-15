import React, { isValidElement, type ComponentProps, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { PermissionMatrix } from "../PermissionMatrix";

const hooks = vi.hoisted(() => ({ cursor: 0, values: [] as unknown[] }));
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useState(initial: unknown) {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) hooks.values[index] = initial;
    return [hooks.values[index], (next: unknown) => {
      hooks.values[index] = typeof next === "function" ? next(hooks.values[index]) : next;
    }];
  },
}));

beforeEach(() => { hooks.values = []; });

function elements(node: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
}

function draw(matrix: ReactElement<ComponentProps<typeof PermissionMatrix>>) {
  hooks.cursor = 0;
  return PermissionMatrix(matrix.props);
}

function groupButtons(tree: ReturnType<typeof draw>) {
  return elements(tree).filter((element) => element.type === "button" && "aria-expanded" in element.props);
}

function renderExpanded(matrix: ReactElement<ComponentProps<typeof PermissionMatrix>>) {
  const [group] = groupButtons(draw(matrix));
  (group.props.onClick as () => void)();
  return renderToStaticMarkup(draw(matrix));
}

it("starts with every group collapsed and opens relevant rows when filtering", () => {
  const matrix = (
    <PermissionMatrix
      columns={[{ id: "SALES", label: "Kinh doanh", header: "Kinh doanh" }]}
      registry={[
        { key: "crm.view", label: "Xem khách hàng", description: "", moduleCode: "crm", module: "CRM" },
        { key: "contracts.activate", label: "Kích hoạt hợp đồng", description: "", moduleCode: "contracts", module: "Hợp đồng" },
      ]}
      modules={[{ code: "crm", label: "CRM" }, { code: "contracts", label: "Hợp đồng" }]}
      cell={() => ({ granted: false, description: "Chưa cấp" })}
      onToggle={() => undefined}
    />
  );

  const initial = draw(matrix);
  const groups = groupButtons(initial);
  expect(groups.map((group) => group.props["aria-expanded"])).toEqual([false, false]);
  expect(renderToStaticMarkup(initial)).not.toContain("Xem khách hàng");
  (groups[0].props.onClick as () => void)();

  const opened = draw(matrix);
  expect(groupButtons(opened).map((group) => group.props["aria-expanded"])).toEqual([true, false]);
  expect(renderToStaticMarkup(opened)).toContain("Xem khách hàng");
  (groupButtons(opened)[0].props.onClick as () => void)();
  expect(renderToStaticMarkup(draw(matrix))).not.toContain("Xem khách hàng");

  const search = elements(draw(matrix)).find((element) => element.type === "input" && element.props.type !== "checkbox");
  expect(search).toBeDefined();
  (search!.props.onChange as (event: { target: { value: string } }) => void)({ target: { value: "contracts.activate" } });
  const filtered = draw(matrix);
  expect(groupButtons(filtered).map((group) => group.props["aria-expanded"])).toEqual([true]);
  expect(renderToStaticMarkup(filtered)).toContain("Kích hoạt hợp đồng");
});

it("renders comparable semantic columns, protected CEO cells and exact ergonomic dimensions", () => {
  const html = renderExpanded(
    <PermissionMatrix
      columns={[
        { id: "CEO", label: "CEO", header: "CEO" },
        { id: "SALES", label: "Kinh doanh", header: "Kinh doanh" },
      ]}
      registry={[
        {
          key: "contracts.activate",
          label: "Kích hoạt hợp đồng",
          description: "Phê duyệt hiệu lực",
          moduleCode: "contracts",
          module: "Hợp đồng",
        },
      ]}
      modules={[{ code: "contracts", label: "Hợp đồng" }]}
      cell={(code) => ({
        granted: code === "CEO",
        locked: code === "CEO",
        description: code === "CEO" ? "Bất biến" : "Chưa cấp",
      })}
      onToggle={() => undefined}
    />,
  );
  expect(html).toContain('scope="col"');
  expect(html).toContain('scope="row"');
  expect(html).toContain("md:[--matrix-label-width:320px]");
  expect(html).toContain("min-width:calc(var(--matrix-label-width) + 176px)");
  expect(html).toContain("height:64px");
  expect(html).toContain("h-[48px] w-[48px]");
  expect(html).toContain("h-[28px] w-[28px]");
  expect(html).toContain('aria-disabled="true"');
  expect(html).toContain(
    "Kích hoạt hợp đồng (contracts.activate) · Kinh doanh · Chưa cấp",
  );
});

it("shows an actionable empty state instead of an empty scroll area", () => {
  const html = renderToStaticMarkup(
    <PermissionMatrix
      columns={[]}
      registry={[]}
      modules={[]}
      cell={() => ({ granted: false, description: "" })}
      onToggle={() => undefined}
    />,
  );
  expect(html).toContain('role="status"');
  expect(html).toContain("Không có dữ liệu phù hợp");
});

it("shows inherited grants in green while preserving distinct explicit exception colors", () => {
  const states = {
    inheritedGrant: {
      granted: true,
      source: "INHERIT" as const,
      description: "Kế thừa",
    },
    inheritedNone: {
      granted: false,
      source: "INHERIT" as const,
      description: "Chưa cấp",
    },
    explicitAllow: {
      granted: true,
      source: "ALLOW" as const,
      description: "Cấp thêm",
    },
    explicitDeny: {
      granted: false,
      source: "DENY" as const,
      description: "Tước quyền",
    },
  };
  const html = renderExpanded(
    <PermissionMatrix
      columns={Object.keys(states).map((id) => ({ id, label: id, header: id }))}
      registry={[
        {
          key: "crm.view",
          label: "Xem khách hàng",
          description: "",
          moduleCode: "crm",
          module: "CRM",
        },
      ]}
      modules={[{ code: "crm", label: "Khách hàng" }]}
      cell={(id) => states[id as keyof typeof states]}
      onToggle={() => undefined}
    />,
  );
  const tags = [...html.matchAll(/<button[^>]*aria-label="[^"]*"[^>]*>/g)].map(
    (match) => match[0],
  );
  expect(tags.find((tag) => tag.includes("inheritedGrant"))).toContain(
    "bg-emerald-100",
  );
  expect(tags.find((tag) => tag.includes("inheritedNone"))).toContain(
    "bg-zinc-100",
  );
  expect(tags.find((tag) => tag.includes("explicitAllow"))).toContain(
    "bg-emerald-500",
  );
  expect(tags.find((tag) => tag.includes("explicitDeny"))).toContain(
    "bg-rose-500",
  );
});
