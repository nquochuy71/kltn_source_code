import { receiveSePayTestWebhook } from "@/modules/finance/bank-transfer-http";
import { handleSePayTransfer, BankTransferConflictError } from "@/modules/finance/bank-transfer-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return receiveSePayTestWebhook(request, {
    handleTransfer: handleSePayTransfer,
    isConflict: (error) => error instanceof BankTransferConflictError,
  });
}
