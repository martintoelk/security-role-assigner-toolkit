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
    /** Tried once if Dataverse refuses the checked role: the copy in the target's own business unit. */
    fallbackRole?: SecurityRole;
    /** Classic rules apply, but the target's business unit has no copy to fall back to. */
    hasNoCopy?: boolean;
}

export interface Plan {
    operations: Operation[];
    /** Checked target and role pairs that are already as requested. */
    unchanged: number;
}

/** Works out the exact changes from the roles each target holds right now. */
export function planChanges({ action, allBusinessUnits, targets, checkedRoles, allRoles, held, businessUnitMode }: PlanRequest): Plan {
    const operations: Operation[] = [];
    let unchanged = 0;

    const key = (rootRoleId: string, businessUnitId: string) => `${rootRoleId}:${businessUnitId}`;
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
            continue;
        }

        for (const role of checkedRoles) {
            const copy = businessUnitMode === "modernized" ? undefined : copies.get(key(role.rootRoleId, target.businessUnitId));
            if (holds.has(role.id) || (businessUnitMode === "classic" && copy && holds.has(copy.id))) unchanged++;
            else operations.push({ action, target, role, fallbackRole: copy?.id === role.id ? undefined : copy, hasNoCopy: businessUnitMode === "classic" && !copy });
        }
    }
    return { operations, unchanged };
}
