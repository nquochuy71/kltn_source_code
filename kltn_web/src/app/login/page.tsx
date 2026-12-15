import { signIn } from "@/lib/auth";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { PasswordHelpButton } from "./PasswordHelpButton";
import { Building2, ArrowRight } from "lucide-react";

interface PageProps {
  searchParams: Promise<{ error?: string; reset?: string }>;
}

export default async function LoginPage({ searchParams }: PageProps) {
  const { error, reset } = await searchParams;

  async function loginAction(formData: FormData) {
    "use server";
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;

    if (!email || !password) {
      redirect("/login?error=missing");
    }

    try {
      await signIn("credentials", {
        email,
        password,
        redirectTo: "/",
      });
    } catch (err) {
      if (err instanceof AuthError) {
        redirect("/login?error=credentials");
      }
      // Re-throw redirect errors so Next.js can handle them
      throw err;
    }
  }

  return (
    <div className="grid min-h-dvh bg-brand-50 lg:grid-cols-2">
      {/* Brand Panel - Visible on Large Screens */}
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-brand-200 bg-brand-50 p-12 xl:p-16 text-white lg:flex">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,var(--color-brand-500),transparent_50%)] opacity-10" />
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-500  ">
            <Building2 aria-hidden="true" className="h-5 w-5 text-white" />
          </div>
          <span className="text-lg font-semibold tracking-tight text-brand-700">
            DHP ERP/CRM
          </span>
        </div>

        <div className="relative z-10 space-y-6">
          <div className="h-1 w-12 rounded bg-brand-500" />
          <h2 className="text-3xl font-bold leading-tight tracking-tight text-brand-700 max-w-md">
            Một nơi làm việc.
            Mọi việc trong tầm tay.
          </h2>
          <p className="text-zinc-500 text-sm max-w-sm leading-relaxed">
            Kết nối khách hàng, hợp đồng, công việc và tài chính trong một không gian thống nhất. Bắt đầu ngày làm việc rõ ràng, tập trung hơn.
          </p>
        </div>

        <div className="relative z-10 text-xs text-zinc-500">
          DHP · Hệ thống quản trị doanh nghiệp
        </div>
      </div>

      {/* Login Card Panel */}
      <div className="flex items-center justify-center bg-white p-5 sm:p-12">
        <div className="w-full max-w-md space-y-8 rounded-xl border border-brand-200/70 bg-white p-6 shadow-lg shadow-brand-950/5 sm:p-9">
          {/* Logo for mobile */}
          <div className="flex items-center gap-3 lg:hidden">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500">
              <Building2 aria-hidden="true" className="h-5 w-5 text-white" />
            </div>
            <span className="font-semibold text-brand-700">DHP ERP/CRM</span>
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Đăng nhập</h1>
            <p className="text-zinc-500 text-sm">
              Nhập email và mật khẩu của bạn để truy cập hệ thống.
            </p>
          </div>

          {error === "credentials" && (
            <div role="alert" className="rounded-lg border border-red-500/20 bg-red-50 p-3 text-sm text-red-700">
              Email hoặc mật khẩu không chính xác. Vui lòng thử lại.
            </div>
          )}
          {error === "session_invalid" && (
            <div role="alert" className="rounded-lg border border-amber-500/20 bg-amber-50 p-3 text-sm text-amber-700">
              Phiên đăng nhập đã hết hạn hoặc cơ sở dữ liệu vừa được làm mới. Vui lòng đăng nhập lại.
            </div>
          )}
          {error === "missing" && (
            <div role="alert" className="rounded-lg border border-yellow-500/20 bg-yellow-50 p-3 text-sm text-yellow-800">
              Vui lòng nhập đầy đủ thông tin Email và Mật khẩu.
            </div>
          )}
          {reset && (
            <div role="status" className="rounded-lg border border-emerald-500/20 bg-emerald-50 p-3 text-sm text-emerald-700">
              Mật khẩu đã được cập nhật thành công. Mời đăng nhập.
            </div>
          )}

          <form action={loginAction} className="space-y-6">
            <div className="space-y-2">
              <label htmlFor="login-email" className="text-sm font-medium text-zinc-700 block">Email</label>
              <input
                id="login-email"
                autoComplete="username"
                name="email"
                type="email"
                required
                autoFocus
                className="w-full rounded-lg border border-zinc-200 bg-white px-3.5 py-3 text-sm text-zinc-900 placeholder-zinc-400 outline-none transition-all duration-200 hover:border-brand-300 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                placeholder="example@company.com"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="login-password" className="text-sm font-medium text-zinc-700 block">Mật khẩu</label>
                <PasswordHelpButton />
              </div>
              <input
                id="login-password"
                autoComplete="current-password"
                name="password"
                type="password"
                required
                className="w-full rounded-lg border border-zinc-200 bg-white px-3.5 py-3 text-sm text-zinc-900 placeholder-zinc-400 outline-none transition-all duration-200 hover:border-brand-300 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                placeholder="••••••••"
              />
            </div>

            <button
              type="submit"
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-500 px-4 py-3 text-sm font-semibold text-white   hover:bg-brand-600  focus:outline-none focus:ring-2 focus:ring-brand-500/50 active:bg-brand-700 transition-all duration-200 cursor-pointer"
            >
              Đăng nhập
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
