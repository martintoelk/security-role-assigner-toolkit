import { describe, expect, it } from "vitest";
import { planChanges, type PlanRequest } from "../src/domain/plan";
import { onePerRole, type SecurityRole, type Target } from "../src/domain/types";

const root: SecurityRole = { id: "root", rootRoleId: "root", name: "Salesperson", businessUnitId: "bu-root", businessUnitName: "Contoso" };
const copy: SecurityRole = { ...root, id: "copy", businessUnitId: "bu-a", businessUnitName: "Sales" };
const other: SecurityRole = { ...root, id: "other", rootRoleId: "other", name: "Basic User" };
const team: Target = { id: "team", name: "Sales Team", businessUnitId: "bu-a", businessUnitName: "Sales", type: "team", teamType: "Owner", isAgentTeam: false, isDisabled: false };
const allRoles = [root, copy, other];

const plan = (request: Partial<PlanRequest>, ...held: SecurityRole[]) => {
    const { operations, unchanged, withoutCopy, unknownRoles } = planChanges({ action: "add", allBusinessUnits: false, targets: [team], checkedRoles: [root], allRoles, held: new Map([[team.id, new Set(held.map((role) => role.id))]]), businessUnitMode: "modernized", ...request });
    return { changes: operations.map(({ role }) => role.id), ownCopies: operations.map(({ ownCopy }) => ownCopy?.id), unchanged, withoutCopy: withoutCopy.map(({ role }) => role.id), unknownRoles: unknownRoles.map(({ id }) => id) };
};

describe("planChanges: add", () => {
    it("skips what is already assigned", () => {
        expect(plan({ checkedRoles: [root, other] }, root)).toMatchObject({ changes: ["other"], unchanged: 1 });
    });

    it("assigns exactly the checked copy when modernized", () => {
        expect(plan({}, copy)).toMatchObject({ changes: ["root"], ownCopies: [undefined], unchanged: 0 });
    });

    it("assigns the target's own copy when classic", () => {
        expect(plan({ businessUnitMode: "classic" })).toMatchObject({ changes: ["copy"], ownCopies: [undefined] });
        expect(plan({ businessUnitMode: "classic" }, copy)).toMatchObject({ changes: [], unchanged: 1 });
    });

    it("leaves out a role without a copy in the target's business unit when classic", () => {
        expect(plan({ businessUnitMode: "classic", checkedRoles: [other] })).toMatchObject({ changes: [], unchanged: 0, withoutCopy: ["other"] });
    });

    it("assigns the checked copy when the mode is unknown, and only names the target's own", () => {
        expect(plan({ businessUnitMode: "unknown" })).toMatchObject({ changes: ["root"], ownCopies: ["copy"] });
        expect(plan({ businessUnitMode: "unknown", checkedRoles: [copy] })).toMatchObject({ changes: ["copy"], ownCopies: [undefined] });
    });
});

describe("planChanges: remove", () => {
    it("removes only the checked copy by default", () => {
        expect(plan({ action: "remove" }, root, copy)).toMatchObject({ changes: ["root"], unchanged: 0 });
        expect(plan({ action: "remove" }, copy)).toMatchObject({ changes: [], unchanged: 1 });
    });

    it("removes every held copy once when copies from other business units go too", () => {
        expect(plan({ action: "remove", allBusinessUnits: true, checkedRoles: [root, copy] }, root, copy)).toMatchObject({ changes: ["root", "copy"], unchanged: 0 });
    });

    it("finds every copy in classic mode", () => {
        expect(plan({ action: "remove", businessUnitMode: "classic" }, root, copy)).toMatchObject({ changes: ["root", "copy"] });
    });

    it("reports a held role that is missing from the loaded list when every copy should go", () => {
        const newer = { ...root, id: "newer" };
        expect(plan({ action: "remove", allBusinessUnits: true }, root, newer)).toMatchObject({ changes: ["root"], unknownRoles: ["team"] });
        expect(plan({ action: "remove" }, root, newer)).toMatchObject({ unknownRoles: [] });
    });
});

describe("onePerRole", () => {
    it("shows the root copy of each role, by name", () => {
        expect(onePerRole([copy, root, other])).toEqual([other, root]);
    });

    it("keeps a role whose root copy can't be read", () => {
        expect(onePerRole([copy])).toEqual([copy]);
    });
});
