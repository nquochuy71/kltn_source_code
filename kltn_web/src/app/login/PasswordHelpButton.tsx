"use client";

import { toast } from "sonner";

export function PasswordHelpButton() {
  return (
    <button
      type="button"
      onClick={() => toast.info("Liên hệ admin để được hỗ trợ.")}
      className="text-xs text-brand-500 hover:text-brand-600 hover:underline"
    >
      Quên mật khẩu?
    </button>
  );
}
