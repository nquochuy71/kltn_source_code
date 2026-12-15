import { auditAuth } from "@/lib/audit";
import NextAuth from "next-auth";
import { headers } from "next/headers";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/db";

// ============================================================
// Auth.js (NextAuth v5) — đăng nhập nội bộ bằng email + mật khẩu.
// Session JWT lưu kèm role để phân quyền RBAC ở middleware/server.
// ============================================================

async function webAuditHeaders() {
  if (!process.env.AUDIT_TRUSTED_IP_HEADER) return undefined;
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  // Tin tưởng Host header — cần thiết khi chạy sau reverse proxy.
  trustHost: true,
  // Session hết hạn sau 7 ngày, tự gia hạn tối đa mỗi ngày khi còn hoạt động.
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Mật khẩu", type: "password" },
      },
      async authorize(creds, request) {
        const fail = async (reason: string) => {
          await auditAuth("web", "failed", { reason, headers: request.headers });
          return null;
        };
        const { email, password } = creds;
        if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
          return fail("INVALID_INPUT");
        }

        const user = await prisma.user.findUnique({
          where: { email: email.toLowerCase() },
        });
        if (!user || !user.passwordHash) return fail("INVALID_CREDENTIALS");
        if (!user.active || user.deletedAt) return fail("ACCOUNT_DISABLED");
        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) return fail("INVALID_CREDENTIALS");

        return {
          id: user.id,
          email: user.email ?? undefined,
          name: user.name,
          role: user.role,
        };
      },
    }),
  ],
  events: {
    async signIn({ user }) {
      if (user.id) await auditAuth("web", "success", { userId: user.id, headers: await webAuditHeaders() });
    },
    async signOut(event) {
      if ("token" in event && typeof event.token?.uid === "string") {
        await auditAuth("web", "logout", { userId: event.token.uid, headers: await webAuditHeaders() });
      }
    },
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.uid = (user as { id: string }).id;
        token.role = (user as { role: Role }).role;
      }
      return token;
    },
    async session({ session, token }) {
      if (!session.user || !token.uid) {
        return session;
      }

      const uid = token.uid as string;
      const email = (token.email as string | undefined) ?? session.user.email;

      try {
        let dbUser = await prisma.user.findUnique({
          where: { id: uid },
          select: { id: true, role: true, active: true, deletedAt: true },
        });

        // Nếu id không khớp (xảy ra khi vừa reset/seed lại DB), thử tìm theo email
        if ((!dbUser || !dbUser.active || dbUser.deletedAt) && email) {
          dbUser = await prisma.user.findUnique({
            where: { email: email.toLowerCase() },
            select: { id: true, role: true, active: true, deletedAt: true },
          });
        }

        if (dbUser && dbUser.active && !dbUser.deletedAt) {
          session.user.id = dbUser.id;
          session.user.role = dbUser.role as Role;
          token.uid = dbUser.id;
          token.role = dbUser.role as Role;
          return session;
        }

        // User không còn tồn tại trong DB -> vô hiệu hóa session
        return {
          ...session,
          user: undefined as unknown as typeof session.user,
        };
      } catch {
        session.user.id = uid;
        session.user.role = token.role as Role;
        return session;
      }
    },
  },
});
