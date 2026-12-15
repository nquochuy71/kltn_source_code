import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findUser: vi.fn(), transaction: vi.fn(), admin: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_noStore: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: "admin" } }) }));
vi.mock("@/lib/db", () => ({ prisma: { user: { findUnique: mocks.findUser, findFirst: mocks.admin }, $transaction: mocks.transaction } }));
import { changePersonalPassword } from "../profile-service";
import { resetUserPasswordAction } from "@/modules/admin/user-actions";

type Session = { id: string; userId: string; revokedAt: Date | null; expiresAt: Date };
const oldPassword = "OriginalPassword123", nextPassword = "ChangedPassword456";
let state: { passwordHash: string; sessions: Session[]; audits: unknown[] };
let failAudit: boolean;

beforeEach(async () => {
  vi.resetAllMocks();
  failAudit = false;
  mocks.admin.mockResolvedValue({ id: "admin", role: "CEO" });
  state = { passwordHash: await bcrypt.hash(oldPassword, 4), sessions: ["current", "other"].map(id => ({ id, userId: "owner", revokedAt: null, expiresAt: new Date("2099-01-01") })), audits: [] };
  state.sessions.push({ id: "unrelated", userId: "someone-else", revokedAt: null, expiresAt: new Date("2099-01-01") });
  mocks.findUser.mockImplementation(async () => ({ id: "owner", passwordHash: state.passwordHash }));
  mocks.transaction.mockImplementation(async callback => {
    const draft = structuredClone(state);
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      user: {
        findUnique: async () => ({ passwordHash: draft.passwordHash }),
        update: async ({ data }: { data: { passwordHash: string } }) => { draft.passwordHash = data.passwordHash; },
      },
      mobileSession: {
        findFirst: async ({ where }: { where: { id: string; userId: string } }) => draft.sessions.find(session => session.id === where.id && session.userId === where.userId && !session.revokedAt && session.expiresAt > new Date()) ?? null,
        updateMany: async ({ where, data }: { where: { userId: string; id?: { not: string } }; data: { revokedAt: Date } }) => {
          let count = 0;
          for (const session of draft.sessions) if (session.userId === where.userId && !session.revokedAt && session.id !== where.id?.not) { session.revokedAt = data.revokedAt; count++; }
          return { count };
        },
      },
      auditLog: { create: async (data: unknown) => { if (failAudit) throw new Error("audit unavailable"); draft.audits.push(data); } },
    };
    const result = await callback(tx);
    state = draft;
    return result;
  });
});

const input = () => ({ currentPassword: oldPassword, newPassword: nextPassword, confirmPassword: nextPassword });
describe("password change and mobile sessions are atomic", () => {
  it("preserves the authenticated mobile session and revokes other devices only for this user", async () => {
    await changePersonalPassword("owner", input(), "current");
    expect(state.sessions.find(session => session.id === "current")?.revokedAt).toBeNull();
    expect(state.sessions.find(session => session.id === "other")?.revokedAt).toBeInstanceOf(Date);
    expect(state.sessions.find(session => session.id === "unrelated")?.revokedAt).toBeNull();
    expect(await bcrypt.compare(nextPassword, state.passwordHash)).toBe(true);
    expect(state.audits).toHaveLength(1);
  });

  it("revokes all mobile sessions when the password is changed through the web service", async () => {
    await changePersonalPassword("owner", input());
    expect(state.sessions.filter(session => session.userId === "owner").every(session => session.revokedAt)).toBe(true);
    expect(state.sessions.find(session => session.id === "unrelated")?.revokedAt).toBeNull();
  });

  it.each(["revoked", "expired", "wrong-owner"])("does not preserve a %s session", async kind => {
    const current = state.sessions[0];
    if (kind === "revoked") current.revokedAt = new Date();
    if (kind === "expired") current.expiresAt = new Date(0);
    if (kind === "wrong-owner") current.userId = "someone-else";
    const before = structuredClone(state);
    await expect(changePersonalPassword("owner", input(), "current")).rejects.toThrow(/Phiên đăng nhập/);
    expect(state).toEqual(before);
  });

  it("rejects the wrong password without revoking any sessions", async () => {
    const before = structuredClone(state);
    await expect(changePersonalPassword("owner", { ...input(), currentPassword: "wrong" }, "current")).rejects.toThrow(/hiện tại/);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(state).toEqual(before);
  });

  it("does not overwrite a password changed concurrently after the initial comparison", async () => {
    const staleHash = state.passwordHash;
    state.passwordHash = await bcrypt.hash("AnotherPassword789", 4);
    mocks.findUser.mockResolvedValue({ id: "owner", passwordHash: staleHash });
    const before = structuredClone(state);
    await expect(changePersonalPassword("owner", input(), "current")).rejects.toThrow(/Mật khẩu đã thay đổi/);
    expect(state).toEqual(before);
  });

  it("rolls back both password and revocation when auditing fails", async () => {
    const before = structuredClone(state);
    failAudit = true;
    await expect(changePersonalPassword("owner", input(), "current")).rejects.toThrow("audit unavailable");
    expect(state).toEqual(before);
  });

  it("revokes all of the target employee's mobile sessions after an admin reset", async () => {
    expect(await resetUserPasswordAction("owner", nextPassword)).toEqual({ success: true });
    expect(state.sessions.filter(session => session.userId === "owner").every(session => session.revokedAt)).toBe(true);
    expect(state.sessions.find(session => session.id === "unrelated")?.revokedAt).toBeNull();
    expect(await bcrypt.compare(nextPassword, state.passwordHash)).toBe(true);
    expect(state.audits).toHaveLength(1);
  });

  it("does not revoke sessions for an invalid admin password reset", async () => {
    expect((await resetUserPasswordAction("owner", "short")).success).toBe(false);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(state.sessions.every(session => !session.revokedAt)).toBe(true);
  });

  it("rolls back the admin reset if its audit cannot be written", async () => {
    const before = structuredClone(state);
    failAudit = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await resetUserPasswordAction("owner", nextPassword)).success).toBe(false);
      expect(state).toEqual(before);
    } finally { log.mockRestore(); }
  });
});
