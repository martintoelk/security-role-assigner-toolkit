import type { ChangeLog } from "../data/dataverse";
import type { Operation, Plan } from "../domain/plan";
import type { BusinessUnitMode, ChangeAction, SecurityRole, Target, TargetType } from "../domain/types";
import type { Connection } from "./useHost";

const MAX_LINES = 500;

const limited = (lines: string[]) => (lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `...and ${(lines.length - MAX_LINES).toLocaleString()} more`] : lines);
const roleText = (role: SecurityRole) => (role.businessUnitName ? `${role.name} (${role.businessUnitName})` : role.name);
const changeText = ({ action, target, role }: Operation) => `${target.name} ${action === "add" ? "+" : "−"} ${roleText(role)}`;
const some = (lines: string[]) => lines.slice(0, 5).join(", ") + (lines.length > 5 ? ` and ${(lines.length - 5).toLocaleString()} more` : "");

/** What the plan leaves out although it was asked for. */
const leftOut = ({ withoutCopy, unknownRoles }: Plan) => [
    ...(withoutCopy.length > 0 ? [`Left out, because the role has no copy in the target's business unit: ${some(withoutCopy.map(({ target, role }) => `${target.name} + ${role.name}`))}.`] : []),
    ...(unknownRoles.length > 0 ? [`These hold a role that is not in the loaded list, which could be one more copy: ${some(unknownRoles.map((target) => target.name))}. It stays. Click Load / Refresh to find it, unless your privileges hide it.`] : []),
];

export function nothingToChange(plan: Plan, action: ChangeAction, type: TargetType): string {
    const reason = plan.unchanged === 0 ? "" : action === "add" ? "the checked role(s) are already assigned." : `none of the checked role(s) is assigned to the checked ${type}(s).`;
    return ["Nothing to change:", reason, ...leftOut(plan)].filter(Boolean).join(" ");
}

export interface ConfirmInput {
    action: ChangeAction;
    connection: Connection;
    businessUnitMode: BusinessUnitMode;
    allBusinessUnits: boolean;
    targets: Target[];
    checkedRoles: SecurityRole[];
    hiddenCount: number;
    plan: Plan;
}

export interface Confirmation {
    title: string;
    environment: string;
    notes: string[];
    changes: string[];
}

/** What the user must see before anything is changed: where, how much, and every single change. */
export function confirmation({ action, connection, businessUnitMode, allBusinessUnits, targets, checkedRoles, hiddenCount, plan }: ConfirmInput): Confirmation {
    const adding = action === "add";
    const noun = `${targets[0]?.type ?? "team"}(s)`;
    const count = plan.operations.length;
    const notes = [`${count.toLocaleString()} role assignment(s) will be ${adding ? "added" : "removed"}.${plan.unchanged > 0 ? ` Skipped: ${plan.unchanged.toLocaleString()} ${adding ? "already" : "not"} assigned.` : ""}`];

    if (connection.environment === "Production") notes.push("This connection is marked as Production.");
    if (!adding && (allBusinessUnits || businessUnitMode === "classic")) notes.push(`Every business-unit copy of the checked role(s) is removed from these ${noun}, not just the checked rows.`);
    if (adding && businessUnitMode === "classic") notes.push("Classic business units: each role is assigned as the copy in the target's own business unit.");
    if (adding && businessUnitMode === "unknown") notes.push("The business unit mode could not be read. Exactly the checked copies are assigned. With classic business units, Dataverse refuses copies from another business unit.");
    notes.push(...leftOut(plan));
    const disabled = adding ? new Set(plan.operations.filter((operation) => operation.target.isDisabled).map((operation) => operation.target.id)).size : 0;
    if (disabled > 0) notes.push(`Disabled users in this change: ${disabled.toLocaleString()}. They will still get the role(s).`);
    if (hiddenCount > 0) notes.push(`Checked rows hidden by the search: ${hiddenCount.toLocaleString()}. They are included.`);
    notes.push('There is no undo button. "Save current roles" writes what these rows hold now to a file first.');

    return {
        title: `${adding ? "Assign" : "Remove"} ${checkedRoles.length.toLocaleString()} role(s) ${adding ? "to" : "from"} ${targets.length.toLocaleString()} ${noun}?`,
        environment: `${connection.name} (${connection.url})`,
        notes,
        changes: limited(plan.operations.map(changeText)),
    };
}

export interface Summary {
    title: string;
    hasWarnings: boolean;
    sections: { title: string; lines: string[] }[];
}

export function summarize({ results, stopped }: ChangeLog, action: ChangeAction, planned: number): Summary {
    const adding = action === "add";
    const failed = results.filter((result) => result.error);
    const applied = results.filter((result) => !result.error).map((result) => result.operation);
    const disabled = adding ? [...new Map(applied.filter(({ target }) => target.isDisabled).map(({ target }) => [target.id, target.name])).values()] : [];

    const sections = [
        {
            title: "Failed",
            lines: failed.map(({ operation, error }) => `${changeText(operation)}: ${error}${operation.ownCopy ? ` If this environment uses classic business units, assign the copy from ${operation.ownCopy.businessUnitName} instead.` : ""}`),
        },
        { title: "Disabled users that got a role", lines: disabled },
        { title: adding ? "Assigned" : "Removed", lines: applied.map(changeText) },
    ];
    const summary = `${adding ? "Assigned" : "Removed"} ${applied.length.toLocaleString()} of ${planned.toLocaleString()} role assignment(s).`;
    return {
        title: stopped ? `${stopped} ${summary} ${(planned - results.length).toLocaleString()} not attempted.` : summary,
        hasWarnings: Boolean(stopped) || failed.length + disabled.length > 0,
        sections: sections.filter((section) => section.lines.length > 0).map((section) => ({ title: `${section.title} (${section.lines.length.toLocaleString()})`, lines: limited(section.lines) })),
    };
}
