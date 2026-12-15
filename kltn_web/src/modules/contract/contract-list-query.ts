import { z } from "zod";
import { CONTRACT_STATUS_LABEL } from "./constants";

export const contractListQuery = z.object({
  q: z.string().max(300).optional(),
  status: z.string().refine((status) => Object.hasOwn(CONTRACT_STATUS_LABEL, status)).optional(),
  type: z.enum(["DINH_KY", "VU_VIEC"]).optional(),
  page: z.string().max(16).optional(),
  size: z.string().max(16).optional(),
});

export type ContractListQuery = z.infer<typeof contractListQuery>;
