import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyOperations, loadBusinessUnitMode, loadHeldRoles, loadRoleData } from "../src/data/dataverse";
import type { Operation } from "../src/domain/assignments";
import type { SecurityRole, Target } from "../src/domain/types";
import { businessUnit, FakeHost, guid } from "./fakeHost";

const team: Target = { id: guid(1), name: "Sales Team", businessUnitId: guid(90), businessUnitName: "Sales", type: "team", teamType: "Owner", isAgentTeam: false, isDisabled: false };
const user: Target = { ...team, id: guid(2), name: "Anna Adler", type: "user", teamType: "" };
const role: SecurityRole = { id: guid(10), rootRoleId: guid(10), name: "Salesperson", businessUnitId: guid(91), businessUnitName: "Contoso" };
const copy: SecurityRole = { ...role, id: guid(11), businessUnitId: guid(90), businessUnitName: "Sales" };
const add = (target: Target): Operation => ({ action: "add", target, role });
const checkBeforeWrite = async () => undefined;
const isValid = () => true;

describe("loadRoleData", () => {
    it("follows every next-page link beyond 5,000 rows", async () => {
        const host = new FakeHost().install();
        host.sets.systemusers = Array.from({ length: 12001 }, (_, index) => ({ systemuserid: guid(index), fullname: `User ${index}`, isdisabled: index === 7, ...businessUnit(90, "Sales") }));

        const data = await loadRoleData();

        expect(new Set(data.users.map((item) => item.id)).size).toBe(12001);
        expect(data.users.filter((item) => item.isDisabled).map((item) => item.name)).toEqual(["User 7"]);
        expect(data.users[0]).toMatchObject({ type: "user", businessUnitId: guid(90), businessUnitName: "Sales" });
        expect(host.requests.filter((path) => path.startsWith("systemusers")).slice(1)).toEqual([expect.stringMatching(/^systemusers\?.*skiptoken=5000$/), expect.stringMatching(/^systemusers\?.*skiptoken=10000$/)]);
    });

    it("reads long lists completely", async () => {
        const host = new FakeHost().install();
        host.pageSize = 3;
        host.sets.teams = Array.from({ length: 7 }, (_, index) => ({ teamid: guid(index), name: "Same", ...businessUnit(90, "Sales") }));
        host.sets.roles = Array.from({ length: 7 }, (_, index) => ({ roleid: guid(index), name: "Same", ...businessUnit(90, "Sales") }));
        const data = await loadRoleData();
        expect([data.teams, data.roles].map((items) => new Set(items.map((item) => item.id)).size)).toEqual([7, 7]);
    });

    it("knows the roles of every solution but the default one, and does without them", async () => {
        const host = new FakeHost().install();
        const [core, base, empty, all] = [50, 51, 52, 53].map(guid);
        host.sets.solutions = [
            { solutionid: core, uniquename: "core", friendlyname: "Sales Core", ismanaged: false },
            { solutionid: base, uniquename: "base", friendlyname: "", ismanaged: true },
            { solutionid: empty, uniquename: "empty", friendlyname: "Nothing", ismanaged: false },
            { solutionid: all, uniquename: "Default", friendlyname: "Default Solution", ismanaged: false },
        ];
        host.sets.solutioncomponents = [[core, 10], [core, 11], [base, 10], [all, 10], [guid(99), 10]].map(([solution, role]) => ({ _solutionid_value: solution, objectid: guid(role as number) }));
        expect((await loadRoleData()).solutions).toEqual([
            { id: base, name: "base (managed)", rootRoleIds: new Set([guid(10)]) },
            { id: core, name: "Sales Core", rootRoleIds: new Set([guid(10), guid(11)]) },
        ]);
        host.denied = ["solutions"];
        expect(await loadRoleData()).toMatchObject({ roles: [], solutions: undefined });
    });

    it("leaves out access teams and marks agent teams", async () => {
        const host = new FakeHost().install();
        host.sets.teams = [
            { teamid: guid(1), name: "Owner team", teamtype: 0, description: null },
            { teamid: guid(2), name: "Access team", teamtype: 1, description: null },
            { teamid: guid(3), name: "Bot team", teamtype: 0, description: "Created by Power Virtual Agents" },
        ];
        expect((await loadRoleData()).teams.map((item) => [item.name, item.isAgentTeam])).toEqual([["Bot team", true], ["Owner team", false]]);
    });
});

