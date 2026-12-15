// Keep leave ledger precision independent of the way an entitlement is granted.
export const roundLeave = (value: number) => Math.round(value * 100000) / 100000;
