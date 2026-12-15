import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

// Route công khai (không cần đăng nhập): đăng nhập + đặt/quên mật khẩu + API Mobile (sử dụng Bearer JWT riêng).
const PUBLIC_PREFIXES = ["/login", "/forgot-password", "/set-password", "/api/mobile"];

// Bảo vệ mọi route trừ các route công khai, API hạ tầng và asset tĩnh.
export const proxy = auth((req) => {
  const { nextUrl } = req;
  const isLoggedIn = !!req.auth?.user;
  const path = nextUrl.pathname;
  const isPublic = PUBLIC_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  // Only this provider endpoint bypasses the user session. It authenticates the
  // SePay TEST API key itself before reading a body or changing financial data.
  const isSePayTestWebhook = path === "/api/webhooks/sepay/test";
  // Bearer-link pages and read-only status API authenticate the signed token themselves.
  // Do not bypass authentication for the rest of /pay or /api/public.
  const isInvoicePaymentLink = path.length <= 1200 && /^\/(?:pay\/invoices|api\/public\/invoice-payments)\/[A-Za-z0-9_-]+~[A-Za-z0-9_-]{43}$/.test(path);

  // Bỏ qua toàn bộ route mobile API (tự xác thực qua Bearer Token)
  if (path.startsWith("/api/mobile")) {
    return NextResponse.next();
  }

  // Xử lý route /login.
  if (path.startsWith("/login")) {
    // Khi phiên lỗi hoặc cần xóa cookie, dọn sạch cookie để tránh vòng lặp redirect.
    if (nextUrl.searchParams.has("error") || nextUrl.searchParams.has("clear")) {
      const response = NextResponse.next();
      response.cookies.delete("authjs.session-token");
      response.cookies.delete("__Secure-authjs.session-token");
      response.cookies.delete("next-auth.session-token");
      response.cookies.delete("__Secure-next-auth.session-token");
      return response;
    }

    if (isLoggedIn) {
      return NextResponse.redirect(new URL("/", nextUrl));
    }
    return NextResponse.next();
  }

  if (!isLoggedIn && !isPublic && !isSePayTestWebhook && !isInvoicePaymentLink) {
    return NextResponse.redirect(new URL("/login", nextUrl));
  }

  // Đính kèm pathname để Server Layout kiểm tra quyền truy cập route.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-pathname", path);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  if (isInvoicePaymentLink) {
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  }
  return response;
});

export const config = {
  // Cron nội bộ và Mobile API tự xác thực riêng; không được chuyển hướng sang trang đăng nhập web.
  matcher: ["/((?!api/auth|api/mobile|api/cron|api/internal/cron|api/health|_next|offline|.*\\..*).*)"],
};
