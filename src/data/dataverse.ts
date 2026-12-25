import type { Operation } from "../domain/assignments";
import type { BusinessUnitMode, HeldRoles, RoleData, SecurityRole, Solution, Target, TargetType } from "../domain/types";
import { flag, formatted, id, isRefusal, message, queryAll, text, withDoubt, type Row } from "./query";

/** Targets per request when reading held roles. Keeps the URL well below the limit. */
const TARGETS_PER_REQUEST = 50;
/** The component type of a security role in a solution. */
const ROLE_COMPONENT = 20;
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
        const settings = organization ? text(organization, "orgdborgsettings") : "";
        // Dataverse may leave out the value instead of refusing when the user may not read it. Calling
        // that classic would add and remove copies that nobody picked.
        if (!settings.trim()) return "unknown";
        return /<EnableOwnershipAcrossBusinessUnits[^>]*>\s*(true|1)\s*</i.test(settings) ? "modernized" : "classic";
    } catch {
        return "unknown";
    }
}

export async function loadRoleData(onProgress?: (text: string) => void): Promise<RoleData> {
    const counts = { teams: 0, users: 0, roles: 0, assignments: 0 };
    const progress = (name: keyof typeof counts) => (count: number) => {
        counts[name] = count;
        onProgress?.(`Loading... ${counts.teams.toLocaleString()} teams, ${counts.users.toLocaleString()} users, ${counts.roles.toLocaleString()} roles, ${counts.assignments.toLocaleString()} assignments so far`);
    };
    const [teams, users, roles, businessUnitMode, held, members, solutions] = await Promise.all([
        // Type 1 is an access team, which can't hold security roles.
        queryAll("teams?$select=name,_businessunitid_value,teamtype,description&$filter=teamtype ne 1", progress("teams")),
        queryAll("systemusers?$select=fullname,_businessunitid_value,isdisabled", progress("users")),
        queryAll("roles?$select=name,_businessunitid_value,_parentrootroleid_value", progress("roles")),
        loadBusinessUnitMode(),
        loadAssignments(progress("assignments")),
        // Only for the head count, so it must not block the tool.
        loadMembers().catch(() => undefined),
        // Only for a filter.
        loadSolutions().catch(() => undefined),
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
        held,
        members,
        solutions,
    };
}

/** All of them at once, so that the filter never waits. One without a role would only make the list longer. */
async function loadSolutions(): Promise<Solution[]> {
    const [solutions, components] = await Promise.all([
        queryAll("solutions?$select=solutionid,uniquename,friendlyname,ismanaged&$filter=isvisible eq true"),
        queryAll(`solutioncomponents?$select=objectid,_solutionid_value&$filter=componenttype eq ${ROLE_COMPONENT}&$orderby=solutioncomponentid`),
    ]);
    const roles = new Map<string, Set<string>>();
    for (const row of components) {
        const own = roles.get(id(row, "_solutionid_value"));
        if (own) own.add(id(row, "objectid"));
        else roles.set(id(row, "_solutionid_value"), new Set([id(row, "objectid")]));
    }
    return solutions
        .filter((row) => text(row, "uniquename") !== "Default" && roles.has(id(row, "solutionid")))
        .map((row) => ({ id: id(row, "solutionid"), name: (text(row, "friendlyname") || text(row, "uniquename")) + (flag(row, "ismanaged") ? " (managed)" : ""), rootRoleIds: roles.get(id(row, "solutionid"))! }))
        .sort((left, right) => left.name.localeCompare(right.name));
}

const HOLDERS = { team: ["teamrolescollection", "teamid", "teamroleid"], user: ["systemuserrolescollection", "systemuserid", "systemuserroleid"] } as const;

/** Every role that a team or user holds directly. */
async function loadAssignments(onProgress: (count: number) => void): Promise<HeldRoles> {
    const held: HeldRoles = new Map();
    const counts = { team: 0, user: 0 };
    const load = async (type: TargetType) => {
        const [set, column, key] = HOLDERS[type];
        const rows = await queryAll(`${set}?$select=${column},roleid&$orderby=${key}`, (count) => {
            counts[type] = count;
            onProgress(counts.team + counts.user);
        });
        for (const row of rows) {
            const roles = held.get(id(row, column));
            if (roles) roles.add(id(row, "roleid"));
            else held.set(id(row, column), new Set([id(row, "roleid")]));
        }
    };
    await Promise.all([load("team"), load("user")]);
    return held;
}

async function loadMembers(): Promise<Map<string, number>> {
    const members = new Map<string, number>();
    for (const row of await queryAll("teammemberships?$select=teamid&$orderby=teammembershipid")) members.set(id(row, "teamid"), (members.get(id(row, "teamid")) ?? 0) + 1);
    return members;
}

/** Reads the roles each target holds directly, right before a change is planned. onProgress can throw to stop it. */
export async function loadHeldRoles(type: TargetType, targetIds: string[], onProgress?: (done: number) => void): Promise<HeldRoles> {
    const [set, column] = HOLDERS[type];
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
    /** What went wrong. Not set if the change went through. */
    error?: string;
    /** Set with error: nobody knows whether the change was saved. */
    isUnknown?: boolean;
}

export interface ChangeLog {
    results: ChangeResult[];
    /** Why the run ended early. Changes made until then stay. */
    stopped?: string;
}

interface ApplyOptions {
    /** Throws when it is no longer safe to write, such as after a connection change. */
    checkBeforeWrite: () => Promise<void>;
    /** Asked after every write: false if the connection was switched while the write was on its way. */
    isValid: () => boolean;
    onProgress?: (completed: number) => void;
    signal?: AbortSignal;
}

/** Applies planned changes one at a time, so each has its own result. One failure doesn't stop the rest. */
export async function applyOperations(operations: Operation[], { checkBeforeWrite, isValid, onProgress, signal }: ApplyOptions): Promise<ChangeLog> {
    const results: ChangeResult[] = [];
    for (const operation of operations) {
        if (signal?.aborted) return { results, stopped: "You stopped it." };
        try {
            await checkBeforeWrite();
        } catch (cause) {
            return { results, stopped: message(cause) };
        }
        const { action, target, role } = operation;
        // Another business unit for the same role is given first. If that went wrong, the old one stays, or the role would be gone.
        if (action === "remove" && results.some((other) => other.error && other.operation.action === "add" && other.operation.target.id === target.id && other.operation.role.rootRoleId === role.rootRoleId)) {
            results.push({ operation, error: "Not taken away, because the same role from the other business unit could not be given." });
            onProgress?.(results.length);
            continue;
        }
        const stopped = `Stopped, because the connection was switched. Please check ${target.name} and the role ${role.name} in both environments.`;
        const failure = await write(operation).then(() => undefined, (cause) => ({ cause }));
        // The host picks the connection when it handles a request, so a switch at that very moment can
        // send the write to the other environment. That can't be prevented from here, only noticed.
        if (!isValid()) {
            results.push({ operation, error: "The connection was switched while this was being sent. It may have reached the other environment.", isUnknown: true });
            return { results, stopped };
        }
        // The answer can get lost after Dataverse has saved the change, so look before calling it an error.
        // Only a role that is there proves anything: one that is missing can also be hidden from this user.
        const isThere = failure && action === "add" && (await holds(operation));
        // Without a valid connection the look may have seen the other environment, so it says nothing.
        if (!failure || (isThere && isValid())) results.push({ operation });
        else if (isRefusal(failure.cause)) results.push({ operation, error: message(failure.cause) });
        else results.push({ operation, error: withDoubt(failure.cause), isUnknown: true });
        if (!isValid()) return { results, stopped };
        onProgress?.(results.length);
    }
    return { results };
}

/** Whether the target has the role now. False if that can't be read. */
async function holds({ target, role }: Operation): Promise<boolean> {
    const held = await loadHeldRoles(target.type, [target.id]).catch(() => undefined);
    return Boolean(held?.get(target.id)?.has(role.id));
}

function write({ action, target, role }: Operation): Promise<void> {
    const [entity, relationship] = target.type === "team" ? ["team", "teamroles_association"] : ["systemuser", "systemuserroles_association"];
    return action === "add" ? window.dataverseAPI.associate(entity, target.id, relationship, "role", role.id) : window.dataverseAPI.disassociate(entity, target.id, relationship, role.id);
}
