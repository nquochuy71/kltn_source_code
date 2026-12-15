import { SignJWT, jwtVerify } from "jose";
import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

const ISSUER = "kltn-mobile";
const AUDIENCE = "kltn-mobile-api";
const REFRESH_LIFETIME_SECONDS = 30 * 24 * 60 * 60;

function jwtSecret() {
  const secret = process.env.MOBILE_JWT_SECRET || process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET || process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("Mobile JWT yêu cầu secret từ môi trường có ít nhất 32 ký tự");
  }
  return new TextEncoder().encode(secret);
}

const PayloadSchema = z.object({
  uid: z.string().min(1),
  sid: z.string().min(1),
  email: z.string().email(),
  role: z.enum(["CEO", "MANAGER", "ACCOUNTANT", "SALES", "HR", "FINANCE"]),
  type: z.enum(["access", "refresh"]),
  exp: z.number(),
  iat: z.number(),
  jti: z.string().min(1),
});

export type MobileJwtPayload = z.infer<typeof PayloadSchema>;
type MobileUser = { id: string; email: string; role: Role };

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

async function signTokens(user: MobileUser, sessionId: string, expiresAt: number, existingRefreshToken?: string) {
  const secret = jwtSecret();
  const claims = { uid: user.id, sid: sessionId, email: user.email, role: user.role };
  const accessToken = await new SignJWT({
    ...claims,
    type: "access",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(Math.min(Math.floor(Date.now() / 1000) + 7200, expiresAt))
    .sign(secret);

  const refreshToken = existingRefreshToken || await new SignJWT({
    ...claims,
    type: "refresh",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(secret);

  return { accessToken, refreshToken };
}

export class StaleMobileCredentialsError extends Error {
  constructor() { super("Thông tin đăng nhập đã thay đổi. Vui lòng đăng nhập lại."); }
}

export async function signMobileTokens(user: MobileUser, verifiedPasswordHash?: string) {
  return prisma.$transaction(async tx => {
    // Serialize session creation with password changes. A login verified using
    // the old password must not create a fresh session after revocation.
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
    const current = await tx.user.findUnique({ where: { id: user.id }, select: { id: true, email: true, role: true, passwordHash: true, active: true, deletedAt: true } });
    if (!current?.active || current.deletedAt || (verifiedPasswordHash !== undefined && current.passwordHash !== verifiedPasswordHash)) throw new StaleMobileCredentialsError();
    const sessionId = randomUUID();
    const expiresAt = Math.floor(Date.now() / 1000) + REFRESH_LIFETIME_SECONDS;
    const tokens = await signTokens(current, sessionId, expiresAt);
    await tx.mobileSession.create({
      data: { id: sessionId, userId: user.id, refreshTokenHash: hashToken(tokens.refreshToken), expiresAt: new Date(expiresAt * 1000) },
    });
    return tokens;
  });
}

export async function refreshMobileSession(token: string) {
  const payload = await verifyMobileToken(token);
  if (!payload || payload.type !== "refresh") return { error: "INVALID_REFRESH_TOKEN" } as const;
  const session = await prisma.mobileSession.findFirst({
    where: { id: payload.sid, userId: payload.uid, refreshTokenHash: hashToken(token), revokedAt: null, expiresAt: { gt: new Date() } },
    include: { user: true },
  });
  if (!session) return { error: "INVALID_REFRESH_TOKEN" } as const;
  if (!session.user.active || session.user.deletedAt) return { error: "ACCOUNT_DISABLED" } as const;
  // A session has a fixed lifetime. Its refresh credential remains stable so a lost
  // response or concurrent client does not destroy the session; logout revokes it.
  return { tokens: await signTokens(session.user, session.id, Math.floor(session.expiresAt.getTime() / 1000), token) } as const;
}

export async function revokeMobileSession(token: string, onRevoked?: (userId: string) => Promise<void>) {
  const payload = await verifyMobileToken(token);
  if (!payload || payload.type !== "refresh") return false;
  const revoked = await prisma.mobileSession.updateMany({
    where: { id: payload.sid, userId: payload.uid, refreshTokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (revoked.count && onRevoked) await onRevoked(payload.uid);
  return true;
}

export async function verifyMobileToken(
  token: string
): Promise<MobileJwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, jwtSecret(), { algorithms: ["HS256"], issuer: ISSUER, audience: AUDIENCE });
    const parsed = PayloadSchema.safeParse(payload);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function getMobileAuthSession(req: Request) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }

  const token = authHeader.substring(7).trim();
  const payload = await verifyMobileToken(token);
  if (!payload || payload.type !== "access") {
    return null;
  }

  const session = await prisma.mobileSession.findFirst({
    where: { id: payload.sid, userId: payload.uid, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: payload.uid },
    include: {
      department: { select: { id: true, name: true, code: true } },
      position: { select: { id: true, name: true } },
      employeeProfile: { select: { code: true, position: true, phone: true } },
    },
  });

  if (!user || !user.active || user.deletedAt) {
    return null;
  }

  return { user, sessionId: session.id };
}

export async function getMobileAuthUser(req: Request) {
  return (await getMobileAuthSession(req))?.user ?? null;
}

export function mobileSuccess<T>(
  data: T,
  message: string = "Thao tác thành công",
  status: number = 200
) {
  return NextResponse.json(
    {
      success: true,
      data,
      message,
    },
    {
      status,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      },
    }
  );
}

export function mobileError(
  code: string,
  message: string,
  status: number = 400
) {
  return NextResponse.json(
    {
      success: false,
      error: {
        code,
        message,
      },
    },
    {
      status,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      },
    }
  );
}

export function mobileOptions() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  });
}
