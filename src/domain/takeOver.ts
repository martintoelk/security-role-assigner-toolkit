import { onePerRole, type SecurityRole, type TargetType } from "./types";

/** Roles of a team or user that the Role Inspector sends, to give them to others. */
export interface TakeOver {
    type: TargetType;
    id: string;
    roleIds: string[];
    /** The environment the ids are from. */
    url: string;
}

const GUID = /^\{?[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\}?$/i;
const readId = (value: unknown) => (typeof value === "string" && GUID.test(value) ? value.replace(/[{}]/g, "").toLowerCase() : undefined);

/** Reads what another tool passed. Anything unexpected is ignored, because any tool can send something. */
export function parseTakeOver(data: unknown): TakeOver | undefined {
    const { entity, id, roleIds, url } = (data ?? {}) as Record<string, unknown>;
    const recordId = readId(id);
    if ((entity !== "team" && entity !== "systemuser") || !recordId || !Array.isArray(roleIds) || typeof url !== "string") return undefined;
    const ids = [...new Set(roleIds.map(readId).filter((roleId) => roleId !== undefined))];
    return ids.length ? { type: entity === "team" ? "team" : "user", id: recordId, roleIds: ids, url } : undefined;
}

/** The rows to check for these roles. With classic business units a role is one row for all its copies. */
export function rowsFor(roleIds: string[], roles: SecurityRole[], isClassic: boolean): { rows: SecurityRole[]; missing: number } {
    const byId = new Map(roles.map((role) => [role.id, role]));
    const found = roleIds.flatMap((roleId) => byId.get(roleId) ?? []);
    const roots = new Set(found.map((role) => role.rootRoleId));
    return { rows: isClassic ? onePerRole(roles).filter((role) => roots.has(role.rootRoleId)) : found, missing: roleIds.length - found.length };
}
