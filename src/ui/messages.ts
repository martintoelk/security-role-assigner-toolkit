import type { ChangeLog } from "../data/dataverse";
import type { Operation, Plan } from "../domain/plan";
import type { BusinessUnitMode, ChangeAction, HeldRoles, SecurityRole, Target, TargetType } from "../domain/types";
import type { Line } from "./Frame";
import { explain, type Summary } from "./Result";

const MAX_LINES = 500;

const limited = (lines: Line[]): Line[] => (lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `...and ${(lines.length - MAX_LINES).toLocaleString()} more`] : lines);
const roleText = (role: SecurityRole) => (role.businessUnitName ? `${role.name} (${role.businessUnitName})` : role.name);
const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
const changeText = ({ action, target, role }: Operation) => `${target.name} ${action === "add" ? "+" : "−"} ${roleText(role)}`;
/** In the question, a tag in front says if access is given or taken. */
const changeLine = ({ action, target, role }: Operation, extra = ""): Line => ({ change: action === "add" ? "gain" : "loss", text: `${roleText(role)} ${action === "add" ? "to" : "from"} ${target.name}${extra}` });
const some = (lines: string[]) => lines.slice(0, 5).join(", ") + (lines.length > 5 ? ` and ${(lines.length - 5).toLocaleString()} more` : "");

/** What the plan leaves out although it was asked for. */
const leftOut = ({ withoutCopy, unknownRoles }: Plan) => [
    ...(withoutCopy.length > 0 ? [`Left out, because the role has no copy in the target's business unit: ${some(withoutCopy.map(({ target, role }) => `${target.name} + ${role.name}`))}.`] : []),
    ...(unknownRoles.length > 0 ? [`These hold a role that is not in the loaded list, which could be one more copy: ${some(unknownRoles.map((target) => target.name))}. It stays. Click Load / Refresh to find it, unless your privileges hide it.`] : []),
];

/** Copies of the checked roles that the targets hold for a business unit nobody has checked. Without them, "nothing to remove" would read as "the access is gone". */
export function otherCopies(targets: Target[], checkedRoles: SecurityRole[], allRoles: SecurityRole[], held: HeldRoles): string[] {
    const names = new Set(checkedRoles.map((role) => role.name));
    const byId = new Map(allRoles.map((role) => [role.id, role]));
    return targets.flatMap((target) => [...(held.get(target.id) ?? [])].flatMap((id) => (names.has(byId.get(id)?.name ?? "") ? [`${target.name} still has ${roleText(byId.get(id)!)}`] : [])));
}

export function nothingToChange(plan: Plan, action: ChangeAction, type: TargetType, others: string[] = []): string {
    const reason = plan.unchanged === 0 ? "" : action === "add" ? "the checked rows already have the checked roles." : `none of the checked ${type}s has a checked role.`;
    const viaTeams = plan.unchanged > 0 && action === "remove" && type === "user" && "Roles that come through a team are not looked at here. Use Inspect to see them.";
    return ["Nothing to change:", reason, others.length > 0 && `But ${some(others)}. Check that row to remove it.`, viaTeams, ...leftOut(plan)].filter(Boolean).join(" ");
}

export interface ConfirmInput {
    action: ChangeAction;
    businessUnitMode: BusinessUnitMode;
    allBusinessUnits: boolean;
    checkedRoles: SecurityRole[];
    hiddenCount: number;
    plan: Plan;
}

export interface Confirmation {
    title: string;
    /** What makes this change bigger or riskier than it looks. */
    warnings: string[];
    notes: string[];
    changes: Line[];
}

