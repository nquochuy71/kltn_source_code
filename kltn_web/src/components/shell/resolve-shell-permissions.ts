import { getRolePermissions } from "@/lib/rbac";

type ResolveShellPermissionsInput = {
  effectivePermissions?: string[];
  roles: string[];
  rolePermissionsMap?: Record<string, string[]>;
};

export function resolveShellPermissions({
  effectivePermissions,
  roles,
  rolePermissionsMap,
}: ResolveShellPermissionsInput): string[] {
  // An explicitly empty list is authoritative: the account has no effective
  // permission. Only legacy callers that omit the field use the role fallback.
  if (effectivePermissions !== undefined) {
    return effectivePermissions;
  }

  return Array.from(
    new Set(roles.flatMap((role) => getRolePermissions(role, rolePermissionsMap)))
  );
}
