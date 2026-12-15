"use server";

import { revalidateSalesRecords } from "@/modules/sales/record-revalidation";
import { requirePermission } from "@/lib/rbac";
import { getActor } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { ServiceStatus, ImportRowStatus } from "@prisma/client";
import { read, utils } from "xlsx";
import { nextFileCode } from "@/lib/customer-code";

function cleanTaxCode(v: unknown): string {
  if (v == null) return "";
  return String(v).trim().replace(/[^0-9-]/g, "");
}

function parseBigInt(v: unknown): bigint | null {
  if (v == null) return null;
  const cleaned = String(v).replace(/[^0-9]/g, "");
  return cleaned ? BigInt(cleaned) : null;
}

function parseDate(v: unknown): Date | null {
  if (v == null) return null;
  if (v instanceof Date) return v;
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? null : d;
}

function parseServiceStatus(v: unknown): ServiceStatus {
  const s = String(v).trim().toUpperCase();
  if (Object.values(ServiceStatus).includes(s as ServiceStatus)) {
    return s as ServiceStatus;
  }
  if (s.includes("HOẠT ĐỘNG") || s.includes("HOAT DONG")) return ServiceStatus.ACTIVE;
  if (s.includes("TẠM NGƯNG") || s.includes("TAM NGUNG")) return ServiceStatus.PAUSED;
  if (s.includes("NGƯNG") || s.includes("NGUNG")) return ServiceStatus.CHURNED;
  if (s.includes("RÀ SOÁT") || s.includes("RA SOAT")) return ServiceStatus.REVIEWING;
  if (s.includes("GIẢI THỂ") || s.includes("GIAI THE")) return ServiceStatus.DISSOLVED;
  return ServiceStatus.LEAD;
}

export async function importCustomersExcel(fd: FormData) {
  const actor = await getActor();
  if (!actor) {
    return { ok: false, error: "Không có quyền thực hiện thao tác này" };
  }

  await requirePermission(actor.userId, actor.role, "crm.import");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Vui lòng chọn file Excel hợp lệ" };
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const workbook = read(buffer, { type: "buffer", cellDates: true });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    
    const rows = utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
    
    if (rows.length === 0) {
      return { ok: false, error: "File Excel rỗng" };
    }

    const batch = await prisma.importBatch.create({
      data: {
        source: file.name,
        totalRows: rows.length,
        dryRun: false,
      },
    });

    let okCount = 0;
    let failedCount = 0;
    let createdCount = 0;
    let updatedCount = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNumber = i + 2;

      const name = String(row["Tên doanh nghiệp"] || row["Tên Khách Hàng"] || row["Tên"] || "").trim();
      const taxCode = cleanTaxCode(row["Mã số thuế"] || row["MST"] || "");
      const address = row["Địa chỉ"] ? String(row["Địa chỉ"]).trim() : null;
      const businessField = row["Lĩnh vực kinh doanh"] || row["Lĩnh vực"] ? String(row["Lĩnh vực kinh doanh"] || row["Lĩnh vực"]).trim() : null;
      const charterCapital = parseBigInt(row["Vốn điều lệ"]);
      const establishedAt = parseDate(row["Ngày thành lập"]);
      const legalRepName = row["Người đại diện pháp luật"] || row["Đại diện pháp luật"] ? String(row["Người đại diện pháp luật"] || row["Đại diện pháp luật"]).trim() : null;
      const serviceStatus = parseServiceStatus(row["Trạng thái dịch vụ"] || row["Trạng thái"]);
      const contactName = row["Tên người liên hệ"] || row["Người liên hệ"] ? String(row["Tên người liên hệ"] || row["Người liên hệ"]).trim() : null;
      const contactPhone = row["SĐT liên hệ"] || row["SĐT"] ? String(row["SĐT liên hệ"] || row["SĐT"]).trim() : null;
      const contactEmail = row["Email liên hệ"] || row["Email"] ? String(row["Email liên hệ"] || row["Email"]).trim() : null;

      if (!name || !taxCode) {
        failedCount++;
        await prisma.importRow.create({
          data: {
            batchId: batch.id,
            rowNumber,
            status: ImportRowStatus.ERROR,
            message: `Thiếu cột Tên doanh nghiệp hoặc Mã số thuế ở dòng ${rowNumber}`,
            rawData: JSON.stringify(row),
          },
        });
        continue;
      }

      try {
        const created = await prisma.$transaction(async (tx) => {
          const existing = await tx.customer.findFirst({
            where: { taxCode, deletedAt: null },
          });

          let customer;
          if (existing) {
            customer = await tx.customer.update({
              where: { id: existing.id },
              data: {
                name,
                address,
                businessField,
                charterCapital,
                establishedAt,
                legalRepName,
                serviceStatus,
                needsReview: true,
                reviewNote: `Cập nhật tự động từ tệp Excel ngày ${new Date().toLocaleDateString("vi-VN")}`,
              },
            });
          } else {
            const fileCode = await nextFileCode(tx);
            customer = await tx.customer.create({
              data: {
                name,
                taxCode,
                fileCode,
                address,
                businessField,
                charterCapital,
                establishedAt,
                legalRepName,
                serviceStatus,
                needsReview: true,
                reviewNote: "Import mới từ Excel, cần rà soát thông tin",
                serviceYear: new Date().getFullYear(),
              },
            });

            if (contactName || contactPhone || contactEmail) {
              await tx.contact.create({
                data: {
                  customerId: customer.id,
                  name: contactName,
                  phone: contactPhone,
                  email: contactEmail,
                  isPrimary: true,
                },
              });
            }
          }

          await tx.importRow.create({
            data: {
              batchId: batch.id,
              rowNumber,
              status: ImportRowStatus.OK,
              message: customer.reviewNote || "Nhập thành công",
              rawData: JSON.stringify(row),
            },
          });
          return !existing;
        });
        okCount++;
        if (created) createdCount++;
        else updatedCount++;
      } catch (err) {
        failedCount++;
        await prisma.importRow.create({
          data: {
            batchId: batch.id,
            rowNumber,
            status: ImportRowStatus.ERROR,
            message: `Lỗi ghi DB: ${(err as Error).message}`,
            rawData: JSON.stringify(row),
          },
        });
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.importBatch.update({ where: { id: batch.id }, data: { okCount, errorCount: failedCount } });
      await audit({
        action: "crm.customer.import", userId: actor.userId, entityType: "ImportBatch", entityId: batch.id,
        detail: { meta: { totalRows: batch.totalRows, okCount, createdCount, updatedCount, failedCount } },
      }, tx);
    });

    await revalidateSalesRecords("/customers", "/contracts");
    return { ok: true, batchId: batch.id, okCount, failedCount };
  } catch (err) {
    return { ok: false, error: `Lỗi đọc file: ${(err as Error).message}` };
  }
}