describe("loadBusinessUnitMode", () => {
    const setting = (value: string) => `<OrgSettings><EnableOwnershipAcrossBusinessUnits>${value}</EnableOwnershipAcrossBusinessUnits></OrgSettings>`;
    it.each([["true", "modernized"], ["1", "modernized"], ["false", "classic"]])("reads %s as %s", async (value, mode) => {
        new FakeHost().install().sets.organizations = [{ orgdborgsettings: setting(value) }];
        expect(await loadBusinessUnitMode()).toBe(mode);
    });

    it("is classic without the setting, and unknown without read access", async () => {
        const host = new FakeHost().install();
        expect(await loadBusinessUnitMode()).toBe("classic");
        host.denied = ["organizations"];
        expect(await loadBusinessUnitMode()).toBe("unknown");
    });

    it.each([[null], [undefined], [""], ["  "]])("is unknown, not classic, if the setting comes back as %j", async (orgdborgsettings) => {
        new FakeHost().install().sets.organizations = [{ orgdborgsettings }];
        expect(await loadBusinessUnitMode()).toBe("unknown");
    });
});

describe("loadHeldRoles", () => {
    it("reads the roles of many users in batches, across pages", async () => {
        const host = new FakeHost().install();
        host.pageSize = 60;
        const ids = Array.from({ length: 120 }, (_, index) => guid(index));
        host.sets.systemuserrolescollection = [...ids, guid(999)].flatMap((systemuserid) => [{ systemuserid, roleid: role.id }, { systemuserid, roleid: copy.id }]);

        const held = await loadHeldRoles("user", ids);

        expect(held.size).toBe(120);
        expect([...held.values()].every((roles) => roles.size === 2)).toBe(true);
        expect(Math.max(...host.requests.map((path) => path.length))).toBeLessThan(4000);
    });

    it("stops reading when the progress callback throws", async () => {
        const host = new FakeHost().install();
        const cancelled = () => {
            throw new Error("Cancelled.");
        };
        await expect(loadHeldRoles("user", Array.from({ length: 1000 }, (_, index) => guid(index)), cancelled)).rejects.toThrow("Cancelled.");
        expect(host.requests).toHaveLength(5);
    });
});

describe("applyOperations", () => {
    it("keeps the old copy if the one from the other business unit could not be given", async () => {
        const host = new FakeHost().install();
        const other = { ...role, id: "other-copy" };
        host.refuse = () => "Error: 0x80040220: Not allowed.";
        const { results } = await applyOperations([add(team), { action: "remove", target: team, role: other }], { checkBeforeWrite, isValid });
        expect(host.writes.some(([kind]) => kind === "disassociate")).toBe(false);
        expect(results.map((result) => result.error)).toEqual([expect.anything(), expect.stringContaining("Not taken away")]);
    });

    it("uses the right relationship for teams and users", async () => {
        const host = new FakeHost().install();
        const onProgress = vi.fn();
        const log = await applyOperations([add(team), add(user), { action: "remove", target: user, role }], { checkBeforeWrite, isValid, onProgress });

        expect(host.writes).toEqual([
            ["associate", "team", team.id, "teamroles_association", "role", role.id],
            ["associate", "systemuser", user.id, "systemuserroles_association", "role", role.id],
            ["disassociate", "systemuser", user.id, "systemuserroles_association", role.id],
        ]);
        expect(log.stopped).toBeUndefined();
        expect(onProgress.mock.calls).toEqual([[1], [2], [3]]);
    });

    it("tries each change once, reports the reason and carries on", async () => {
        const host = new FakeHost().install();
        const tried: string[] = [];
        host.refuse = (target, id) => (tried.push(id), target === team.id ? "Error invoking remote method 'associate': Error: 0x80040220: Not allowed." : undefined);
        const { results } = await applyOperations([{ ...add(team), ownCopy: copy }, add(user)], { checkBeforeWrite, isValid });
        expect(results.map((result) => result.error)).toEqual(["0x80040220: Not allowed.", undefined]);
        expect(tried).toEqual([role.id, role.id]);
    });

    it("stops on cancel and on a changed connection, and keeps the results so far", async () => {
        const host = new FakeHost().install();
        const controller = new AbortController();
        const cancelled = await applyOperations([add(team), add(user)], { checkBeforeWrite, isValid, signal: controller.signal, onProgress: () => controller.abort() });
        expect(cancelled).toMatchObject({ stopped: "You stopped it.", results: [{ operation: { target: team } }] });

        const check = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error("The connection has changed."));
        const changed = await applyOperations([add(team), add(user)], { checkBeforeWrite: check, isValid });
        expect(changed).toMatchObject({ stopped: "The connection has changed.", results: [{ operation: { target: team } }] });
        expect(host.writes).toHaveLength(2);
    });
});

