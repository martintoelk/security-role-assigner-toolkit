import { describe, expect, it } from "vitest";
import type { Operation, Plan } from "../src/domain/assignments";
import { indexRoles, targetItems } from "../src/domain/assignments";
import type { BusinessUnitMode, HeldRoles, SecurityRole, Target } from "../src/domain/types";
import { question, summarize } from "../src/ui/messages";

const role: SecurityRole = { id: "r", rootRoleId: "r", name: "Salesperson", businessUnitId: "bu", businessUnitName: "Contoso" };
const user: Target = { id: "u", name: "Anna Adler", businessUnitId: "bu", businessUnitName: "Contoso", type: "user", teamType: "", isAgentTeam: false, isDisabled: true };
const team: Target = { ...user, id: "t", name: "Sales", type: "team", isDisabled: false };
const applied = { operation: { action: "add", target: user, role } } as const;
const ask = (operations: Operation[], change: Partial<Plan> = {}, mode: BusinessUnitMode = "modernized", members?: Map<string, number>, held: HeldRoles = new Map([["u", new Set(["r", "basic"])], ["t", new Set(["r"])]])) =>
    question({ plan: { operations, withoutCopy: [], unknownRoles: [], ...change }, who: [...targetItems([team], members), ...targetItems([user])], saved: new Map([["u", new Map([["r", ["bu"]], ["basic", ["bu"]]])]]), held, index: indexRoles([role, { ...role, id: "basic", rootRoleId: "basic", name: "Basic User" }], mode), mode });

describe("question", () => {
    it("names the change, warns first, and lists before and after", () => {
        expect(ask([applied.operation])).toEqual({
            title: "Give Salesperson (Contoso) to Anna Adler?",
            text: "Nobody loses anything. There is no undo.",
            warnings: ["1 disabled user will get roles too."],
            notes: [],
            changes: [{ id: "u", name: "Anna Adler", note: "Contoso", added: [{ name: "Salesperson", note: "from Contoso" }], removed: [], kept: "Keeps Basic User (Contoso)" }],
        });
        expect(ask([applied.operation], {}, "classic").title).toBe("Give Salesperson to Anna Adler?");
    });

    it("counts who can lose access, or names them if the members are not known", () => {
        const take = [team, user].map((target): Operation => ({ action: "remove", target, role }));
        expect(ask(take, {}, "modernized", new Map([["t", 8]])).loss).toBe("Up to 9 people can lose access.");
        expect(ask(take)).toMatchObject({ title: "Take Salesperson (Contoso) from Sales and Anna Adler?", loss: "Sales and Anna Adler can lose access.", text: "There is no undo." });
    });

    it("says who has no role left, unless there is one that is not in the list", () => {
        const take: Operation[] = [team, user].map((target) => ({ action: "remove", target, role }));
        expect(ask(take).changes.map(({ warning }) => warning)).toEqual(["No role left", undefined]);
        expect(ask(take, {}, "modernized", undefined, new Map([["t", new Set(["r", "hidden"])], ["u", new Set(["r"])]])).changes.map(({ warning }) => warning)).toEqual([undefined, "No role left"]);
    });

    it("says what is given and what is taken when it is both", () => {
        expect(ask([{ ...applied.operation, target: team }, { action: "remove", target: user, role }]).title).toBe("Give 1 role and take 1 away?");
    });

    it("names what is left out, and what an unknown mode can mean", () => {
        const { notes, warnings } = ask([{ ...applied.operation, target: team }], { withoutCopy: [{ target: user, role }], unknownRoles: [user] }, "unknown");
        expect(notes).toEqual([expect.stringContaining("no copy in that business unit: Anna Adler + Salesperson."), expect.stringContaining("not in the loaded list")]);
        expect(warnings).toEqual([expect.stringContaining("could not be read whether")]);
    });
});

describe("summarize", () => {
    it("lists failed, then not known, then done, with numbers that add up", () => {
        const results = [applied, { ...applied, error: "Not allowed." }, { ...applied, error: "socket hang up", isUnknown: true }];
        expect(summarize({ results, stopped: "You stopped it." }, 5)).toEqual({
            title: "Not known whether everything was saved",
            text: "You stopped it. Saved 1 of 5 changes, 1 failed, 1 not known, 2 not attempted.",
            tone: "error",
            sections: [
                { title: "Failed (1)", tone: "error", lines: ["Anna Adler + Salesperson (Contoso): Not allowed."] },
                { title: expect.stringMatching(/^Not known whether this was saved.* \(1\)$/), tone: "warning", lines: ["Anna Adler + Salesperson (Contoso): socket hang up"] },
                { title: "Disabled users that got a role (1)", tone: "warning", lines: ["Anna Adler"] },
                { title: "Given (1)", tone: "done", lines: ["Anna Adler + Salesperson (Contoso)"] },
            ],
        });
    });

    it("names the result after the worst that happened", () => {
        const title = (...args: [Parameters<typeof summarize>[0], number]) => summarize(...args).title;
        expect(title({ results: [applied] }, 1)).toBe("Finished");
        expect(title({ results: [{ ...applied, error: "Not allowed." }] }, 1)).toBe("Finished with errors");
        expect(title({ results: [applied], stopped: "You stopped it." }, 2)).toBe("Stopped early");
    });

    it("names the target's own copy when an unknown mode may be the reason", () => {
        const operation = { ...applied.operation, ownCopy: { ...role, id: "copy", businessUnitName: "Sales" } };
        expect(summarize({ results: [{ operation, error: "Wrong business unit." }] }, 1).sections[0].lines[0]).toContain("Wrong business unit. If this environment uses classic business units, give the role from Sales");
    });

    it("says a missing privilege in plain words before the text of Dataverse", () => {
        const error = "Principal user is missing prvAssignRole privilege";
        expect(summarize({ results: [{ ...applied, error }] }, 1).sections[0].lines[0]).toContain(`You don't have the privilege for this (prvAssignRole). Dataverse says: ${error}`);
    });
});
