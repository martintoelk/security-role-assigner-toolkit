import { describe, expect, it } from "vitest";
import type { ChangeResult } from "../src/data/dataverse";
import type { SecurityRole, Target } from "../src/domain/types";
import { confirmation, summarize, type ConfirmInput } from "../src/ui/messages";

const role: SecurityRole = { id: "r", rootRoleId: "r", name: "Salesperson", businessUnitId: "bu", businessUnitName: "Contoso" };
const user: Target = { id: "u", name: "Anna Adler", businessUnitId: "bu", businessUnitName: "Contoso", type: "user", teamType: "", isAgentTeam: false, isDisabled: true };
const input = (change: Partial<ConfirmInput> = {}): ConfirmInput => ({
    action: "add",
    connection: { id: "c", name: "Contoso Live", url: "https://contoso.crm4.dynamics.com", environment: "Production" },
    businessUnitMode: "modernized",
    allBusinessUnits: false,
    targets: [user],
    checkedRoles: [role],
    hiddenCount: 0,
    plan: { operations: [{ action: "add", target: user, role }], unchanged: 0 },
    ...change,
});
const result = (outcome: ChangeResult["outcome"], message?: string): ChangeResult => ({ operation: { action: "add", target: user, role }, outcome, role, message });

describe("confirmation", () => {
    it("names the environment, the scope and every change", () => {
        const text = confirmation(input({ hiddenCount: 1, plan: { operations: [{ action: "add", target: user, role }], unchanged: 2 } }));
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

    it("warns about 'Remove from all BUs' only when removing", () => {
        const warning = expect.stringContaining('"Remove from all BUs" is on');
        const remove = { action: "remove", target: user, role } as const;
        expect(confirmation(input({ action: "remove", allBusinessUnits: true, plan: { operations: [remove], unchanged: 0 } })).notes).toContainEqual(warning);
        expect(confirmation(input({ allBusinessUnits: true })).notes).not.toContainEqual(warning);
    });

    it("explains the classic fallback and leaves out the business unit", () => {
        const text = confirmation(input({ businessUnitMode: "classic" }));
        expect(text.notes).toContainEqual(expect.stringContaining("Classic business units"));
        expect(text.changes).toEqual(["Anna Adler + Salesperson"]);
    });
});

describe("summarize", () => {
    it("lists each result and warns about disabled users", () => {
        const summary = summarize({ results: [result("applied"), result("failed", "Not allowed.")] }, "add", 2, "modernized");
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

    it("says how much was left when the run stopped", () => {
        expect(summarize({ results: [result("applied")], stopped: "Cancelled." }, "add", 5, "modernized").title).toBe("Cancelled. Assigned 1 of 5 role assignment(s). 4 not attempted.");
    });
});
