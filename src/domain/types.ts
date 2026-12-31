export type TargetType = "team" | "user";
export type ChangeAction = "add" | "remove";
export type BusinessUnitMode = "modernized" | "classic" | "unknown";

interface Listed {
    id: string;
    name: string;
    businessUnitId: string;
    businessUnitName: string;
}

export interface Target extends Listed {
    type: TargetType;
    teamType: string;
    isAgentTeam: boolean;
    isDisabled: boolean;
}

export interface SecurityRole extends Listed {
    rootRoleId: string;
}

export interface Solution {
    id: string;
    name: string;
    rootRoleIds: ReadonlySet<string>;
}

export interface RoleData {
    teams: Target[];
    users: Target[];
    roles: SecurityRole[];
    businessUnitMode: BusinessUnitMode;
    held: HeldRoles;
    members?: Map<string, number>;
    solutions?: Solution[];
}

export type HeldRoles = Map<string, Set<string>>;

/** Classic business units give every business unit a copy of each role. Shows each role once, as its root copy. */
export function onePerRole(roles: SecurityRole[]): SecurityRole[] {
    const byRoot = new Map<string, SecurityRole>();
    for (const role of roles) if (!byRoot.has(role.rootRoleId) || role.id === role.rootRoleId) byRoot.set(role.rootRoleId, role);
    return [...byRoot.values()].sort((left, right) => left.name.localeCompare(right.name));
}
