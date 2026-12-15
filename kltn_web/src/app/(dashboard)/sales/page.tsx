import { SalesPipeline } from "@/modules/sales/components/SalesPipeline";

export const metadata = {
  title: "Quản lý Bán hàng & Sales Pipeline Kanban | ERP/CRM",
  description: "Bảng Kanban theo dõi quy trình bán hàng và tư vấn khách hàng đa ngành",
};

export default function SalesPipelinePage() {
  return <SalesPipeline />;
}