/** What the user must see before anything is changed: where, how much, and every single change. */
export function confirmation({ action, businessUnitMode, allBusinessUnits, checkedRoles, hiddenCount, plan }: ConfirmInput): Confirmation {
    const adding = action === "add";
    const { operations, unchanged } = plan;
    const noun = operations[0].target.type;
    const isClassic = businessUnitMode === "classic";
    const targetCount = new Set(operations.map(({ target }) => target.id)).size;
    // With classic business units a row stands for every copy, so there are none that nobody has checked.
    const checkedIds = new Set(checkedRoles.map((role) => role.id));
    const isUnchecked = ({ role }: Operation) => !adding && !isClassic && !checkedIds.has(role.id);
    const unchecked = operations.filter(isUnchecked).length;
    const disabled = adding ? new Set(operations.filter(({ target }) => target.isDisabled).map(({ target }) => target.id)).size : 0;

    const warnings = [
        hiddenCount > 0 && `${hiddenText(hiddenCount)} ${hiddenCount === 1 ? "It is" : "They are"} included.`,
        unchecked > 0 && `This also removes ${plural(unchecked, "copy", "copies")} from other business units that you did not check.`,
        !adding && isClassic && "Classic business units: every business-unit copy of the checked roles is removed.",
        disabled > 0 && `${plural(disabled, "disabled user")} will get roles too.`,
        adding && businessUnitMode === "unknown" && "It could not be read whether this environment uses modernized business units. Exactly the checked copies are added. With classic business units, Dataverse refuses copies from another business unit.",
    ];
    const notes = [
        adding && isClassic && "Classic business units: each role is added as the copy in the target's own business unit.",
        unchanged > 0 && `Skipped: ${unchanged.toLocaleString()} ${adding ? "already assigned" : "not assigned"}.`,
        ...leftOut(plan),
        !adding && allBusinessUnits && !isClassic && unchecked === 0 && "No copies from other business units were found.",
        'There is no undo. "Save current roles" writes what these rows hold now to a file first.',
    ];
    const isText = (line: string | false): line is string => Boolean(line);
    return {
        title: `${adding ? "Add" : "Remove"} ${plural(operations.length, "role assignment")} ${adding ? "to" : "from"} ${plural(targetCount, noun)}?`,
        warnings: warnings.filter(isText),
        notes: notes.filter(isText),
        changes: limited(operations.map((operation) => changeLine(operation, isUnchecked(operation) ? " (not checked)" : ""))),
    };
}

export const hiddenText = (count: number) => `${plural(count, "checked row is", "checked rows are")} hidden by the search.`;

/** The result of a run: what needs attention first, and numbers that add up to what was confirmed. */
export function summarize({ results, stopped }: ChangeLog, action: ChangeAction, planned: number): Summary {
    const adding = action === "add";
    const unknown = results.filter((result) => result.isUnknown);
    const failed = results.filter((result) => result.error && !result.isUnknown);
    const applied = results.filter((result) => !result.error).map((result) => result.operation);
    const disabled = adding ? [...new Map(applied.filter(({ target }) => target.isDisabled).map(({ target }) => [target.id, target.name])).values()] : [];
    const left = planned - results.length;

    const sections = [
        {
            title: "Failed",
            tone: "error" as const,
            lines: failed.map(({ operation, error }) => `${changeText(operation)}: ${explain(error ?? "")}${operation.ownCopy ? ` If this environment uses classic business units, add the copy from ${operation.ownCopy.businessUnitName} instead.` : ""}`),
        },
        { title: "Not known whether this was saved. Click Load / Refresh in a minute and check", tone: "warning" as const, lines: unknown.map(({ operation, error }) => `${changeText(operation)}: ${error}`) },
        { title: "Disabled users that got a role", tone: "warning" as const, lines: disabled },
        { title: adding ? "Added" : "Removed", tone: "done" as const, lines: applied.map(changeText) },
    ];
    const counts = [failed.length > 0 && `${failed.length.toLocaleString()} failed`, unknown.length > 0 && `${unknown.length.toLocaleString()} not known`, left > 0 && `${left.toLocaleString()} not attempted`].filter(Boolean);
    const text = `${adding ? "Added" : "Removed"} ${applied.length.toLocaleString()} of ${plural(planned, "role assignment")}${counts.length > 0 ? `, ${counts.join(", ")}` : ""}.`;
    return {
        title: unknown.length > 0 ? "Not known whether everything was saved" : stopped ? "Stopped early" : failed.length > 0 ? "Finished with errors" : "Finished",
        tone: failed.length > 0 ? "error" : unknown.length > 0 || stopped ? "warning" : "done",
        text: stopped ? `${stopped} ${text}` : text,
        sections: sections.filter((section) => section.lines.length > 0).map((section) => ({ ...section, title: `${section.title} (${section.lines.length.toLocaleString()})`, lines: limited(section.lines) })),
    };
}
