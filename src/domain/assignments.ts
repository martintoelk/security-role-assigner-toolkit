import { changesOf, type Item, type Row, type Rows, type Rules } from "../ui/rules";
import { onePerRole, type BusinessUnitMode, type ChangeAction, type HeldRoles, type SecurityRole, type Target } from "./types";

// Between Dataverse and the screen. There, every copy of a role is a row of its own, because the business unit decides whose data
// it opens. Only with classic business units a role is one row for all its copies: a team or user can only have the own one.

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

/** Finds the roles behind a row of the screen. */
export function indexRoles(roles: SecurityRole[], mode: BusinessUnitMode) {
    const isClassic = mode === "classic";
    const keyOf = (role: SecurityRole) => (isClassic ? role.rootRoleId : role.id);
    const byId = new Map(roles.map((role) => [role.id, role]));
    const byRoot = new Map<string, SecurityRole[]>();
    for (const role of roles) {
        const copies = byRoot.get(role.rootRoleId);
        if (copies) copies.push(role);
        else byRoot.set(role.rootRoleId, [role]);
    }
    const inUnit = (rootRoleId: string, businessUnitId: string) => byRoot.get(rootRoleId)?.find((role) => role.businessUnitId === businessUnitId);
    /** Any role of this row, for its name. */
    const roleOf = (key: string) => (isClassic ? byRoot.get(key)?.[0] : byId.get(key));
    return {
        byId,
        inUnit,
        keyOf,
        roleOf,
        /** The role of this row in this business unit. */
        copyIn: (key: string, businessUnitId: string) => {
            if (isClassic) return inUnit(key, businessUnitId);
            const role = byId.get(key);
            return role?.businessUnitId === businessUnitId ? role : undefined;
        },
        /** With the business unit, unless it goes without saying. */
        nameOf: (key: string) => {
            const role = roleOf(key)!;
            return isClassic ? role.name : roleText(role);
        },
    };
}
export type RoleIndex = ReturnType<typeof indexRoles>;

export const roleText = (role: SecurityRole) => (role.businessUnitName ? `${role.name} (${role.businessUnitName})` : role.name);

export const roleItems = (roles: SecurityRole[], mode: BusinessUnitMode): Item[] =>
    mode === "classic"
        ? onePerRole(roles).map((role) => ({ id: role.rootRoleId, name: role.name, one: "role" }))
        : [...roles].sort((left, right) => left.name.localeCompare(right.name) || left.businessUnitName.localeCompare(right.businessUnitName)).map((role) => ({ id: role.id, name: role.name, one: "role", from: role.businessUnitName }));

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
export function toRows(held: HeldRoles, { byId, keyOf }: RoleIndex): Rows {
    return new Map(
        [...held].map(([targetId, roleIds]): [string, Row] => {
            const row = new Map<string, string[]>();
            for (const roleId of roleIds) {
                const role = byId.get(roleId);
                if (role) row.set(keyOf(role), [...(row.get(keyOf(role)) ?? []), role.businessUnitId]);
            }
            return [targetId, row];
        }),
    );
}

/** What a new tick gives, and what "Same roles as..." gives instead of a role of the one it copies. */
export function roleRules(targets: ReadonlyMap<string, Target>, index: RoleIndex, mode: BusinessUnitMode): Rules {
    const unitOf = (id: string) => targets.get(id)!.businessUnitId;
    // With classic ones a role always is the copy of the team or user.
    if (mode === "classic") return { fresh: (who) => [unitOf(who.id)] };
    return {
        // A copy is from its own business unit.
        fresh: (_, role) => [index.byId.get(role.id)!.businessUnitId],
        alike: (who, model, roleId) => {
            const role = index.byId.get(roleId)!;
            return (role.businessUnitId === unitOf(model.id) && index.inUnit(role.rootRoleId, unitOf(who.id))?.id) || roleId;
        },
    };
}

/** The writes behind the ticks. saved has to be made of held, as it was read right before. A role is given before another one is taken. */
export function planChanges({ saved, draft, targets, held, index, mode }: { saved: Rows; draft: Rows; targets: Target[]; held: HeldRoles; index: RoleIndex; mode: BusinessUnitMode }): Plan {
    const byId = new Map(targets.map((target) => [target.id, target]));
    const plan: Plan = { operations: [], withoutCopy: [], unknownRoles: [] };
    for (const { who, whatId, part, isAdded } of changesOf(saved, draft, targetItems(targets))) {
        const target = byId.get(who.id)!;
        const role = index.copyIn(whatId, part);
        const ownCopy = mode === "unknown" && role && isAdded && part !== target.businessUnitId ? index.inUnit(role.rootRoleId, target.businessUnitId) : undefined;
        if (role) plan.operations.push({ action: isAdded ? "add" : "remove", target, role, ...(ownCopy && { ownCopy }) });
        else plan.withoutCopy.push({ target, role: index.roleOf(whatId)! });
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
