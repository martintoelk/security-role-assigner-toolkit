import { describe, expect, it } from "vitest";
import { planChanges, type PlanRequest } from "../src/domain/plan";
import { onePerRole, type SecurityRole, type Target } from "../src/domain/types";

const root: SecurityRole = { id: "root", rootRoleId: "root", name: "Salesperson", businessUnitId: "bu-root", businessUnitName: "Contoso" };
const copy: SecurityRole = { ...root, id: "copy", businessUnitId: "bu-a", businessUnitName: "Sales" };
const other: SecurityRole = { ...root, id: "other", rootRoleId: "other", name: "Basic User" };
const team: Target = { id: "team", name: "Sales Team", businessUnitId: "bu-a", businessUnitName: "Sales", type: "team", teamType: "Owner", isAgentTeam: false, isDisabled: false };
const allRoles = [root, copy, other];

const plan = (request: Partial<PlanRequest>, ...held: SecurityRole[]) => {
    const { operations, unchanged } = planChanges({ action: "add", allBusinessUnits: false, targets: [team], checkedRoles: [root], allRoles, held: new Map([[team.id, new Set(held.map((role) => role.id))]]), businessUnitMode: "modernized", ...request });
    return { changes: operations.map(({ role }) => role.id), fallbacks: operations.map(({ fallbackRole }) => fallbackRole?.id), hasNoCopy: operations.map((operation) => operation.hasNoCopy), unchanged };
};

describe("planChanges: add", () => {
    it("skips what is already assigned", () => {
        expect(plan({ checkedRoles: [root, other] }, root)).toMatchObject({ changes: ["other"], unchanged: 1 });
    });

    it("never swaps the business unit when modernized", () => {
        expect(plan({}, copy)).toMatchObject({ changes: ["root"], fallbacks: [undefined], unchanged: 0 });
    });

    it("offers the target's own copy when classic or unknown", () => {
        expect(plan({ businessUnitMode: "classic" })).toMatchObject({ changes: ["root"], fallbacks: ["copy"], hasNoCopy: [false] });
        expect(plan({ businessUnitMode: "unknown" })).toMatchObject({ fallbacks: ["copy"], hasNoCopy: [false] });
    });

    it("knows in classic mode that the target's own copy is the same role", () => {
        expect(plan({ businessUnitMode: "classic" }, copy)).toMatchObject({ changes: [], unchanged: 1 });
    });

    it("tells a missing copy from a role that already is the target's own copy", () => {
        expect(plan({ businessUnitMode: "classic", checkedRoles: [other] })).toMatchObject({ fallbacks: [undefined], hasNoCopy: [true] });
        expect(plan({ businessUnitMode: "classic", checkedRoles: [copy] })).toMatchObject({ fallbacks: [undefined], hasNoCopy: [false] });
    });
});

describe("planChanges: remove", () => {
    it("removes only the checked copy by default", () => {
        expect(plan({ action: "remove" }, root, copy)).toMatchObject({ changes: ["root"], unchanged: 0 });
        expect(plan({ action: "remove" }, copy)).toMatchObject({ changes: [], unchanged: 1 });
    });

    it("removes every held copy once with 'Remove from all BUs'", () => {
        expect(plan({ action: "remove", allBusinessUnits: true, checkedRoles: [root, copy] }, root, copy)).toMatchObject({ changes: ["root", "copy"], unchanged: 0 });
    });

    it("finds the target's own copy in classic mode", () => {
        expect(plan({ action: "remove", businessUnitMode: "classic" }, copy)).toMatchObject({ changes: ["copy"] });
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
