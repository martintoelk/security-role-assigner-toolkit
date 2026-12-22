import { describe, expect, it } from "vitest";
import type { Plan } from "../src/domain/plan";
import type { SecurityRole, Target } from "../src/domain/types";
import { confirmation, nothingToChange, summarize, type ConfirmInput } from "../src/ui/messages";

const role: SecurityRole = { id: "r", rootRoleId: "r", name: "Salesperson", businessUnitId: "bu", businessUnitName: "Contoso" };
const user: Target = { id: "u", name: "Anna Adler", businessUnitId: "bu", businessUnitName: "Contoso", type: "user", teamType: "", isAgentTeam: false, isDisabled: true };
const plan = (change: Partial<Plan> = {}): Plan => ({ operations: [{ action: "add", target: user, role }], unchanged: 0, withoutCopy: [], unknownRoles: [], ...change });
const input = (change: Partial<ConfirmInput> = {}): ConfirmInput => ({
    action: "add",
    connection: { id: "c", name: "Contoso Live", url: "https://contoso.crm4.dynamics.com", environment: "Production" },
    businessUnitMode: "modernized",
    allBusinessUnits: false,
    targets: [user],
    checkedRoles: [role],
    hiddenCount: 0,
    plan: plan(),
    ...change,
});
const applied = { operation: { action: "add", target: user, role } } as const;

describe("confirmation", () => {
    it("names the environment, the scope and every change", () => {
        const text = confirmation(input({ hiddenCount: 1, plan: plan({ unchanged: 2 }) }));
        expect(text).toEqual({
            title: "Assign 1 role(s) to 1 user(s)?",
            environment: "Contoso Live (https://contoso.crm4.dynamics.com)",
            notes: [
                "1 role assignment(s) will be added. Skipped: 2 already assigned.",
                "This connection is marked as Production.",
                "Disabled users in this change: 1. They will still get the role(s).",
                "Checked rows hidden by the search: 1. They are included.",
                'There is no undo button. "Save current roles" writes what these rows hold now to a file first.',
            ],
            changes: ["Anna Adler + Salesperson (Contoso)"],
        });
    });

    it("says when every copy is removed, also in classic mode, and names the business unit", () => {
        const warning = expect.stringContaining("Every business-unit copy");
        const remove = plan({ operations: [{ action: "remove", target: user, role }] });
        expect(confirmation(input({ action: "remove", allBusinessUnits: true, plan: remove })).notes).toContainEqual(warning);
        expect(confirmation(input({ action: "remove", plan: remove })).notes).not.toContainEqual(warning);
        const classic = confirmation(input({ action: "remove", businessUnitMode: "classic", plan: remove }));
        expect(classic.notes).toContainEqual(warning);
        expect(classic.changes).toEqual(["Anna Adler − Salesperson (Contoso)"]);
    });

    it("names what is left out, also when nothing remains to change", () => {
        const left = { withoutCopy: [{ target: user, role }], unknownRoles: [user] };
        const notes = [expect.stringContaining("no copy in the target's business unit: Anna Adler + Salesperson."), expect.stringContaining("not in the loaded list")];
        expect(confirmation(input({ businessUnitMode: "classic", plan: plan(left) })).notes).toEqual(expect.arrayContaining(notes));
        expect(nothingToChange(plan({ ...left, operations: [] }), "add", "user")).toMatch(/^Nothing to change: Left out/);
        expect(nothingToChange(plan({ operations: [], unchanged: 1 }), "add", "user")).toBe("Nothing to change: the checked role(s) are already assigned.");
    });
});

describe("summarize", () => {
    it("lists each result and warns about disabled users", () => {
        const summary = summarize({ results: [applied, { ...applied, error: "Not allowed." }] }, "add", 2);
        expect(summary).toEqual({
            title: "Assigned 1 of 2 role assignment(s).",
            hasWarnings: true,
            sections: [
                { title: "Failed (1)", lines: ["Anna Adler + Salesperson (Contoso): Not allowed."] },
                { title: "Disabled users that got a role (1)", lines: ["Anna Adler"] },
                { title: "Assigned (1)", lines: ["Anna Adler + Salesperson (Contoso)"] },
            ],
        });
    });

    it("names the target's own copy when an unknown mode may be the reason", () => {
        const operation = { ...applied.operation, ownCopy: { ...role, id: "copy", businessUnitName: "Sales" } };
        expect(summarize({ results: [{ operation, error: "Wrong business unit." }] }, "add", 1).sections[0].lines[0]).toContain("Wrong business unit. If this environment uses classic business units, assign the copy from Sales");
    });

    it("says how much was left when the run stopped", () => {
        expect(summarize({ results: [applied], stopped: "Cancelled." }, "add", 5).title).toBe("Cancelled. Assigned 1 of 5 role assignment(s). 4 not attempted.");
    });
});
