import "server-only";
import { prisma } from "@/lib/db";
import { DEFAULT_FIN_POLICY, scoreTier, type Tier } from "@/lib/finance-policy-util";

export type CustomerTier = {
  tier: Tier;
  score: number;
  breakdown: { fee: number; service: number; tenure: number };
  inputs: { feePerYear: number; serviceCount: number; tenureYears: number };
};

const yearsBetween = (from: Date, to: Date) => Math.max(0, Math.floor((to.getTime() - from.getTime()) / (365.25 * 86_400_000)));

export async function getCustomerTier(customerId: string, asOf: Date = new Date()): Promise<CustomerTier> {
  const [cust, contracts] = await Promise.all([
    prisma.customer.findUnique({ where: { id: customerId }, select: { serviceStartAt: true, serviceYear: true, createdAt: true } }),
    prisma.contract.findMany({
      where: { customerId, status: "ACTIVE", deletedAt: null },
      select: { grossFee: true },
    }),
  ]);

  const feePerYear = contracts.reduce((s, c) => s + Number(c.grossFee || 0n), 0);
  const serviceCount = contracts.length;

  let tenureYears = 0;
  if (cust?.serviceStartAt) tenureYears = yearsBetween(cust.serviceStartAt, asOf);
  else if (cust?.serviceYear) tenureYears = Math.max(0, asOf.getFullYear() - cust.serviceYear);
  else if (cust?.createdAt) tenureYears = yearsBetween(cust.createdAt, asOf);

  const r = scoreTier(DEFAULT_FIN_POLICY, { feePerYear, serviceCount, tenureYears });
  return { ...r, inputs: { feePerYear, serviceCount, tenureYears } };
}
