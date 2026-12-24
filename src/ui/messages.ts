import type { ChangeLog } from "../data/dataverse";
import type { Operation, Plan } from "../domain/assignments";
import type { BusinessUnitMode, SecurityRole } from "../domain/types";
import type { Line, Reviewed } from "./Frame";
import { few, heads, plural, rowOf, tally, type Item, type Rows } from "./rules";
import { explain, type Summary } from "./Result";

const MAX_LINES = 500;

const limited = (lines: Line[]): Line[] => (lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `...and ${(lines.length - MAX_LINES).toLocaleString()} more`] : lines);
const roleText = (role: SecurityRole) => (role.businessUnitName ? `${role.name} (${role.businessUnitName})` : role.name);
const changeText = ({ action, target, role }: Operation) => `${target.name} ${action === "add" ? "+" : "−"} ${roleText(role)}`;
const some = (lines: string[]) => lines.slice(0, 5).join(", ") + (lines.length > 5 ? ` and ${(lines.length - 5).toLocaleString()} more` : "");

/** What the plan leaves out although it was asked for. */
export const leftOut = ({ withoutCopy, unknownRoles }: Plan) => [
    ...(withoutCopy.length > 0 ? [`Left out, because the role has no copy in that business unit: ${some(withoutCopy.map(({ target, role }) => `${target.name} + ${role.name}`))}.`] : []),
    ...(unknownRoles.length > 0 ? [`These hold a role that is not in the loaded list, which could be one more copy: ${some(unknownRoles.map((target) => target.name))}. It stays. Click Load / Refresh to find it, unless your privileges hide it.`] : []),
];

export interface Question {
    title: string;
    /** One line that says who can lose something. */
    text: string;
    /** What makes this change bigger or riskier than it looks. */
    warnings: string[];
    notes: string[];
    changes: Reviewed[];
}

/** What the user must see before anything is changed: how much, for whom, and every single change. */
export function question({ plan, who, saved, nameOf, mode }: { plan: Plan; who: readonly Item[]; saved: Rows; nameOf: (roleId: string) => string; mode: BusinessUnitMode }): Question {
    const { operations } = plan;
    const byTarget = new Map<string, Operation[]>();
    for (const operation of operations) byTarget.set(operation.target.id, [...(byTarget.get(operation.target.id) ?? []), operation]);
    const touched = who.filter((item) => byTarget.has(item.id));
    const [added, removed] = (["add", "remove"] as const).map((action) => operations.filter((operation) => operation.action === action));
    const losing = touched.filter((item) => byTarget.get(item.id)!.some(({ action }) => action === "remove"));
    const roles = new Set(operations.map(({ role }) => role.rootRoleId));
    const disabled = new Set(added.filter(({ target }) => target.isDisabled).map(({ target }) => target.id)).size;
    const isOne = roles.size === 1 && !(added.length && removed.length);

    return {
        title: isOne
            ? `${added.length ? "Give" : "Take"} ${operations[0].role.name} ${added.length ? "to" : "from"} ${tally(touched)}?`
            : `${[added.length && `Give ${plural(added.length, "role")}`, removed.length && (added.length ? `take ${removed.length.toLocaleString()} away` : `Take ${plural(removed.length, "role")} away`)].filter(Boolean).join(" and ")}?`,
        text: losing.length ? `${heads(losing)} can lose access. There is no undo.` : "Nobody loses anything. There is no undo.",
        warnings: [
            ...(disabled ? [`${plural(disabled, "disabled user")} will get roles too.`] : []),
            ...(added.length && mode === "unknown" ? ["It could not be read whether this environment uses modernized business units. With classic business units, Dataverse refuses roles from another business unit."] : []),
        ],
        notes: leftOut(plan),
        changes: touched.map((item) => {
            const own = byTarget.get(item.id)!;
            const lines = (action: Operation["action"]) => own.filter((operation) => operation.action === action).map(({ role }) => ({ name: role.name, note: `from ${role.businessUnitName}` }));
            const kept = [...rowOf(saved, item.id).keys()].filter((roleId) => !own.some(({ role }) => role.rootRoleId === roleId)).map(nameOf);
            return {
                id: item.id,
                name: item.name,
                note: [item.group, item.one === "team" && item.people !== undefined && plural(item.people, "person")].filter(Boolean).join(", "),
                added: lines("add"),
                removed: lines("remove"),
                kept: kept.length ? `Keeps ${few(kept)}` : undefined,
            };
        }),
    };
}

/** The result of a run: what needs attention first, and numbers that add up to what was confirmed. */
export function summarize({ results, stopped }: ChangeLog, planned: number): Summary {
    const unknown = results.filter((result) => result.isUnknown);
    const failed = results.filter((result) => result.error && !result.isUnknown);
    const applied = results.filter((result) => !result.error).map((result) => result.operation);
    const [added, removed] = (["add", "remove"] as const).map((action) => applied.filter((operation) => operation.action === action));
    const disabled = [...new Map(added.filter(({ target }) => target.isDisabled).map(({ target }) => [target.id, target.name])).values()];
    const left = planned - results.length;

    const sections = [
        {
            title: "Failed",
            tone: "error" as const,
            lines: failed.map(({ operation, error }) => `${changeText(operation)}: ${explain(error ?? "")}${operation.ownCopy ? ` If this environment uses classic business units, give the role from ${operation.ownCopy.businessUnitName} instead.` : ""}`),
        },
        { title: "Not known whether this was saved. Click Load / Refresh in a minute and check", tone: "warning" as const, lines: unknown.map(({ operation, error }) => `${changeText(operation)}: ${error}`) },
        { title: "Disabled users that got a role", tone: "warning" as const, lines: disabled },
        { title: "Given", tone: "done" as const, lines: added.map(changeText) },
        { title: "Taken away", tone: "done" as const, lines: removed.map(changeText) },
    ];
    const counts = [failed.length > 0 && `${failed.length.toLocaleString()} failed`, unknown.length > 0 && `${unknown.length.toLocaleString()} not known`, left > 0 && `${left.toLocaleString()} not attempted`].filter(Boolean);
    const text = `Saved ${applied.length.toLocaleString()} of ${plural(planned, "change")}${counts.length > 0 ? `, ${counts.join(", ")}` : ""}.`;
    return {
        title: unknown.length > 0 ? "Not known whether everything was saved" : stopped ? "Stopped early" : failed.length > 0 ? "Finished with errors" : "Finished",
        tone: failed.length > 0 ? "error" : unknown.length > 0 || stopped ? "warning" : "done",
        text: stopped ? `${stopped} ${text}` : text,
        sections: sections.filter((section) => section.lines.length > 0).map((section) => ({ ...section, title: `${section.title} (${section.lines.length.toLocaleString()})`, lines: limited(section.lines) })),
    };
}
