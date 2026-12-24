import { describe, expect, it } from "vitest";
import { indexRoles, planChanges, roleItems, toRows, withWritten } from "../src/domain/assignments";
import type { BusinessUnitMode, HeldRoles, SecurityRole, Target } from "../src/domain/types";
import type { Rows } from "../src/ui/rules";

const role = (id: string, rootRoleId: string, unit: string): SecurityRole => ({ id, rootRoleId, name: rootRoleId, businessUnitId: unit, businessUnitName: unit });
const roles = [role("a", "a", "root"), role("a-sales", "a", "sales"), role("b", "b", "root")];
const team: Target = { id: "t", name: "Team", type: "team", teamType: "Owner", isAgentTeam: false, isDisabled: false, businessUnitId: "sales", businessUnitName: "sales" };
const index = indexRoles(roles);
const held = (...ids: string[]): HeldRoles => new Map([["t", new Set(ids)]]);
const wish = (row: Record<string, string[]>): Rows => new Map([["t", new Map(Object.entries(row))]]);
const plan = (now: HeldRoles, row: Record<string, string[]>, mode: BusinessUnitMode = "modernized") => {
    const { operations, ...rest } = planChanges({ saved: toRows(now, index), draft: wish(row), targets: [team], held: now, index, mode });
    return { writes: operations.map(({ action, role, ownCopy }) => [action, role.id, ...(ownCopy ? [ownCopy.id] : [])]), ...rest };
};

describe("planChanges", () => {
    it("shows a role once, with the business units it comes from", () => {
        expect(roleItems(roles).map((item) => item.id)).toEqual(["a", "b"]);
        expect(toRows(held("a", "a-sales", "hidden"), index).get("t")).toEqual(new Map([["a", ["root", "sales"]]]));
    });
    it("writes exactly the copies that differ, and gives before it takes", () => {
        expect(plan(held("a", "b"), { a: ["sales"], b: ["root"] }).writes).toEqual([["add", "a-sales"], ["remove", "a"]]);
        expect(plan(held("a", "a-sales"), {}).writes).toEqual([["remove", "a"], ["remove", "a-sales"]]);
        expect(plan(held("a"), { a: ["root"] }).writes).toEqual([]);
    });
    it("leaves out a role without a copy in the business unit", () => {
        const { writes, withoutCopy } = plan(held(), { b: ["sales"] }, "classic");
        expect(writes).toEqual([]);
        expect(withoutCopy).toEqual([{ target: team, role: roles[2] }]);
    });
    it("names a target that could hold one more copy, only when a role is taken in classic mode", () => {
        expect(plan(held("a-sales", "hidden"), {}, "classic").unknownRoles).toEqual([team]);
        expect(plan(held("hidden"), { a: ["sales"] }, "classic").unknownRoles).toEqual([]);
        expect(plan(held("a-sales", "hidden"), {}).unknownRoles).toEqual([]);
    });
    it("knows the own copy when the mode is unknown and another one was picked", () => {
        expect(plan(held(), { a: ["root"] }, "unknown").writes).toEqual([["add", "a", "a-sales"]]);
        expect(plan(held(), { a: ["sales"] }, "unknown").writes).toEqual([["add", "a-sales"]]);
    });
    it("knows what everybody holds after a run", () => {
        const before = held("a");
        const after = withWritten(before, [{ action: "add", target: team, role: roles[2] }, { action: "remove", target: team, role: roles[0] }]);
        expect(after.get("t")).toEqual(new Set(["b"]));
        expect(before.get("t")).toEqual(new Set(["a"]));
    });
});