describe("when an answer gets lost or the connection is switched during a write", () => {
    let host: FakeHost;
    beforeEach(() => void (host = new FakeHost().install()));
    const refusing = (after: () => void) => {
        const real = window.dataverseAPI.associate;
        window.dataverseAPI.associate = (async (...args: Parameters<typeof real>) => { await real(...args); after(); throw new Error("Timed out."); }) as typeof real;
    };

    it("counts a change that was saved after all", async () => {
        refusing(() => host.sets.teamrolescollection.push({ teamid: team.id, roleid: role.id }));
        const { results } = await applyOperations([add(team)], { checkBeforeWrite, isValid });
        expect(results[0].error).toBeUndefined();
    });

    it("does not take a role that is still there for a removed one", async () => {
        host.sets.teamrolescollection.push({ teamid: team.id, roleid: role.id });
        window.dataverseAPI.disassociate = async () => Promise.reject(new Error("0x80040220: Not allowed."));
        const { results } = await applyOperations([{ action: "remove", target: team, role }], { checkBeforeWrite, isValid });
        expect(results.map((result) => result.error)).toEqual(["0x80040220: Not allowed."]);
    });

    it("says so if nobody can tell", async () => {
        refusing(() => host.denied.push("teamrolescollection"));
        const { results } = await applyOperations([add(team)], { checkBeforeWrite, isValid });
        expect(results[0].error).toBe("Timed out. It is not known whether this change was saved.");
    });

    it("stops after a write that may have reached the other environment", async () => {
        const { results, stopped } = await applyOperations([add(team), add(user)], { checkBeforeWrite, isValid: () => host.writes.length === 0 });
        expect(host.writes).toHaveLength(1);
        expect(results).toHaveLength(1);
        expect(results[0].error).toContain("other environment");
        expect(stopped).toContain("both environments");
    });

    it("draws no conclusion from the other environment", async () => {
        let valid = true;
        window.dataverseAPI.associate = async () => Promise.reject(new Error("Timed out."));
        host.sets.teamrolescollection = [{ teamid: team.id, roleid: role.id }];
        const { queryData } = window.dataverseAPI;
        window.dataverseAPI.queryData = (async (path: string) => ((valid = false), queryData(path))) as typeof queryData;
        const { results, stopped } = await applyOperations([add(team)], { checkBeforeWrite, isValid: () => valid });
        expect(results.map((result) => result.error)).toEqual(["Timed out. It is not known whether this change was saved."]);
        expect(stopped).toContain("both environments");
    });

    it.each(["add", "remove"] as const)("trusts a refusal to %s, and is not sure about a lost answer", async (action) => {
        for (const [failure, error] of [
            ["0x80040220: Not allowed.", "0x80040220: Not allowed."],
            ["Request failed: socket hang up", "Request failed: socket hang up. It is not known whether this change was saved."],
        ]) {
            window.dataverseAPI.associate = window.dataverseAPI.disassociate = async () => Promise.reject(new Error(failure));
            const { results, stopped } = await applyOperations([{ action, target: team, role }], { checkBeforeWrite, isValid });
            expect(results.map((result) => result.error)).toEqual([error]);
            expect(stopped).toBeUndefined();
        }
    });
});
