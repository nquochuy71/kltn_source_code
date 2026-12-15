import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ConfirmProvider } from "@/components/common/ConfirmProvider";
import { RoleMatrixEditor } from "../RoleMatrixEditor";
import { UserMatrixEditor } from "../UserMatrixEditor";

vi.mock("@/modules/settings/roles-actions", () => ({}));
vi.mock("@/modules/admin/permissions-actions", () => ({}));
const permissions = [
  {
    key: "crm.view",
    label: "Xem khách hàng",
    description: "Xem hồ sơ",
    module: "CRM",
    moduleCode: "crm",
  },
];
const modules = [{ code: "crm", label: "Khách hàng" }];

it("keeps role save actions before the scrolling matrix instead of floating over its rows", () => {
  const html = renderToStaticMarkup(
    <ConfirmProvider>
      <RoleMatrixEditor
        initialRoles={[{ code: "SALES", name: "Kinh doanh" }]}
        initialPermissions={{ SALES: ["crm.view"] }}
        initialUsers={[]}
        registry={permissions}
        modules={modules}
      />
    </ConfirmProvider>,
  );
  expect(html.indexOf("Lưu quyền hạn")).toBeLessThan(html.indexOf("<table"));
  expect(html).toContain('aria-label="Xem chi tiết vai trò Kinh doanh"');
  expect(html).not.toContain("0 thành viên");
  expect(html).not.toContain("sticky bottom-0");
  expect(html).toContain("width:100%");
  expect(html).toContain("min-width:calc(var(--matrix-label-width) + 88px)");
});

it("keeps employee save actions outside and before the table as well", () => {
  const html = renderToStaticMarkup(
    <ConfirmProvider>
      <UserMatrixEditor
        currentUserId="admin"
        data={{ users: [], modules, permissions, rolePermissions: {} }}
      />
    </ConfirmProvider>,
  );
  expect(html.indexOf("Lưu ngoại lệ")).toBeLessThan(html.indexOf("<table"));
  expect(html).not.toContain("sticky bottom-0");
});
