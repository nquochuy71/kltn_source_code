import { createHash } from "node:crypto";
import { z } from "zod";
import { invoiceDataSnapshotSchema } from "./invoice-data";
import { addInvoiceVat } from "./invoice-price";
import { isIsoDate } from "@/modules/timekeeping/work-calendar";

export function buildMisaPayload(raw: unknown, refId: string, series: string, invoiceDate: string) {
  z.uuid().parse(refId);
  const snapshot = invoiceDataSnapshotSchema.parse(raw);
  const amount = addInvoiceVat(BigInt(snapshot.net), snapshot.vatPercent);
  if (amount.gross <= 0n || amount.gross.toString() !== snapshot.gross || amount.vat.toString() !== snapshot.vat || amount.gross > 900_000_000_000_000n) throw new Error("Số tiền/thuế trong dữ liệu hóa đơn không khớp; không gửi MISA.");
  const taxDate = z.string().refine(isIsoDate, "Ngày lập hóa đơn không hợp lệ.").parse(invoiceDate);
  if (series.slice(2, 4) !== taxDate.slice(2, 4)) throw new Error("Năm của ký hiệu MISA không khớp ngày hóa đơn.");
  const net = Number(snapshot.net), vat = Number(snapshot.vat), gross = Number(snapshot.gross);
  const rate = `${snapshot.vatPercent}%`;
  return {
    RefID: refId, InvSeries: series, InvTemplateNo: "1", InvDate: taxDate,
    CurrencyCode: "VND", ExchangeRate: 1, PaymentMethodName: snapshot.paymentMethod,
    IsInvoiceSummary: false, IsSendEmail: false,
    // Seller identity comes from the authenticated MISA account, never a fabricated local seller.
    BuyerLegalName: snapshot.buyer.name, BuyerTaxCode: snapshot.buyer.taxCode, BuyerAddress: snapshot.buyer.address,
    TotalSaleAmountOC: net, TotalSaleAmount: net, TotalDiscountAmountOC: 0, TotalDiscountAmount: 0,
    TotalAmountWithoutVATOC: net, TotalAmountWithoutVAT: net, TotalVATAmountOC: vat, TotalVATAmount: vat,
    TotalAmountOC: gross, TotalAmount: gross, TotalAmountInWords: snapshot.amountInWords,
    OriginalInvoiceDetail: [{
      ItemType: 1, SortOrder: 1, LineNumber: 1, ItemCode: "DVKT", ItemName: snapshot.description, UnitName: "Gói", Quantity: 1,
      UnitPrice: net, AmountOC: net, Amount: net, DiscountRate: 0, DiscountAmountOC: 0, DiscountAmount: 0,
      AmountWithoutVATOC: net, AmountWithoutVAT: net, VATRateName: rate, VATAmountOC: vat, VATAmount: vat,
    }],
    TaxRateInfo: [{ VATRateName: rate, AmountWithoutVATOC: net, VATAmountOC: vat }],
    OptionUserDefined: { MainCurrency: "VND", AmountOCDecimalDigits: "0", AmountDecimalDigits: "0", UnitPriceOCDecimalDigits: "0", UnitPriceDecimalDigits: "0", QuantityDecimalDigits: "0", CoefficientDecimalDigits: "0", ExchangRateDecimalDigits: "0" },
  };
}
export function misaPayloadHash(payload: unknown) { return createHash("sha256").update(JSON.stringify(payload)).digest("hex"); }
