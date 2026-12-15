import { z } from "zod";
import { ServiceStatus } from "@prisma/client";

export const customerColumns = [
  { key: "fileCode", label: "Mã KH" },
  { key: "name", label: "Tên khách hàng / Công ty" },
  { key: "taxCode", label: "MST / Số định danh" },
  { key: "serviceStatus", label: "Trạng thái" },
  { key: "assignee", label: "Phụ trách & Quản lý" },
] as const;

export const customerListQuery = z.object({
  q: z.string().max(300).optional(),
  status: z.nativeEnum(ServiceStatus).optional(),
  assignee: z.string().max(128).optional(),
  scope: z.enum(["MINE", "TEAM", "ALL"]).optional(),
  review: z.literal("1").optional(),
  page: z.string().max(16).optional(),
  size: z.string().max(16).optional(),
  sort: z.enum(["fileCode", "name", "taxCode", "serviceStatus", "assignee"]).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
});

export type CustomerListQuery = z.infer<typeof customerListQuery>;
