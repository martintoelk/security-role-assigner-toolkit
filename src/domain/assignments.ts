import { changesOf, type Item, type Row, type Rows } from "../ui/rules";
import { onePerRole, type BusinessUnitMode, type ChangeAction, type HeldRoles, type SecurityRole, type Target } from "./types";

// Between Dataverse and the screen. There, a role is one row for all its copies, and the business units are where a team has it from.

export interface Operation {
    action: ChangeAction;
    target: Target;
    role: SecurityRole;
    /** Unknown mode only: the copy in the target's own business unit, to name if Dataverse refuses the picked one. */
    ownCopy?: SecurityRole;
}

export interface Plan {
    operations: Operation[];
    /** Left out, because the role has no copy in the target's business unit. */
    withoutCopy: { target: Target; role: SecurityRole }[];
    /** Classic mode: targets that lose a role and hold one missing from the loaded list, which could be one more copy. */
    unknownRoles: Target[];
}

/** Finds the copies of a role. */
export function indexRoles(roles: SecurityRole[]) {
    const byId = new Map(roles.map((role) => [role.id, role]));
    const byRoot = new Map<string, SecurityRole[]>();
    for (const role of roles) {
        const copies = byRoot.get(role.rootRoleId);
        if (copies) copies.push(role);
        else byRoot.set(role.rootRoleId, [role]);
    }
    const copiesOf = (rootRoleId: string) => byRoot.get(rootRoleId) ?? [];
    return { byId, copiesOf, copyIn: (rootRoleId: string, businessUnitId: string) => copiesOf(rootRoleId).find((role) => role.businessUnitId === businessUnitId) };
}
export type RoleIndex = ReturnType<typeof indexRoles>;

export const roleItems = (roles: SecurityRole[]): Item[] => onePerRole(roles).map((role) => ({ id: role.rootRoleId, name: role.name, one: "role" }));

/** members: how many people are in each team. Undefined if that could not be read. */
export const targetItems = (targets: Target[], members?: ReadonlyMap<string, number>): Item[] =>
    targets.map((target) => ({
        id: target.id,
        name: target.name,
        one: target.type,
        group: target.businessUnitName,
        people: target.type === "user" ? 1 : members && (members.get(target.id) ?? 0),
        mark: target.isDisabled ? "disabled" : undefined,
    }));

/** Roles that are missing from the loaded list are left out. Nothing here can change them. */
export function toRows(held: HeldRoles, { byId }: RoleIndex): Rows {
    return new Map(
        [...held].map(([targetId, roleIds]): [string, Row] => {
            const row = new Map<string, string[]>();
            for (const roleId of roleIds) {
                const role = byId.get(roleId);
                if (role) row.set(role.rootRoleId, [...(row.get(role.rootRoleId) ?? []), role.businessUnitId]);
            }
            return [targetId, row];
        }),
    );
}

/** The writes behind the ticks. saved has to be made of held, as it was read right before. A role is given before another one is taken. */
export function planChanges({ saved, draft, targets, held, index, mode }: { saved: Rows; draft: Rows; targets: Target[]; held: HeldRoles; index: RoleIndex; mode: BusinessUnitMode }): Plan {
    const byId = new Map(targets.map((target) => [target.id, target]));
    const plan: Plan = { operations: [], withoutCopy: [], unknownRoles: [] };
    for (const { who, whatId, part, isAdded } of changesOf(saved, draft, targetItems(targets))) {
        const target = byId.get(who.id)!;
        const role = index.copyIn(whatId, part);
        const ownCopy = mode === "unknown" && isAdded && part !== target.businessUnitId ? index.copyIn(whatId, target.businessUnitId) : undefined;
        if (role) plan.operations.push({ action: isAdded ? "add" : "remove", target, role, ...(ownCopy && { ownCopy }) });
        else plan.withoutCopy.push({ target, role: index.copiesOf(whatId)[0] });
        if (mode === "classic" && !isAdded && !plan.unknownRoles.includes(target) && [...(held.get(target.id) ?? [])].some((roleId) => !index.byId.has(roleId))) plan.unknownRoles.push(target);
    }
    return plan;
}

/** What everybody holds after these writes went through. */
export function withWritten(held: HeldRoles, written: Operation[]): HeldRoles {
    const next = new Map(held);
    for (const { action, target, role } of written) {
        const roles = new Set(next.get(target.id));
        if (action === "add") roles.add(role.id);
        else roles.delete(role.id);
        next.set(target.id, roles);
    }
    return next;
}
