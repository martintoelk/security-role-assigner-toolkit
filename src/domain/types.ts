export type TargetType = "team" | "user";
export type ChangeAction = "add" | "remove";
export type BusinessUnitMode = "modernized" | "classic" | "unknown";

interface Listed {
    id: string;
    name: string;
    businessUnitId: string;
    businessUnitName: string;
}

/** A team or user that can hold security roles. */
export interface Target extends Listed {
    type: TargetType;
    teamType: string;
    /** Infrastructure team of a Copilot Studio agent. */
    isAgentTeam: boolean;
    isDisabled: boolean;
}

export interface SecurityRole extends Listed {
    /** The same for every business-unit copy of a role. */
    rootRoleId: string;
}

/** A solution, to filter the roles by. */
export interface Solution {
    id: string;
    name: string;
    /** Ids of the root roles in it. A solution never holds one of the other copies. */
    rootRoleIds: ReadonlySet<string>;
}

export interface RoleData {
    teams: Target[];
    users: Target[];
    roles: SecurityRole[];
    businessUnitMode: BusinessUnitMode;
    /** What every team and user holds directly. */
    held: HeldRoles;
    /** How many people are in each team. Not set if that can't be read. */
    members?: Map<string, number>;
    /** Every visible solution with a role in it. Not set if that can't be read. */
    solutions?: Solution[];
}

/** Role ids per target id. */
export type HeldRoles = Map<string, Set<string>>;

/** Classic business units give every business unit a copy of each role. Shows each role once, as its root copy. */
export function onePerRole(roles: SecurityRole[]): SecurityRole[] {
    const byRoot = new Map<string, SecurityRole>();
    for (const role of roles) if (!byRoot.has(role.rootRoleId) || role.id === role.rootRoleId) byRoot.set(role.rootRoleId, role);
    return [...byRoot.values()].sort((left, right) => left.name.localeCompare(right.name));
}
