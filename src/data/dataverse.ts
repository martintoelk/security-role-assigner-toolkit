import type { Operation } from "../domain/plan";
import type { BusinessUnitMode, HeldRoles, RoleData, SecurityRole, Target, TargetType } from "../domain/types";
import { flag, formatted, id, queryAll, text, type Row } from "./query";

/** Targets per request when reading held roles. Keeps the URL well below the limit. */
const TARGETS_PER_REQUEST = 50;
/** Requests running at the same time when reading held roles. */
const PARALLEL = 5;

const byName = (left: { name: string; businessUnitName: string }, right: { name: string; businessUnitName: string }) =>
    left.name.localeCompare(right.name) || left.businessUnitName.localeCompare(right.businessUnitName);

const listed = (row: Row, key: string, name: string) => ({
    id: id(row, key),
    name: text(row, name),
    businessUnitId: id(row, "_businessunitid_value"),
    businessUnitName: formatted(row, "_businessunitid_value"),
});

/** Reads the undocumented EnableOwnershipAcrossBusinessUnits setting. Without read access the mode is unknown, which must not block the tool. */
export async function loadBusinessUnitMode(): Promise<BusinessUnitMode> {
    try {
        const [organization] = await queryAll("organizations?$select=orgdborgsettings");
        if (!organization) return "unknown";
        return /<EnableOwnershipAcrossBusinessUnits[^>]*>\s*(true|1)\s*</i.test(text(organization, "orgdborgsettings")) ? "modernized" : "classic";
    } catch {
        return "unknown";
    }
}

export async function loadRoleData(onProgress?: (message: string) => void): Promise<RoleData> {
    const counts = { teams: 0, users: 0, roles: 0 };
    const progress = (name: keyof typeof counts) => (count: number) => {
        counts[name] = count;
        onProgress?.(`Loading... ${counts.teams.toLocaleString()} teams, ${counts.users.toLocaleString()} users, ${counts.roles.toLocaleString()} roles so far`);
    };
    const [teams, users, roles, businessUnitMode] = await Promise.all([
        // Type 1 is an access team, which can't hold security roles.
        queryAll("teams?$select=name,_businessunitid_value,teamtype,description&$filter=teamtype ne 1", progress("teams")),
        queryAll("systemusers?$select=fullname,_businessunitid_value,isdisabled", progress("users")),
        queryAll("roles?$select=name,_businessunitid_value,_parentrootroleid_value", progress("roles")),
        loadBusinessUnitMode(),
    ]);
    return {
        teams: teams
            .map((row): Target => ({
                ...listed(row, "teamid", "name"),
                type: "team",
                teamType: formatted(row, "teamtype"),
                isAgentTeam: text(row, "description").toLowerCase().includes("power virtual agents"),
                isDisabled: false,
            }))
            .sort(byName),
        users: users.map((row): Target => ({ ...listed(row, "systemuserid", "fullname"), type: "user", teamType: "", isAgentTeam: false, isDisabled: flag(row, "isdisabled") })).sort(byName),
        roles: roles.map((row): SecurityRole => ({ ...listed(row, "roleid", "name"), rootRoleId: id(row, "_parentrootroleid_value") || id(row, "roleid") })).sort(byName),
        businessUnitMode,
    };
}

/** Reads the roles each target holds directly, right before a change is planned. */
export async function loadHeldRoles(type: TargetType, targetIds: string[], onProgress?: (done: number) => void): Promise<HeldRoles> {
    const [set, column] = type === "team" ? ["teamrolescollection", "teamid"] : ["systemuserrolescollection", "systemuserid"];
    const held: HeldRoles = new Map(targetIds.map((targetId) => [targetId, new Set()]));
    const batches: string[][] = [];
    for (let start = 0; start < targetIds.length; start += TARGETS_PER_REQUEST) batches.push(targetIds.slice(start, start + TARGETS_PER_REQUEST));

    for (let start = 0; start < batches.length; start += PARALLEL) {
        const pages = await Promise.all(
            batches.slice(start, start + PARALLEL).map((batch) => queryAll(`${set}?$select=${column},roleid&$filter=${batch.map((targetId) => `${column} eq ${targetId}`).join(" or ")}`)),
        );
        for (const row of pages.flat()) held.get(id(row, column))?.add(id(row, "roleid"));
        onProgress?.(Math.min((start + PARALLEL) * TARGETS_PER_REQUEST, targetIds.length));
    }
    return held;
}

export interface ChangeResult {
    operation: Operation;
    /** "unchanged": the exact role was refused, and the target already held its own copy. */
    outcome: "applied" | "applied-with-fallback" | "unchanged" | "failed";
    /** The role that was really assigned or removed. */
    role: SecurityRole;
    message?: string;
}

export interface ChangeLog {
    results: ChangeResult[];
    /** Why the run ended early. Changes made until then stay. */
    stopped?: string;
}

interface ApplyOptions {
    held: HeldRoles;
    /** Throws when it is no longer safe to write, such as after a connection change. */
    checkBeforeWrite: () => Promise<void>;
    onProgress?: (completed: number) => void;
    signal?: AbortSignal;
}

const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** Applies planned changes one at a time, so each has its own result. One failure doesn't stop the rest. */
export async function applyOperations(operations: Operation[], { held, checkBeforeWrite, onProgress, signal }: ApplyOptions): Promise<ChangeLog> {
    const results: ChangeResult[] = [];
    for (const operation of operations) {
        if (signal?.aborted) return { results, stopped: "Cancelled." };
        try {
            await checkBeforeWrite();
        } catch (cause) {
            return { results, stopped: messageOf(cause) };
        }
        results.push(await applyOperation(operation, held));
        onProgress?.(results.length);
    }
    return { results };
}

async function applyOperation(operation: Operation, held: HeldRoles): Promise<ChangeResult> {
    const { action, target, role, fallbackRole, hasNoCopy } = operation;
    const [entity, relationship] = target.type === "team" ? ["team", "teamroles_association"] : ["systemuser", "systemuserroles_association"];
    const associate = async (roleId: string) => {
        await window.dataverseAPI.associate(entity, target.id, relationship, "role", roleId);
        held.get(target.id)?.add(roleId);
    };

    try {
        if (action === "add") await associate(role.id);
        else await window.dataverseAPI.disassociate(entity, target.id, relationship, role.id);
        return { operation, outcome: "applied", role };
    } catch (cause) {
        const message = messageOf(cause);
        if (!fallbackRole) return { operation, outcome: "failed", role, message: hasNoCopy ? `${message} There is no copy of this role in ${target.businessUnitName || "the target's business unit"}.` : message };
        if (held.get(target.id)?.has(fallbackRole.id)) return { operation, outcome: "unchanged", role: fallbackRole };
        try {
            await associate(fallbackRole.id);
            return { operation, outcome: "applied-with-fallback", role: fallbackRole };
        } catch (fallbackCause) {
            const fallbackMessage = messageOf(fallbackCause);
            return { operation, outcome: "failed", role, message: fallbackMessage === message ? message : `${message} The copy in ${fallbackRole.businessUnitName} failed too: ${fallbackMessage}` };
        }
    }
}
