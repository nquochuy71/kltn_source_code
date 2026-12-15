// Phân loại "công việc chính" (có bước/việc con)
export const MONTHLY_JOB = "MONTHLY_JOB";
export const ADHOC_JOB = "ADHOC_JOB";
export const ADHOC_GROUP = "ADHOC_GROUP";
export const CATEGORY_JOB = "CATEGORY_JOB";
export const ADHOC_STEP = "ADHOC_STEP";

export function completesByQcSubmission(type: string | null | undefined, requiresReview?: boolean): boolean {
  return type === ADHOC_STEP && requiresReview === true;
}

export function isParentJob(
  type: string | null | undefined,
  parentTaskId?: string | null,
  hasChildren?: boolean
): boolean {
  if (hasChildren === true) return true;
  if (parentTaskId === null && type !== undefined && type !== null) return true;
  return type === MONTHLY_JOB || type === ADHOC_JOB || type === CATEGORY_JOB;
}

export function usesAutomaticTaskStatus(
  type: string | null | undefined,
  parentTaskId: string | null | undefined,
  hasChildren: boolean,
): boolean {
  return hasChildren || (type !== ADHOC_JOB && isParentJob(type, parentTaskId));
}
