import { z } from "zod";
import { ValidationError } from "@/lib/errors";

export function formToObject(fd: FormData): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) {
    if (k in obj) {
      const cur = obj[k];
      obj[k] = Array.isArray(cur) ? [...cur, v] : [cur, v];
    } else {
      obj[k] = v;
    }
  }
  return obj;
}

export function parseForm<S extends z.ZodTypeAny>(
  fd: FormData,
  schema: S,
): z.infer<S> {
  const result = schema.safeParse(formToObject(fd));
  if (!result.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "_";
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    throw new ValidationError("Dữ liệu không hợp lệ", fieldErrors);
  }
  return result.data;
}
