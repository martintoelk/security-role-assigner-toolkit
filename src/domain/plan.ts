import type { BusinessUnitMode, ChangeAction, HeldRoles, SecurityRole, Target } from "./types";

export interface PlanRequest {
    action: ChangeAction;
    /** Remove only: take away every business-unit copy of the checked roles. */
    allBusinessUnits: boolean;
    targets: Target[];
    checkedRoles: SecurityRole[];
    allRoles: SecurityRole[];
    held: HeldRoles;
    businessUnitMode: BusinessUnitMode;
}

export interface Operation {
    action: ChangeAction;
    target: Target;
    role: SecurityRole;
    /** Unknown mode only: the copy in the target's own business unit, to name if Dataverse refuses the checked one. */
    ownCopy?: SecurityRole;
}

export interface Plan {
    operations: Operation[];
    /** Checked target and role pairs that are already as requested. */
    unchanged: number;
    /** Classic mode: pairs left out, because the role has no copy in the target's business unit. */
    withoutCopy: { target: Target; role: SecurityRole }[];
    /** Removing all copies: targets that hold a role missing from the loaded list, which could be one more copy. */
    unknownRoles: Target[];
}

/** Works out the exact changes from the roles each target holds right now. */
export function planChanges({ action, allBusinessUnits, targets, checkedRoles, allRoles, held, businessUnitMode }: PlanRequest): Plan {
    const operations: Operation[] = [];
    const withoutCopy: Plan["withoutCopy"] = [];
    const unknownRoles: Target[] = [];
    let unchanged = 0;

    const key = (rootRoleId: string, businessUnitId: string) => `${rootRoleId}:${businessUnitId}`;
    const knownIds = new Set(allRoles.map((role) => role.id));
    const copies = new Map(allRoles.map((role) => [key(role.rootRoleId, role.businessUnitId), role]));
    const byRoot = new Map<string, SecurityRole[]>();
    for (const role of allRoles) {
        const sameRole = byRoot.get(role.rootRoleId);
        if (sameRole) sameRole.push(role);
        else byRoot.set(role.rootRoleId, [role]);
    }
    // In classic mode a row stands for the role in every business unit, not for one copy.
    const widen = allBusinessUnits || businessUnitMode === "classic";

    for (const target of targets) {
        const holds = held.get(target.id) ?? new Set<string>();

        if (action === "remove") {
            const removed = new Set<SecurityRole>();
            for (const role of checkedRoles) {
                const matches = (widen ? (byRoot.get(role.rootRoleId) ?? [role]) : [role]).filter((copy) => holds.has(copy.id));
                if (matches.length === 0) unchanged++;
                matches.forEach((copy) => removed.add(copy));
            }
            for (const role of removed) operations.push({ action, target, role });
            if (widen && [...holds].some((roleId) => !knownIds.has(roleId))) unknownRoles.push(target);
            continue;
        }

        for (const role of checkedRoles) {
            const ownCopy = copies.get(key(role.rootRoleId, target.businessUnitId));
            const wanted = businessUnitMode === "classic" ? ownCopy : role;
            if (!wanted) withoutCopy.push({ target, role });
            else if (holds.has(wanted.id)) unchanged++;
            else operations.push({ action, target, role: wanted, ownCopy: businessUnitMode === "unknown" && ownCopy?.id !== role.id ? ownCopy : undefined });
        }
    }
    return { operations, unchanged, withoutCopy, unknownRoles };
}
