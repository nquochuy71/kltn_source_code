"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import type { ActionState } from "@/lib/action";

type RunOpts = {
  success?: string;
  undo?: () => Promise<ActionState> | void;
  error?: string;
  onError?: () => void;
  onSuccess?: () => void;
  action?: { label: string; onClick: () => void };
};

export function useToastAction() {
  const [pending, startTransition] = useTransition();

  function run(fn: () => Promise<ActionState>, opts: RunOpts = {}) {
    startTransition(async () => {
      let res: ActionState;
      try {
        res = await fn();
      } catch {
        opts.onError?.();
        toast.error(opts.error ?? "Đã có lỗi xảy ra, vui lòng thử lại.");
        return;
      }
      if (res.ok) {
        opts.onSuccess?.();
        const action = opts.action
          ? opts.action
          : opts.undo
            ? {
                label: "Hoàn tác",
                onClick: () => {
                  Promise.resolve(opts.undo!())
                    .then((r) => {
                      if (r && !r.ok) toast.error(r.error);
                      else toast.success("Đã hoàn tác");
                    })
                    .catch(() => toast.error("Hoàn tác thất bại"));
                },
              }
            : undefined;
        toast.success(opts.success ?? "Đã lưu", { action });
      } else {
        opts.onError?.();
        toast.error(res.error);
      }
    });
  }

  return { run, pending };
}
