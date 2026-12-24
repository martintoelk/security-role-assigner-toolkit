import { describe, expect, it } from "vitest";
import type { Plan } from "../src/domain/plan";
import type { SecurityRole, Target } from "../src/domain/types";
import { confirmation, nothingToChange, otherCopies, summarize, type ConfirmInput } from "../src/ui/messages";

const role: SecurityRole = { id: "r", rootRoleId: "r", name: "Salesperson", businessUnitId: "bu", businessUnitName: "Contoso" };
const user: Target = { id: "u", name: "Anna Adler", businessUnitId: "bu", businessUnitName: "Contoso", type: "user", teamType: "", isAgentTeam: false, isDisabled: true };
const plan = (change: Partial<Plan> = {}): Plan => ({ operations: [{ action: "add", target: user, role }], unchanged: 0, withoutCopy: [], unknownRoles: [], ...change });
const input = (change: Partial<ConfirmInput> = {}): ConfirmInput => ({
    action: "add",
    businessUnitMode: "modernized",
    allBusinessUnits: false,
    checkedRoles: [role],
    hiddenCount: 0,
    plan: plan(),
    ...change,
});
const applied = { operation: { action: "add", target: user, role } } as const;

describe("confirmation", () => {
    it("counts what really changes, warns first, and lists every change", () => {
        expect(confirmation(input({ hiddenCount: 1, plan: plan({ unchanged: 2 }) }))).toEqual({
            title: "Add 1 role assignment to 1 user?",
            warnings: ["1 checked row is hidden by the search. It is included.", "1 disabled user will get roles too."],
            notes: [
                "Skipped: 2 already assigned.",
                'There is no undo. "Save current roles" writes what these rows hold now to a file first.',
            ],
            changes: [{ change: "gain", text: "Salesperson (Contoso) to Anna Adler" }],
        });
    });

    it("counts and marks the copies nobody has checked", () => {
        const copy = { ...role, id: "copy", businessUnitName: "Sales" };
        const operations = [role, copy].map((held) => ({ action: "remove", target: user, role: held }) as const);
        const text = confirmation(input({ action: "remove", allBusinessUnits: true, plan: plan({ operations }) }));
        expect(text.title).toBe("Remove 2 role assignments from 1 user?");
        expect(text.warnings).toContain("This also removes 1 copy from other business units that you did not check.");
        expect(text.changes).toEqual([{ change: "loss", text: "Salesperson (Contoso) from Anna Adler" }, { change: "loss", text: "Salesperson (Sales) from Anna Adler (not checked)" }]);

        const none = confirmation(input({ action: "remove", allBusinessUnits: true, plan: plan({ operations: operations.slice(0, 1) }) }));
        expect(none.notes).toContain("No copies from other business units were found.");
    });

    it("says that classic mode removes every copy", () => {
        const remove = plan({ operations: [{ action: "remove", target: user, role: { ...role, id: "copy" } }] });
        const text = confirmation(input({ action: "remove", businessUnitMode: "classic", plan: remove }));
        expect(text.warnings).toContainEqual(expect.stringContaining("every business-unit copy"));
        expect(text.changes).toEqual([{ change: "loss", text: "Salesperson (Contoso) from Anna Adler" }]);
    });

    it("names what is left out, also when nothing remains to change", () => {
        const left = { withoutCopy: [{ target: user, role }], unknownRoles: [user] };
        const notes = [expect.stringContaining("no copy in the target's business unit: Anna Adler + Salesperson."), expect.stringContaining("not in the loaded list")];
        expect(confirmation(input({ businessUnitMode: "classic", plan: plan(left) })).notes).toEqual(expect.arrayContaining(notes));
        expect(nothingToChange(plan({ ...left, operations: [] }), "add", "user")).toMatch(/^Nothing to change: Left out/);
        expect(nothingToChange(plan({ operations: [], unchanged: 1 }), "add", "user")).toBe("Nothing to change: the checked rows already have the checked roles.");
    });

    it("says which other copy of the role somebody holds, so that nothing to remove does not read as gone", () => {
        const copy = { ...role, id: "copy", businessUnitName: "Sales" };
        const others = otherCopies([user], [role], [role, copy], new Map([[user.id, new Set(["copy"])]]));
        expect(others).toEqual(["Anna Adler still has Salesperson (Sales)"]);
        expect(nothingToChange(plan({ operations: [], unchanged: 1 }), "remove", "user", others)).toContain("But Anna Adler still has Salesperson (Sales). Check that row to remove it.");
    });
});

describe("summarize", () => {
    it("lists failed, then not known, then done, with numbers that add up", () => {
        const results = [applied, { ...applied, error: "Not allowed." }, { ...applied, error: "socket hang up", isUnknown: true }];
        expect(summarize({ results, stopped: "You stopped it." }, "add", 5)).toEqual({
            title: "Not known whether everything was saved",
            text: "You stopped it. Added 1 of 5 role assignments, 1 failed, 1 not known, 2 not attempted.",
            tone: "error",
            sections: [
                { title: "Failed (1)", tone: "error", lines: ["Anna Adler + Salesperson (Contoso): Not allowed."] },
                { title: expect.stringMatching(/^Not known whether this was saved.* \(1\)$/), tone: "warning", lines: ["Anna Adler + Salesperson (Contoso): socket hang up"] },
                { title: "Disabled users that got a role (1)", tone: "warning", lines: ["Anna Adler"] },
                { title: "Added (1)", tone: "done", lines: ["Anna Adler + Salesperson (Contoso)"] },
            ],
        });
    });

    it("names the result after the worst that happened", () => {
        const title = (...args: [Parameters<typeof summarize>[0], number]) => summarize(args[0], "add", args[1]).title;
        expect(title({ results: [applied] }, 1)).toBe("Finished");
        expect(title({ results: [{ ...applied, error: "Not allowed." }] }, 1)).toBe("Finished with errors");
        expect(title({ results: [applied], stopped: "You stopped it." }, 2)).toBe("Stopped early");
    });

    it("names the target's own copy when an unknown mode may be the reason", () => {
        const operation = { ...applied.operation, ownCopy: { ...role, id: "copy", businessUnitName: "Sales" } };
        expect(summarize({ results: [{ operation, error: "Wrong business unit." }] }, "add", 1).sections[0].lines[0]).toContain("Wrong business unit. If this environment uses classic business units, add the copy from Sales");
    });

    it("says a missing privilege in plain words before the text of Dataverse", () => {
        const error = "Principal user is missing prvAssignRole privilege";
        expect(summarize({ results: [{ ...applied, error }] }, "add", 1).sections[0].lines[0]).toContain(`You don't have the privilege for this (prvAssignRole). Dataverse says: ${error}`);
    });
});
