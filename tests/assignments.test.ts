import { describe, expect, it } from "vitest";
import { indexRoles, planChanges, roleItems, roleRules, targetItems, toRows, withWritten } from "../src/domain/assignments";
import type { BusinessUnitMode, HeldRoles, SecurityRole, Target } from "../src/domain/types";
import { same, type Rows } from "../src/ui/rules";

const role = (id: string, rootRoleId: string, unit: string): SecurityRole => ({ id, rootRoleId, name: rootRoleId, businessUnitId: unit, businessUnitName: unit });
const roles = [role("a", "a", "root"), role("a-sales", "a", "sales"), role("b", "b", "root")];
const team: Target = { id: "t", name: "Team", type: "team", teamType: "Owner", isAgentTeam: false, isDisabled: false, businessUnitId: "sales", businessUnitName: "sales" };
const held = (...ids: string[]): HeldRoles => new Map([["t", new Set(ids)]]);
const wish = (row: Record<string, string[]>): Rows => new Map([["t", new Map(Object.entries(row))]]);
const plan = (now: HeldRoles, row: Record<string, string[]>, mode: BusinessUnitMode = "modernized") => {
    const index = indexRoles(roles, mode);
    const { operations, ...rest } = planChanges({ saved: toRows(now, index), draft: wish(row), targets: [team], held: now, index, mode });
    return { writes: operations.map(({ action, role, ownCopy }) => [action, role.id, ...(ownCopy ? [ownCopy.id] : [])]), ...rest };
};

describe("planChanges", () => {
    it("shows every copy of a role as a row of its own, and says which business unit it is from", () => {
        for (const mode of ["modernized", "unknown"] as const) {
            expect(roleItems(roles, mode).map(({ id, name, from }) => [id, name, from])).toEqual([["a", "a", "root"], ["a-sales", "a", "sales"], ["b", "b", "root"]]);
            expect(toRows(held("a", "a-sales", "hidden"), indexRoles(roles, mode)).get("t")).toEqual(new Map([["a", ["root"]], ["a-sales", ["sales"]]]));
        }
    });
    it("shows a role once with classic business units", () => {
        expect(roleItems(roles, "classic").map(({ id, from }) => [id, from])).toEqual([["a", undefined], ["b", undefined]]);
        expect(toRows(held("a", "a-sales", "hidden"), indexRoles(roles, "classic")).get("t")).toEqual(new Map([["a", ["root", "sales"]]]));
    });
    it("writes exactly the copies that differ, and gives before it takes", () => {
        expect(plan(held("a", "b"), { "a-sales": ["sales"], b: ["root"] }).writes).toEqual([["add", "a-sales"], ["remove", "a"]]);
        expect(plan(held("a", "a-sales"), {}).writes).toEqual([["remove", "a"], ["remove", "a-sales"]]);
        expect(plan(held("a", "a-sales"), {}, "classic").writes).toEqual([["remove", "a"], ["remove", "a-sales"]]);
        expect(plan(held("a", "a-sales"), { a: ["root"] }).writes).toEqual([["remove", "a-sales"]]);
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
        expect(plan(held(), { "a-sales": ["sales"] }, "unknown").writes).toEqual([["add", "a-sales"]]);
    });
    it("knows what everybody holds after a run", () => {
        const before = held("a");
        const after = withWritten(before, [{ action: "add", target: team, role: roles[2] }, { action: "remove", target: team, role: roles[0] }]);
        expect(after.get("t")).toEqual(new Set(["b"]));
        expect(before.get("t")).toEqual(new Set(["a"]));
    });
});

describe("the same roles as another one", () => {
    const UNITS = ["root", "sales", "service"];
    const at = (id: string, businessUnitId: string): Target => ({ ...team, id, businessUnitId, businessUnitName: businessUnitId });
    const subsets = Array.from({ length: 2 ** roles.length }, (_, bits) => roles.filter((_, place) => bits & (1 << place)).map(({ id }) => id));
    /** What somebody of a unit who holds some gets from a model of another unit, for every model, person and unit there is. */
    const cases = (mode: BusinessUnitMode) => {
        const index = indexRoles(roles, mode);
        return UNITS.flatMap((unit) => UNITS.flatMap((own) => subsets.flatMap((model) => subsets.map((mine) => {
            const both = [at("model", unit), at("me", own)];
            const now: HeldRoles = new Map([["model", new Set(model)], ["me", new Set(mine)]]);
            const saved = toRows(now, index);
            const [from, me] = targetItems(both);
            const items = roleItems(roles, mode);
            const rules = roleRules(new Map(both.map((one) => [one.id, one])), index, mode);
            const draft = same(rules, saved, new Map(), [me], from, items);
            const again = same(rules, saved, draft, [me], from, items);
            const { operations } = planChanges({ saved, draft, targets: both, held: now, index, mode });
            return { unit, own, model, mine, draft, again, after: withWritten(now, operations).get("me")! };
        }))));
    };
    const rootsOf = (ids: Iterable<string>) => new Set([...ids].map((id) => roles.find((one) => one.id === id)!.rootRoleId));

    it("are the same roles, never more, and the same copies within one business unit", () => {
        for (const { unit, own, model, after } of cases("modernized")) {
            expect(rootsOf(after)).toEqual(rootsOf(model));
            expect(after.size).toBeLessThanOrEqual(model.length);
            if (unit === own) expect(after).toEqual(new Set(model));
        }
    });
    it("come from the own business unit where the other one has its own, and otherwise stay as they are", () => {
        for (const { unit, own, model, after } of cases("modernized"))
            for (const id of model) {
                const one = roles.find((role) => role.id === id)!;
                const mine = roles.find((role) => role.rootRoleId === one.rootRoleId && role.businessUnitId === own);
                expect(after.has(one.businessUnitId === unit && mine ? mine.id : id)).toBe(true);
            }
    });
    it("change nothing the second time", () => {
        for (const mode of ["modernized", "classic"] as const) for (const { draft, again } of cases(mode)) expect(again).toEqual(draft);
    });
    it("are always the own copies with classic business units", () => {
        const unitOf = (id: string) => roles.find((role) => role.id === id)!.businessUnitId;
        for (const { unit, own, model, mine, after } of cases("classic")) {
            // Dataverse allows nothing else there.
            if (model.some((id) => unitOf(id) !== unit)) continue;
            for (const id of after) expect(mine.includes(id) || unitOf(id) === own).toBe(true);
        }
    });
});
