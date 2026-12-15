import { z } from "zod";

export function parseListSearchParams<Shape extends z.ZodRawShape>(
  params: Record<string, string | string[] | undefined>,
  schema: z.ZodObject<Shape>,
) {
  const filters = Object.entries(schema.shape).flatMap(([key, field]) => {
    const value = params[key];
    return typeof value === "string" && value && z.safeParse(field, value).success ? [[key, value]] : [];
  });
  return schema.parse(Object.fromEntries(filters));
}
