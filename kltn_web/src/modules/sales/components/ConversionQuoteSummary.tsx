import type { ConversionQuote } from "../lib/conversion-quote";
import { formatBillingCycleOption } from "../lib/billing-cycle-helper";

const currency = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

export function ConversionQuoteSummary({ quote }: { quote: ConversionQuote }) {
  if (!quote.items.length) {
    return <p className="rounded-lg border border-dashed border-zinc-200 p-4 text-sm text-zinc-500">
      {quote.issue}
    </p>;
  }

  return <div className="space-y-3">
    <div className="overflow-x-auto rounded-lg border border-zinc-200">
      <table className="w-full text-sm">
        <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Dịch vụ</th>
            <th className="px-3 py-2 text-left font-medium">Chu kỳ thu phí</th>
            <th className="px-3 py-2 text-right font-medium">SL</th>
            <th className="px-3 py-2 text-right font-medium">Đơn giá</th>
            <th className="px-3 py-2 text-right font-medium">Thành tiền</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {quote.items.map((item) => <tr key={item.id}>
            <td className="min-w-40 px-3 py-3 text-zinc-900">{item.name}</td>
            <td className="px-3 py-3 text-zinc-700">{formatBillingCycleOption(item.billingCycle)}</td>
            <td className="px-3 py-3 text-right tabular-nums">{item.quantity}</td>
            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{currency.format(item.unitPrice)}</td>
            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{currency.format(item.amount)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <dl className="ml-auto grid max-w-sm grid-cols-2 gap-x-5 gap-y-1.5 text-sm">
      <dt className="text-zinc-500">Tiền trước thuế</dt>
      <dd className="text-right tabular-nums">{currency.format(quote.subtotal)}</dd>
      <dt className="text-zinc-500">Chiết khấu ({quote.discountPercent}%)</dt>
      <dd className="text-right tabular-nums">-{currency.format(quote.discountAmount)}</dd>
      <dt className="text-zinc-500">VAT ({quote.vatPercent}%)</dt>
      <dd className="text-right tabular-nums">{currency.format(quote.vatAmount)}</dd>
      <dt className="border-t border-zinc-200 pt-2 font-semibold">Tổng thanh toán</dt>
      <dd className="border-t border-zinc-200 pt-2 text-right font-semibold tabular-nums">{currency.format(quote.grandTotal)}</dd>
    </dl>
    {quote.paymentTerms && <p className="text-sm text-zinc-600">Điều khoản thanh toán: {quote.paymentTerms}</p>}
    {quote.issue && <p role="alert" className="text-sm text-red-600">{quote.issue}</p>}
  </div>;
}
