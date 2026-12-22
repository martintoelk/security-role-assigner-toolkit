import type { ChangeLog, ChangeResult } from "../data/dataverse";
import type { Operation, Plan } from "../domain/plan";
import type { BusinessUnitMode, ChangeAction, SecurityRole, Target } from "../domain/types";
import type { Connection } from "./useHost";

const MAX_LINES = 500;

const limited = (lines: string[]) => (lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `...and ${(lines.length - MAX_LINES).toLocaleString()} more`] : lines);
const roleText = (role: SecurityRole, mode: BusinessUnitMode) => (mode === "classic" || !role.businessUnitName ? role.name : `${role.name} (${role.businessUnitName})`);
const changeText = ({ action, target, role }: Operation, mode: BusinessUnitMode) => `${target.name} ${action === "add" ? "+" : "−"} ${roleText(role, mode)}`;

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
    if (!adding && allBusinessUnits && businessUnitMode !== "classic") notes.push(`"Remove from all BUs" is on. Every business-unit copy of the checked role(s) is removed from these ${noun}, not just the checked rows.`);
    if (adding && businessUnitMode === "classic") notes.push("Classic business units: where Dataverse refuses the role, the copy in the target's own business unit is assigned.");
    const disabled = adding ? new Set(plan.operations.filter((operation) => operation.target.isDisabled).map((operation) => operation.target.id)).size : 0;
    if (disabled > 0) notes.push(`Disabled users in this change: ${disabled.toLocaleString()}. They will still get the role(s).`);
    if (hiddenCount > 0) notes.push(`Checked rows hidden by the search: ${hiddenCount.toLocaleString()}. They are included.`);
    notes.push('There is no undo button. "Save current roles" writes what these rows hold now to a file first.');

    return {
        title: `${adding ? "Assign" : "Remove"} ${checkedRoles.length.toLocaleString()} role(s) ${adding ? "to" : "from"} ${targets.length.toLocaleString()} ${noun}?`,
        environment: `${connection.name} (${connection.url})`,
        notes,
        changes: limited(plan.operations.map((operation) => changeText(operation, businessUnitMode))),
    };
}

export interface Summary {
    title: string;
    hasWarnings: boolean;
    sections: { title: string; lines: string[] }[];
}

export function summarize({ results, stopped }: ChangeLog, action: ChangeAction, planned: number, mode: BusinessUnitMode): Summary {
    const adding = action === "add";
    const of = (outcome: ChangeResult["outcome"]) => results.filter((result) => result.outcome === outcome);
    const text = (result: ChangeResult) => `${changeText(result.operation, mode)}${result.message ? `: ${result.message}` : ""}`;
    const fallbacks = of("applied-with-fallback");
    const applied = of("applied");
    const changed = [...applied, ...fallbacks];
    const disabled = adding ? [...new Map(changed.filter((result) => result.operation.target.isDisabled).map((result) => [result.operation.target.id, result.operation.target.name])).values()] : [];

    const sections = [
        { title: "Failed", lines: of("failed").map(text) },
        { title: "Disabled users that got a role", lines: disabled },
        { title: "Classic business units: assigned the copy in the target's own business unit", lines: fallbacks.map((result) => `${result.operation.target.name} + ${result.role.name} (${result.role.businessUnitName})`) },
        { title: "Skipped, the copy in the target's own business unit was already assigned", lines: of("unchanged").map(text) },
        { title: adding ? "Assigned" : "Removed", lines: applied.map(text) },
    ];
    const summary = `${adding ? "Assigned" : "Removed"} ${changed.length.toLocaleString()} of ${planned.toLocaleString()} role assignment(s).`;
    return {
        title: stopped ? `${stopped} ${summary} ${(planned - results.length).toLocaleString()} not attempted.` : summary,
        hasWarnings: Boolean(stopped) || of("failed").length + disabled.length + fallbacks.length > 0,
        sections: sections.filter((section) => section.lines.length > 0).map((section) => ({ title: `${section.title} (${section.lines.length.toLocaleString()})`, lines: limited(section.lines) })),
    };
}
