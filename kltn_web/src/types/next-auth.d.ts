import type { Role } from "@prisma/client";
import type { DefaultSession } from "next-auth";

// Mở rộng kiểu Session/JWT để mang thêm id + role (RBAC).
declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: Role;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    role?: Role;
  }
}
